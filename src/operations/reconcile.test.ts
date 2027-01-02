import { localCheckout } from './checkout'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { it, expect } from 'vitest'
import { bundledResources } from '@shared/video/catalog-defaults'
import { testDatabase, postgresTests } from './test-database'
import { Ledger } from './ledger'
import { snapshot, restore, reconcile } from './reconcile'
import { cloudStorage } from './sharing/storage'
import { VideoAssets } from './video-assets'
import { migrateVideoFiles, upload } from './video-files'

const audio = 'resources/video-audio'
const owner = { id: 'session', user: 'admin', role: 'owner' } as const
const authorize = async () => owner

async function soundFile(name: string) {
  return upload('audio', await readFile(join(audio, name)), name)
}

async function createSound(library: VideoAssets, file: ReturnType<typeof upload>) {
  const sound = bundledResources().find((item) => item.id === 'fast-swipe')!
  const item = { ...sound, id: '', version: 0 }
  await library.command(authorize, { action: 'save', item, revision: 0 }, { audio: file })
  return (await library.listings(owner))[0]!
}

it.skipIf(!postgresTests)(
  'migrates all video revisions atomically and preserves their original file references',
  async () => {
    const directory = await mkdtemp(join(tmpdir(), 'kettu-video-legacy-'))
    const db = await testDatabase()
    try {
      const store = cloudStorage({ directory })
      const legacy = new VideoAssets(db, { audio, store })
      const first = await soundFile('fast-swipe.ogg')
      const second = await soundFile('silk-pass.ogg')
      const { item, revision } = await createSound(legacy, first)
      await legacy.command(authorize, { action: 'save', item, revision }, { audio: second })
      const count = () => db.number('SELECT COUNT(*) FROM video_asset_blobs')
      expect(await count()).toBe(0)

      await store.put(second.blob.id, Buffer.alloc(second.bytes.length))
      await expect(migrateVideoFiles(db, directory, audio)).rejects.toThrow()
      expect(await count()).toBe(0)
      await store.put(second.blob.id, second.bytes)
      const copy = await snapshot(db, directory, undefined, undefined, store)
      const backup = cloudStorage({ directory: join(dirname(copy.file), 'video-assets') })
      expect(await backup.get(first.blob.id)).toEqual(first.bytes)
      expect(await count()).toBe(0)
      expect(await migrateVideoFiles(db, directory, audio)).toBe(2)
      await rm(directory, { recursive: true })
      expect(await migrateVideoFiles(db, directory, audio)).toBe(0)
      expect(await count()).toBe(2)

      const shared = new VideoAssets(db, { audio })
      const query = new URLSearchParams({ kind: item.kind, id: item.id, version: '1' })
      await expect(shared.read(query, true)).resolves.toMatchObject({ item })
      query.set('file', 'audio')
      await expect(shared.read(query, true)).resolves.toEqual({
        bytes: first.bytes,
        mime: 'audio/ogg',
      })
      query.set('version', '2')
      await expect(shared.read(query, true)).resolves.toEqual({
        bytes: second.bytes,
        mime: 'audio/ogg',
      })
    } finally {
      await db.close()
      await rm(directory, { recursive: true, force: true })
    }
  },
)

it.skipIf(!postgresTests)(
  'shares one copy of repeated audio uploads across video services and restores private drafts',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kettu-video-backup-'))
    const db = await testDatabase()
    const restored = await testDatabase(Date.now, false)
    try {
      const writer = new VideoAssets(db, { audio })
      const reader = new VideoAssets(db, { audio })
      const first = await soundFile('fast-swipe.ogg')
      const { item, revision } = await createSound(writer, first)
      const repeated = await soundFile('fast-swipe.ogg')
      await writer.command(authorize, { action: 'save', item, revision }, { audio: repeated })
      const query = new URLSearchParams({
        kind: item.kind,
        id: item.id,
        version: '2',
        file: 'audio',
      })
      const expected = { bytes: first.bytes, mime: 'audio/ogg' }
      await expect(reader.read(query, false)).rejects.toMatchObject({ status: 404 })
      await expect(reader.read(query, true)).resolves.toEqual(expected)
      const count = 'SELECT COUNT(*) FROM video_asset_blobs'
      expect(await db.number(count)).toBe(1)

      await db.run(
        "ALTER TABLE audit ADD CONSTRAINT fail_save CHECK (action <> 'videoSave') NOT VALID",
      )
      const latest = (await reader.listings(owner))[0]!
      const save = { action: 'save', item: latest.item, revision: latest.revision }
      const replacement = await soundFile('silk-pass.ogg')
      await expect(writer.command(authorize, save, { audio: replacement })).rejects.toThrow()
      expect(await db.number(count)).toBe(1)
      expect(await db.number('SELECT COUNT(*) FROM video_asset_versions')).toBe(2)

      const copy = await snapshot(db, root)
      const incomplete = join(dirname(copy.file), 'incomplete.json')
      const snapshotRows = JSON.parse(await readFile(copy.file, 'utf8'))
      snapshotRows.video_asset_versions.pop()
      await writeFile(incomplete, JSON.stringify(snapshotRows))
      await expect(restore(restored, incomplete)).rejects.toThrow('invalid')
      await restore(restored, copy.file)
      const recovered = new VideoAssets(restored, { audio })
      expect(await restored.number(count)).toBe(1)
      await expect(recovered.read(query, false)).rejects.toMatchObject({ status: 404 })
      await expect(recovered.read(query, true)).resolves.toEqual(expected)
      query.set('version', '1')
      await expect(recovered.read(query, true)).resolves.toEqual(expected)
    } finally {
      await restored.close()
      await db.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)

it.skipIf(!postgresTests)(
  'restores a paid order with unissued credits once, without restoring sign-ins',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kettu-backup-'))
    const db = await testDatabase()
    try {
      await db.run("INSERT INTO members VALUES('m','m@example.test','',0,?)", db.now())
      await db.run(
        "INSERT INTO sessions VALUES('s','m','browser','hash','member',0,?)",
        db.now() + 60000,
      )
      await db.set('live:m', 'yes')
      const ledger = new Ledger(db)
      const order = await ledger.order('m', 'monthly', 1, 'key')
      await ledger.capture(localCheckout.pay(order))
      const copy = await snapshot(db, root)
      expect(copy.report).toMatchObject({ differences: 0, pendingDelivery: 1 })
      const restored = await testDatabase(Date.now, false)
      try {
        await restore(restored, copy.file)
        await expect(restore(restored, copy.file)).rejects.toThrow('notEmpty')
        expect(await restored.number('SELECT COUNT(*) FROM sessions')).toBe(0)
        expect(await restored.config('live:m')).toBe('')
        const recovered = new Ledger(restored)
        await recovered.maintain()
        await recovered.maintain()
        expect((await recovered.member('m')).available).toBe(order.points)
        expect(await restored.number('SELECT COUNT(*) FROM entries')).toBe(1)
        expect(await reconcile(restored)).toMatchObject({ differences: 0, pendingDelivery: 0 })
        await restored.run('UPDATE batches SET remaining=remaining-1')
        expect((await reconcile(restored)).batchDrift).toBe(1)
        expect((await ledger.member('m')).available).toBe(0)
        expect(await db.number('SELECT COUNT(*) FROM sessions')).toBe(1)
      } finally {
        await restored.close()
      }
    } finally {
      await db.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)

it.skipIf(!postgresTests)(
  'upgrades a legacy wallet once and preserves holds and supplier costs',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'kettu-legacy-'))
    const db = await testDatabase()
    const restored = await testDatabase(Date.now, false)
    try {
      await db.run("DELETE FROM config WHERE name='walletUnit'")
      await db.run("INSERT INTO members VALUES('m','m@example.test','',0,?)", db.now())
      const ledger = new Ledger(db)
      await db.run(
        "UPDATE rates SET input=4.430769,output=22.153846,cached=0.221538,write=5.538462 WHERE model='coder'",
      )
      await db.run("UPDATE products SET points=3000000 WHERE sku='monthly'")
      await ledger.payLocal('m', (await ledger.order('m', 'monthly', 1, 'plan')).id)
      const a = await ledger.reserve('m', 'coder', 'a', 'task', 15, 10)
      const debit = await ledger.settle(a.id, { input: 3, output: 2, cached: 1, writes: 0 })
      const expense = await db.number('SELECT cost FROM requests WHERE id=?', a.id)
      const b = await ledger.reserve('m', 'coder', 'b', 'task', 10, 10)
      await ledger.uncertain(b.id, 'upstream')
      await db.run(
        "INSERT INTO reviews VALUES('review','grant','m',?,'reason','owner',NULL,'pending',?)",
        JSON.stringify({ points: 1000, days: 2 }),
        db.now(),
      )
      const copy = await snapshot(db, root)
      await restore(restored, copy.file)
      await restored.initialize()
      const recovered = new Ledger(restored)
      expect(await recovered.member('m')).toMatchObject({
        held: b.amount * 13,
        available: (3000000 - debit - b.amount) * 13,
      })
      expect(
        await restored.get("SELECT input,output,cached,write FROM rates WHERE model='coder'"),
      ).toEqual({ input: 57.6, output: 288, cached: 2.88, write: 72 })
      expect(await restored.get('SELECT charged,cost FROM requests WHERE id=?', a.id)).toEqual({
        charged: debit * 13,
        cost: expense,
      })
      expect(await restored.number("SELECT (payload::jsonb->>'points')::int FROM reviews")).toBe(
        13000,
      )
      await recovered.settle(b.id, null)
      await restored.transaction(() => recovered.reverse(a.id, 'reverse'))
      expect(await recovered.member('m')).toMatchObject({ available: 39_000_000, held: 0 })
      expect((await reconcile(restored)).differences).toBe(0)
    } finally {
      await restored.close()
      await db.close()
      await rm(root, { recursive: true, force: true })
    }
  },
)
