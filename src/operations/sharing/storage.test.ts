import { it, expect } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testDatabase, postgresTests } from '../test-database'
import { snapshot, restore } from '../reconcile'
import { hash } from '../access'
import { worksEndpoint } from './api'
import { cloudStorage, fingerprint } from './storage'
import { Works } from './works'

it.skipIf(!postgresTests)(
  'restricts the test account service to a separate HTTPS writer',
  async () => {
    const db = await testDatabase()
    try {
      const env = { KETTU_OPS_ENV: 'test', KETTU_WORKS_UPSTREAM: 'https://writer.example.test' }
      expect(await worksEndpoint(db, env)).toMatchObject({ origin: env.KETTU_WORKS_UPSTREAM })
      for (const override of [
        { KETTU_WORKS_UPSTREAM: 'http://writer.example.test' },
        { KETTU_WORKS_UPSTREAM: 'http://127.0.0.1:4391' },
        { KETTU_WORKS_UPSTREAM: 'https://writer.example.test/redirect' },
        { KETTU_OPS_ENV: 'unknown' },
        { KETTU_WORKS_DIR: '/works' },
        { KETTU_WORKS_BUCKET: 'other' },
      ]) {
        await expect(worksEndpoint(db, { ...env, ...override })).rejects.toThrow()
      }
    } finally {
      await db.close()
    }
  },
)

it.skipIf(!postgresTests)(
  'reserves private storage once, isolates owners, keeps the published revision and revokes it before cleanup',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'works-'))
    let now = Date.now()
    const db = await testDatabase(() => now)
    try {
      const store = cloudStorage({ directory: join(root, 'objects') })
      const bytes = Buffer.from(
        JSON.stringify({ title: 'Sample', blocks: [{ kind: 'p', text: 'alpha' }] }),
      )
      const limit = bytes.length * 2
      const works = new Works(db, {
        store,
        origin: 'https://works.example.test',
        limit,
        sharing: true,
      })
      for (const user of ['a', 'b'])
        await db.run(
          'INSERT INTO members VALUES(?,?,?,?,?)',
          user,
          user + '@example.test',
          '',
          0,
          now,
        )
      const data = {
        source: hash('local'),
        type: 'article',
        version: 1,
        viewer: 1,
        files: [{ path: 'snapshot.json', bytes: bytes.length, digest: fingerprint(bytes) }],
      }
      const request = crypto.randomUUID()
      const job = await works.begin('a', request, data)
      expect((await works.begin('a', request, data)).id).toBe(job.id)
      await expect(works.begin('a', request, { ...data, version: 2 })).rejects.toThrow('conflict')
      await expect(works.put('b', job.id, 0, bytes)).rejects.toThrow('missing')
      await expect(works.put('a', job.id, 0, Buffer.from('wrong'))).rejects.toThrow()
      await expect(works.commit('a', job.id, null)).rejects.toThrow('incomplete')
      await works.put('a', job.id, 0, bytes)
      const object = await db.get<{ id: string }>(
        'SELECT id FROM cloud_objects WHERE revision=? AND position=0',
        job.id,
      )
      await store.remove(object.id)
      await expect(works.commit('a', job.id, null)).rejects.toThrow('unavailable')
      expect((await works.list('a')).works).toEqual([])
      expect(await works.begin('a', request, data)).toMatchObject({ id: job.id, missing: [0] })
      await works.put('a', job.id, 0, bytes)
      const work = await works.commit('a', job.id, null)
      expect(await works.commit('a', job.id, null)).toEqual(work)
      expect((await works.list('b')).works).toEqual([])
      expect((await works.list('a')).usage.bytes).toBe(bytes.length)
      await expect(works.remove('b', work.id, work.revision)).rejects.toThrow('missing')
      const publish = crypto.randomUUID()
      const share = await works.publish('a', publish, {
        work: work.id,
        revision: work.revision,
        access: 'public',
      })
      expect(
        (
          await works.publish('a', publish, {
            work: work.id,
            revision: work.revision,
            access: 'public',
          })
        ).id,
      ).toBe(share.id)
      const changed = Buffer.from(bytes.toString().replace('Sample', 'Second'))
      const update = await works.begin('a', crypto.randomUUID(), {
        ...data,
        files: [{ path: 'snapshot.json', bytes: changed.length, digest: fingerprint(changed) }],
        version: 1,
        work: work.id,
        expected: work.revision,
      })
      await expect(
        works.begin('a', crypto.randomUUID(), { ...data, source: hash('other') }),
      ).rejects.toThrow('storage_full')
      await works.put('a', update.id, 0, changed)
      const current = await works.commit('a', update.id, work.id)
      expect((await works.list('a')).usage.bytes).toBe(limit)
      expect((await works.list('a')).works[0]).toMatchObject({
        title: 'Second',
        link: { title: 'Sample', revision: work.revision },
      })
      await expect(works.remove('a', work.id, work.revision)).rejects.toThrow('conflict')
      const backup = await snapshot(db, join(root, 'backup'), store)
      const fresh = await testDatabase(() => now, false)
      try {
        const copy = cloudStorage({ directory: join(root, 'copy') })
        await restore(fresh, backup.file, copy)
        const restored = new Works(fresh, {
          store: copy,
          origin: 'https://works.example.test',
          limit,
          sharing: true,
        })
        expect((await restored.list('a')).works[0]).toMatchObject({
          id: work.id,
          revision: current.revision,
          link: null,
        })
      } finally {
        await fresh.close()
      }
      await works.stop('a', share.id)
      expect((await works.list('a')).usage.bytes).toBe(bytes.length)
      await works.remove('a', work.id, current.revision)
      expect((await works.list('a')).usage.bytes).toBe(0)
      now += 86_400_001
      await works.clean()
      expect(await db.number('SELECT COUNT(*) FROM cloud_objects')).toBe(0)
      const competing = await Promise.allSettled(
        ['first', 'second'].map((name) =>
          works.begin('a', crypto.randomUUID(), {
            ...data,
            source: hash(name),
            files: [{ ...data.files[0]!, bytes: limit }],
          }),
        ),
      )
      expect(competing.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      expect(await db.number('SELECT sum(reserved) FROM cloud_uploads')).toBe(limit)
      now += 31 * 60_000
      await works.clean()
      expect(await db.number('SELECT count(*) FROM cloud_uploads')).toBe(0)
      expect(await works.usage('a')).toEqual({ bytes: 0, limit })
    } finally {
      await db.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)

it.skipIf(!postgresTests)('can back up the ledger before the first storage migration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'works-legacy-'))
  const db = await testDatabase()
  try {
    await db.run(
      'DROP TABLE cloud_grants, cloud_links, cloud_objects, cloud_uploads, cloud_publications, cloud_versions, cloud_works',
    )
    const backup = await snapshot(db, root)
    expect(backup.report.differences).toBe(0)
  } finally {
    await db.close()
    await rm(root, { recursive: true, force: true })
  }
})
