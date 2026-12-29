import { it, expect } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { postgresTests, testDatabase } from '../test-database'
import { operationsServer } from '../server'
import { readerServer } from './reader'
import { Works } from './works'
import { cloudStorage, fingerprint } from './storage'

async function start(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No address')
  return 'http://127.0.0.1:' + address.port
}

it.skipIf(!postgresTests)(
  'limits a separate writer to work requests from existing member sessions',
  async () => {
    const db = await testDatabase()
    const directory = await mkdtemp(join(tmpdir(), 'writer-'))
    const rates = await db.number('SELECT count(*) FROM rates')
    const { server, access } = await operationsServer(db, '.', {
      worksOnly: true,
      works: new Works(db, {
        origin: 'https://works.example.test',
        store: cloudStorage({ directory }),
        limit: 4096,
        sharing: true,
      }),
      saveInitialPassword: async () => {},
    })
    try {
      const base = await start(server)
      const token = await access.signIn(
        'signUp',
        'user@example.test',
        'only-for-testing',
        'desktop',
      )
      const headers = { authorization: 'Bearer ' + token, 'x-works-protocol': '2' }
      const endpoint = base + '/api/v1/works/capabilities'
      expect((await fetch(endpoint)).status).toBe(401)
      expect((await fetch(endpoint, { headers })).status).toBe(200)
      for (const path of ['/api/v1/me', '/api/models', '/api/staff/data']) {
        expect((await fetch(base + path, { headers })).status).toBe(404)
      }
      expect((await fetch(base + '/api/member/login', { method: 'POST' })).status).toBe(404)
      expect(await db.number('SELECT count(*) FROM staff')).toBe(0)
      expect(await db.number('SELECT count(*) FROM rates')).toBe(rates)
    } finally {
      server.close()
      await db.close()
      await rm(directory, { recursive: true, force: true })
    }
  },
)

it.skipIf(!postgresTests)(
  'protects the entire snapshot and every asset across code changes, sign-out and revocation',
  async () => {
    const db = await testDatabase()
    const directory = await mkdtemp(join(tmpdir(), 'reader-'))
    const works = new Works(db, {
      origin: 'https://works.example.test',
      store: cloudStorage({ directory }),
      limit: 4096,
      sharing: true,
    })
    const { server, access } = await operationsServer(db, '.', {
      works,
      saveInitialPassword: async () => {},
    })
    const reader = readerServer(works)
    try {
      const base = await start(server)
      const site = await start(reader)
      expect((await fetch(site + '/health')).status).toBe(200)
      expect(
        (await fetch(site + '/health', { headers: { host: 'outside.example.test' } })).status,
      ).not.toBe(200)
      const alice = await access.signIn(
        'signUp',
        'alice@example.test',
        'only-for-testing',
        'desktop',
      )
      const bob = await access.signIn('signUp', 'bob@example.test', 'only-for-testing', 'desktop')
      const actor = await access.actor(alice, 'member')
      function request(
        path: string,
        method = 'GET',
        body?: unknown,
        token = alice,
        protocol = '2',
      ) {
        const file = body instanceof Buffer
        return fetch(base + '/api/v1/' + path, {
          method,
          headers: {
            authorization: 'Bearer ' + token,
            'content-type': file ? 'application/octet-stream' : 'application/json',
            'x-works-protocol': protocol,
            'idempotency-key': crypto.randomUUID(),
          },
          body: file ? new Uint8Array(body) : JSON.stringify(body),
        })
      }
      const json = async (path: string, method = 'GET', body?: unknown) => {
        const res = await request(path, method, body)
        const result = await res.json()
        expect(res.status, JSON.stringify(result)).toBe(200)
        return result as { id: string; url: string; revision: string; generation: number }
      }
      const view = (url: string, path = '/', cookie = '', body?: string) =>
        fetch(site + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            host: new URL(url).host,
            origin: new URL(url).origin,
            cookie,
            'content-type': 'application/x-www-form-urlencoded',
          },
          redirect: 'manual',
          body,
        })
      expect((await request('works', 'GET', undefined, alice, '1')).status).toBe(426)
      expect((await request('works', 'GET', undefined, await access.gateway(actor))).status).toBe(
        401,
      )
      expect(await json('me')).toMatchObject({ works: { protocol: 2, sharing: true } })
      const data = Buffer.from(
        JSON.stringify({
          title: 'Hello',
          blocks: [
            { kind: 'p', text: '<script>hidden</script>' },
            { kind: 'image', path: 'images/1.png', text: 'A' },
          ],
        }),
      )
      const image = Buffer.from('89504e470d0a1a0a00000000', 'hex')
      const manifest = {
        source: fingerprint('local'),
        version: 1,
        viewer: 1,
        type: 'article',
        files: [data, image].map((bytes, i) => ({
          path: i ? 'images/1.png' : 'snapshot.json',
          bytes: bytes.length,
          digest: fingerprint(bytes),
        })),
      }
      expect(
        (
          await request('uploads', 'POST', {
            ...manifest,
            files: [...manifest.files, { ...manifest.files[0], path: '../secret' }],
          })
        ).status,
      ).toBe(400)
      const job = await json('uploads', 'POST', manifest)
      await json('uploads/' + job.id + '/files/0', 'PUT', data)
      await json('uploads/' + job.id + '/files/1', 'PUT', image)
      const work = await json('works', 'POST', { upload: job.id })
      const path = '/v/' + work.revision + '/images/1.png'
      expect((await request('works/' + work.id + '/open', 'POST', work, bob)).status).toBe(404)
      const { url } = await json('works/' + work.id + '/open', 'POST', work)
      expect((await view(url)).status).toBe(404)
      expect((await view(url, '/open')).headers.get('referrer-policy')).toBe('same-origin')
      expect(
        (
          await fetch(site + '/open', {
            method: 'POST',
            headers: {
              host: new URL(url).host,
              origin: 'null',
              'content-type': 'application/x-www-form-urlencoded',
            },
            body: 'ticket=' + new URL(url).hash.slice(1),
          })
        ).status,
      ).toBe(403)
      const redeem = () => view(url, '/open', '', 'ticket=' + new URL(url).hash.slice(1))
      const redeemed = await redeem()
      expect(redeemed.status).toBe(303)
      expect((await redeem()).status).toBe(404)
      const privateCookie = redeemed.headers.get('set-cookie')!.split(';')[0]!
      expect((await view(url, path, privateCookie)).status).toBe(200)
      const link = await json('shares', 'POST', {
        work: work.id,
        revision: work.revision,
        access: 'code',
        code: 'oldcode',
      })
      expect(JSON.stringify(await json('shares'))).not.toContain('oldcode')
      expect((await view(link.url, path)).status).toBe(404)
      expect((await view(link.url, '/unlock', '', 'code=wrong')).status).toBe(403)
      expect((await view(link.url)).headers.get('referrer-policy')).toBe('same-origin')
      const unlock = () => view(link.url, '/unlock', '', 'code=oldcode')
      const grant = await unlock()
      expect(grant.status).toBe(303)
      const cookie = grant.headers.get('set-cookie')!.split(';')[0]!
      expect(await (await view(link.url, '/', cookie)).text()).toContain('&lt;script&gt;')
      expect((await view(link.url, path, cookie)).status).toBe(200)
      const changed = await json('shares/' + link.id, 'PATCH', {
        generation: 1,
        access: 'code',
        code: 'newcode',
      })
      expect((await view(link.url, path, cookie)).status).toBe(404)
      expect((await unlock()).status).toBe(403)
      works.options.codeOnly = true
      expect(await json('works')).toMatchObject({ sharing: true, codeOnly: true })
      expect(
        (
          await request('shares/' + link.id, 'PATCH', {
            generation: changed.generation,
            access: 'public',
          })
        ).status,
      ).toBe(403)
      works.options.codeOnly = false
      await json('shares/' + link.id, 'PATCH', { generation: changed.generation, access: 'public' })
      expect((await view(link.url, path)).status).toBe(200)
      works.options.codeOnly = true
      expect((await view(link.url, path)).status).toBe(404)
      works.options.sharing = false
      works.options.uploadsPaused = true
      expect(await json('works')).toMatchObject({ uploadsPaused: true, sharing: false })
      expect((await request('uploads', 'POST', manifest)).status).toBe(503)
      expect((await request('uploads/' + job.id + '/files/0', 'PUT', data)).status).toBe(503)
      expect((await request('works', 'POST', { upload: job.id })).status).toBe(503)
      expect((await view(url, path, privateCookie)).status).toBe(200)
      expect((await request('shares/' + link.id, 'DELETE', {}, bob)).status).toBe(404)
      await json('shares/' + link.id, 'DELETE', {})
      expect((await view(link.url)).status).toBe(404)
      expect((await view(link.url, path)).status).toBe(404)
      expect((await view(url, path, privateCookie)).status).toBe(200)
      await access.revoke(actor.id, actor.user)
      expect((await view(url, path, privateCookie)).status).toBe(404)
    } finally {
      reader.close()
      server.close()
      await db.close()
      await rm(directory, { recursive: true, force: true })
    }
  },
)
