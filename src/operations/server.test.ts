import { testDatabase, postgresTests } from './test-database'
import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VideoResource } from '@shared/video/catalog'
import { bundledResources } from '@shared/video/catalog-defaults'
import { VideoAssets } from './video-assets'
import { cloudStorage } from './sharing/storage'
import { snapshot, restore } from './reconcile'
import { modelDraft, saveChannel } from './catalog'
import { ProviderConnections } from './provider-connections'
import type { Database } from './database'
import { Ledger } from './ledger'
import { imageJob, openAIImages, multipartEdit } from './image'
import { DEFAULT_IMAGE_CAPABILITIES } from '@shared/generated-image'
import { AccountApi, DESKTOP_CLIENT } from '@shared/account-api'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { describe, expect, it } from 'vitest'
import { Access, secret } from './access'
import { operationsServer } from './server'
import type { ModelProtocol, StaffData, UserSnapshot } from '@shared/operations'

async function listen(server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing port')
  return 'http://127.0.0.1:' + address.port
}

const testMaster = Buffer.alloc(32, 7)

async function provision(db: Database, providers: ProviderConnections) {
  const ledger = new Ledger(db)
  const connect = async (
    id: string,
    protocols: ModelProtocol[],
    baseUrl: string,
    apiKey: string,
  ) => {
    const channel = {
      id,
      name: id,
      provider: id,
      protocols,
      enabled: 1,
      budget: 50000000,
      parallel: 5,
      version: 0,
    }
    await saveChannel(db, channel)
    await providers.save(channel, { baseUrl, apiKey })
  }
  await connect('chat', ['responses'], 'https://chat.example.com/v1', 'test-only')
  await connect('studio', ['image'], 'https://images.example.com/v1', 'studio-secret')
  await connect(
    'voice',
    ['speech', 'transcription'],
    'https://voice.example.com/v1',
    'voice-secret',
  )
  const publish = async (
    model: string,
    protocol: ModelProtocol,
    channel: string,
    maxOutput: number,
    output: number,
    costOut: number,
  ) => {
    const text = protocol === 'responses'
    const draft = await modelDraft(db, model, {
      version: 0,
      enabled: 1,
      premium: 0,
      simulated: 0,
      budget: 50000000,
      name: text ? 'GPT-6.3 Astra' : model,
      protocol,
      maxOutput,
      output,
      input: 57.6,
      cached: 2.88,
      write: 72,
      contextWindow: text ? 300000 : null,
      routes: [
        {
          channel,
          upstream: model,
          costIn: 0.32,
          costOut,
          costCached: 0.016,
          costWrite: 0.4,
          ...(protocol === 'image' && {
            imageCapabilities: { ...DEFAULT_IMAGE_CAPABILITIES, edits: true },
          }),
        },
      ],
    })
    await ledger.rate(draft)
  }
  await publish('gpt-6.3-astra', 'responses', 'chat', 16384, 288, 1.6)
  await publish('gpt-image-2.6-flare', 'image', 'studio', 1, 40000, 1300000)
  await publish('deepseek-tts', 'speech', 'voice', 10000, 300, 150)
  await publish('deepseek-asr', 'transcription', 'voice', 120, 216.666667, 108.333333)
}

async function local(
  options: Pick<
    Parameters<typeof operationsServer>[2],
    'providerKey' | 'providerTransport' | 'video'
  > & {
    live?: boolean
  } = {},
) {
  const db = await testDatabase()
  const providerKey = options.live ? testMaster : options.providerKey
  if (options.live) await provision(db, new ProviderConnections(db, providerKey))
  let initialPassword = ''
  const { server, access, ledger, gateway } = await operationsServer(db, '.', {
    providerKey,
    providerTransport: options.providerTransport,
    video: options.video,
    saveInitialPassword: async (value) => {
      initialPassword = value
    },
  })
  const base = await listen(server)
  const call = (path: string, token = '', body?: object, extra?: Record<string, string>) =>
    fetch(base + path, {
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...extra },
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined,
    })
  async function get<T>(path: string, token = '', body?: object): Promise<T> {
    const res = await call(path, token, body)
    expect(res.status).toBe(200)
    return (await res.json()) as T
  }
  async function user(name: string) {
    const { token } = await get<{ token: string }>('/api/member/login', '', {
      kind: 'signUp',
      email: name + '@example.test',
      password: 'test-account-only',
    })
    const { member } = await get<UserSnapshot>('/api/member/me', token)
    return { token, id: member.id }
  }
  async function ownerLogin(newPassword = secret()) {
    const { token } = await get<{ token: string }>('/api/staff/login', '', {
      username: 'admin',
      password: initialPassword,
      newPassword,
    })
    return token
  }
  async function operator(owner: string, username = 'reviewer', role = 'finance') {
    const password = secret()
    await get('/api/staff/command', owner, {
      action: 'newStaff',
      target: username,
      values: { role, enabled: 1, password },
      reason: 'Provision staff',
    })
    const { token } = await get<{ token: string }>('/api/staff/login', '', {
      username,
      password,
      newPassword: secret(),
    })
    return token
  }
  async function close() {
    server.close()
    await once(server, 'close')
    await db.close()
  }
  return {
    db,
    access,
    ledger,
    gateway,
    call,
    get,
    user,
    ownerLogin,
    operator,
    close,
    base,
    initialPassword,
  }
}
describe.skipIf(!postgresTests)('operations authorization and stored records', () => {
  it('keeps video drafts private and checks membership and integrity on every file read', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'video-assets-'))
    const store = cloudStorage({ directory: join(directory, 'store') })
    const { db, base, ledger, call, get, ownerLogin, operator, user, close } = await local({
      video: { store, audio: 'resources/video-audio' },
    })
    const restored = await testDatabase(Date.now, false)
    try {
      const owner = await ownerLogin()
      const member = await user('video')
      const route = '/api/staff/video-assets'
      const staff = (body: object) => call(route, owner, body)
      const list = async () =>
        (await get<StaffData>('/api/staff/data?view=videoAssets', owner)).videoAssets!
      const published = async (token = '') =>
        (await get<{ resources: VideoResource[] }>('/api/video-assets', token)).resources.find(
          (item) => item.id === 'glass-relay',
        )
      expect((await call(route, member.token, { action: 'seed' })).status).toBe(401)
      expect((await call(route, await operator(owner), { action: 'seed' })).status).toBe(403)
      const visual = {
        cycle: { kind: 'pulse' },
        effects: [{ kind: 'grain', strength: 24 }],
        grade: { contrast: 10 },
      }
      const bundled = bundledResources()
      const draft = {
        ...bundled.find((row) => row.kind === 'film' && row.id === 'science')!,
        id: '',
        version: 0,
        params: { id: 'science', slots: [{ visual, layout: 'split', photo: 'ridge' }] },
      }
      expect((await staff({ action: 'save', revision: 0, item: draft })).status).toBe(200)
      expect(await get('/api/video-assets')).toMatchObject({ resources: [] })
      expect((await staff({ action: 'seed' })).status).toBe(200)
      const rows = await list()
      expect(rows).toHaveLength(bundled.length + 1)
      expect(rows.find((row) => row.published === null)?.item.params).toEqual(draft.params)
      const { resources } = await get<{ resources: VideoResource[] }>('/api/video-assets')
      expect(resources).toHaveLength(bundled.length)
      expect(resources.find((row) => row.id === 'photoWeekend')).toEqual(
        bundled.find((row) => row.id === 'photoWeekend'),
      )
      const film = rows.find((r) => r.item.id === 'science')!
      for (const params of [
        { id: 'unknown' },
        { id: 'orbit' },
        { id: 'science', script: 'run' },
        { id: 'science', slots: [{ photo: 'https://example.com/photo.webp' }] },
        { id: 'science', slots: [{ layout: 'unknown' }] },
        { id: 'photoWeekend', slots: [{ extraPhotos: ['lake', '../photo'] }] },
        { id: 'science', slots: [{ visual: { asset: 'user' } }] },
        { id: 'science', slots: [{ visual: { enter: { kind: 'unknown' } } }] },
        { id: 'science', slots: [{ visual: { effects: [{ kind: 'glow', strength: 125 }] } }] },
        { id: 'science', slots: [{ asset: 'user' }] },
        { id: 'science', version: 2 },
        { id: 'science', totalSeconds: 0.01 },
      ]) {
        expect(
          (await staff({ action: 'save', revision: film.revision, item: { ...film.item, params } }))
            .status,
        ).toBe(400)
      }
      const { item, revision } = rows.find((r) => r.item.id === 'glass-relay')!
      const original = item.files.audio!
      const file = '/api/video-assets?kind=music&id=glass-relay&file=audio&version='
      const bytes = await store.get(original.id)
      const upload = new FormData()
      upload.set('data', JSON.stringify({ action: 'save', item, revision }))
      upload.set('audio', new Blob(['invalid'], { type: 'audio/ogg' }), 'song.ogg')
      const bad = await fetch(base + route, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + owner },
        body: upload,
      })
      expect(bad.status).toBe(400)
      const forged = { ...item, files: { audio: { ...original, id: 'a'.repeat(32) } } }
      expect((await staff({ action: 'save', item: forged, revision })).status).toBe(400)
      const save = () => staff({ action: 'save', item: { ...item, premium: true }, revision })
      const replies = await Promise.all([save(), save()])
      expect(replies.map((r) => r.status).sort()).toEqual([200, 409])
      expect(await published()).toMatchObject({ version: 1, premium: false })
      const ref = { kind: item.kind, id: item.id, version: 2 }
      expect((await staff({ action: 'publish', revision, ref })).status).toBe(409)
      expect((await staff({ action: 'publish', revision: revision + 1, ref })).status).toBe(200)
      expect((await call(file + 1)).status).toBe(404)
      expect((await call(file + 2, member.token)).status).toBe(404)
      expect(await published(member.token)).toBeUndefined()
      const order = await ledger.order(member.id, 'monthly', 1, 'video-member')
      await ledger.payLocal(member.id, order.id)
      expect(await published(member.token)).toMatchObject({ version: 2, premium: true })
      expect(Buffer.from(await (await call(file + 2, member.token)).arrayBuffer())).toEqual(bytes)
      for (const event of ['use', 'favorite'])
        expect((await call('/api/video-assets', member.token, { event, ref })).status).toBe(200)
      const backup = await snapshot(db, directory, undefined, store)
      const target = cloudStorage({ directory: join(directory, 'restored') })
      await restore(restored, backup.file, undefined, target)
      expect(await restored.number('SELECT COUNT(*) FROM video_asset_versions')).toBe(
        bundled.length + 2,
      )
      const copy = await restored.get<{ item: VideoResource }>(
        "SELECT item FROM video_asset_versions WHERE id='glass-relay' AND version=2",
      )
      expect(await target.get(copy.item.files.audio!.id)).toEqual(bytes)
      await store.put(original.id, Buffer.from('corrupt'))
      expect((await call(file + 2, member.token)).status).toBe(503)
      await store.put(original.id, bytes)
      await db.run('UPDATE periods SET ends=? WHERE "user"=?', db.now() - 1, member.id)
      expect((await call(file + 2, member.token)).status).toBe(404)
      expect(await published(member.token)).toBeUndefined()
      expect((await staff({ action: 'withdraw', revision: revision + 2, ref })).status).toBe(200)
      const deployment = new VideoAssets(db, { store, audio: 'resources/video-audio' })
      expect(await deployment.importBundled()).toEqual({ added: 0 })
      expect(
        await db.number("SELECT COUNT(*) FROM audit WHERE actor='system' AND action='videoSeed'"),
      ).toBe(1)
      expect((await staff({ action: 'seed' })).status).toBe(200)
      expect(await published(member.token)).toBeUndefined()
      expect((await call('/api/video-assets', member.token, { event: 'use', ref })).status).toBe(
        404,
      )
      expect((await list()).find((r) => r.item.id === item.id)).toMatchObject({
        uses: 1,
        favorites: 1,
        downloads: 1,
        published: null,
        item: { version: 2 },
      })
      const earlier = { ...ref, version: 1 }
      expect(
        (await staff({ action: 'publish', revision: revision + 3, ref: earlier })).status,
      ).toBe(200)
      expect(await published()).toMatchObject({ version: 1, premium: false })
    } finally {
      await restored.close()
      await close()
      await rm(directory, { recursive: true, force: true })
    }
  }, 20000)

  it('protects provider keys, discovers model IDs and dispatches only the approved live route', async () => {
    const calls: string[] = []
    const { db, ownerLogin, operator, get, call, ledger, user, close } = await local({
      providerKey: Buffer.alloc(32, 9),
      providerTransport: async (url, init) => {
        const headers = new Headers(init?.headers)
        calls.push(String(url))
        expect(headers.get('authorization')).toBe('Bearer rotated-key')
        if (String(url).endsWith('/models'))
          return Response.json({
            data: [
              { id: 'vendor/chat' },
              { id: 'vendor/chat' },
              { id: 'https://wrong' },
              { id: 'rotated-key' },
            ],
          })
        expect(JSON.parse(String(init?.body))).toMatchObject({
          model: 'vendor/chat',
          tools: [{ type: 'function', function: { name: 'lookup' } }],
        })
        return Response.json({
          model: 'vendor/chat',
          choices: [],
          usage: { prompt_tokens: 10, completion_tokens: 3 },
        })
      },
    })
    try {
      const owner = await ownerLogin()
      const finance = await operator(owner)
      const ops = await operator(owner, 'ops', 'operator')
      const path = '/api/staff/command'
      const connect = (target: string, baseUrl: string) => ({
        action: 'addChannel',
        target,
        reason: 'Connect supplier',
        values: {
          name: 'Supplier',
          provider: 'Studio',
          protocols: ['chat', 'image'],
          parallel: 3,
          budget: 50000000,
        },
        connection: { baseUrl, apiKey: 'private-key' },
      })
      const base = 'https://studio.example.com/v1'
      expect((await call(path, ops, connect('denied', base))).status).toBe(403)
      for (const invalid of [
        'http://studio.example.com',
        'https://127.0.0.1',
        'https://[::1]',
        'https://user@studio.example.com',
        'https://studio.example.com/v1?key=value',
        'https://studio.example.com/v1#part',
      ]) {
        expect((await call(path, owner, connect('invalid', invalid))).status).toBe(400)
      }
      await get(path, owner, connect('first', base))
      await get(path, owner, connect('second', base))
      const rotation = {
        action: 'rotateProvider',
        target: 'second',
        reason: 'Rotate',
        values: { version: 1 },
        connection: { apiKey: 'rotated-key' },
      }
      expect((await call(path, ops, rotation)).status).toBe(403)
      await get(path, owner, rotation)
      expect((await call(path, owner, rotation)).status).toBe(409)
      const sync = '/api/staff/provider-models'
      const probe = { channel: 'second', protocol: 'chat' }
      expect((await call(sync, finance, probe)).status).toBe(403)
      expect(await get(sync, ops, probe)).toEqual({ models: ['vendor/chat'] })
      const catalog = await get<StaffData>('/api/staff/data?view=models', ops)
      expect(catalog.channels.find((c) => c.id === 'second')).toMatchObject({
        baseUrl: base,
        version: 2,
      })
      const routes = ['first', 'second'].map((channel, i) => ({
        channel,
        upstream: 'vendor/chat',
        costIn: i + 1,
        costOut: 3,
        costWrite: 0,
        costCached: 0,
      }))
      const publish = {
        action: 'publishModel',
        target: 'cloud',
        reason: 'New route',
        values: {
          name: 'Cloud',
          protocol: 'chat',
          simulated: 0,
          version: 0,
          maxOutput: 100,
          budget: 50000000,
          premium: 0,
          enabled: 1,
          input: 10,
          output: 20,
          cached: 0,
          write: 0,
          routes,
        },
      }
      expect(
        (
          await call(path, ops, {
            ...publish,
            values: {
              ...publish.values,
              routes: [routes[0], { ...routes[1], channel: 'local-a' }],
            },
          })
        ).status,
      ).toBe(400)
      expect(
        (await call(path, ops, { ...publish, values: { ...publish.values, simulated: 1 } })).status,
      ).toBe(400)
      const { reviewId } = await get<{ reviewId: string }>(path, ops, publish)
      await get(path, finance, { action: 'approve', target: reviewId, reason: 'Approved' })
      await get(path, ops, { action: 'stopChannel', target: 'first', reason: 'Maintenance' })
      const a = await user('live')
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const body = {
        model: 'cloud',
        version: 1,
        messages: [{ role: 'user', content: 'hello' }],
        tools: [{ type: 'function', function: { name: 'lookup' } }],
      }
      const endpoint = '/v1/chat/completions'
      const list = await get<{ data: { id: string }[] }>('/v1/models', token)
      expect(list.data.find((m) => m.id === 'cloud')).toMatchObject({
        ready: true,
        simulated: false,
      })
      expect((await call(endpoint, token, body)).status).toBe(402)
      await ledger.issue(a.id, 'bonus', 'bonus', 1000000, null)
      expect(await get(endpoint, token, body)).toMatchObject({ model: 'cloud' })
      expect(
        await db.get(
          'SELECT channel,priority,cost,charged FROM dispatches d JOIN requests r ON d.ref=r.id WHERE model=?',
          'cloud',
        ),
      ).toMatchObject({ channel: 'second', priority: 2, cost: 29, charged: 160 })
      expect(calls).toEqual([base + '/models', base + '/chat/completions'])
      expect(
        JSON.stringify([
          catalog,
          list,
          await db.all('SELECT * FROM config'),
          await db.all('SELECT * FROM reviews'),
          await db.all('SELECT * FROM audit'),
        ]),
      ).not.toMatch(/private-key|rotated-key/)
      expect(JSON.stringify(list)).not.toMatch(/vendor|studio.example/)
    } finally {
      await close()
    }
  })
  it('bills a connected image once and releases the hold if its credential cannot be opened', async () => {
    let calls = 0
    const { db, ownerLogin, operator, get, call, ledger, user, close } = await local({
      providerKey: Buffer.alloc(32, 7),
      providerTransport: async (url, init) => {
        calls++
        expect(url).toBe('https://studio.example.com/v1/images/generations')
        expect(JSON.parse(String(init.body))).toMatchObject({
          model: 'vendor/still',
          prompt: 'tree',
          output_format: 'png',
          background: 'transparent',
        })
        return Response.json({
          data: [
            {
              b64_json:
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            },
          ],
        })
      },
    })
    try {
      const path = '/api/staff/command'
      const owner = await ownerLogin()
      const reviewer = await operator(owner)
      await get(path, owner, {
        action: 'addChannel',
        target: 'studio',
        reason: 'New supplier',
        values: {
          name: 'Studio',
          provider: 'Example',
          protocols: ['image'],
          parallel: 2,
          budget: 50000000,
        },
        connection: { baseUrl: 'https://studio.example.com/v1/', apiKey: 'test-only' },
      })
      const { reviewId } = await get<{ reviewId: string }>(path, owner, {
        action: 'publishModel',
        target: 'still',
        reason: 'Image generation',
        values: {
          name: 'Still',
          version: 0,
          simulated: 0,
          enabled: 1,
          premium: 0,
          protocol: 'image',
          budget: 50000000,
          maxOutput: 1,
          output: 40000,
          routes: [{ channel: 'studio', upstream: 'vendor/still', costOut: 1300000 }],
        },
      })
      await get(path, reviewer, { action: 'approve', target: reviewId, reason: 'Reviewed' })
      const a = await user('canvas')
      await ledger.issue(a.id, 'bonus', 'bonus', 90000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const list = await get<{ data: { id: string }[] }>('/v1/models', token)
      expect(list.data.find((m) => m.id === 'still')).toMatchObject({
        ready: true,
        simulated: false,
        image_price_micro_cny: 40000,
        image_capabilities: DEFAULT_IMAGE_CAPABILITIES,
      })
      const send = (id: string) =>
        call(
          '/v1/images/generations',
          token,
          { model: 'still', prompt: 'tree', size: 'auto', background: 'transparent' },
          { 'idempotency-key': id },
        )
      const response = await send('first')
      expect(response.status).toBe(200)
      expect(response.headers.get('x-charged-micro-cny')).toBe('40000')
      expect((await send('first')).status).toBe(409)
      const stored = JSON.parse(await db.config('provider:studio'))
      await db.set(
        'provider:studio',
        JSON.stringify({ ...stored, baseUrl: 'https://other.example.com/v1' }),
      )
      const failed = await send('second')
      expect(failed.status).toBe(502)
      const id = failed.headers.get('x-request-id')
      expect(id).toMatch(/^R-[a-f0-9]{20}$/)
      expect(await get('/v1/receipts', token, { ids: [id] })).toEqual({
        calls: [
          { id, model: 'still', state: 'released', reservedMicroCny: 40000, chargedMicroCny: 0 },
        ],
      })
      expect(calls).toBe(1)
      expect(await ledger.member(a.id)).toMatchObject({ available: 50000, held: 0 })
      expect(await db.all('SELECT state,charged,cost FROM requests ORDER BY rowid')).toEqual([
        { state: 'settled', charged: 40000, cost: 1300000 },
        { state: 'released', charged: 0, cost: 0 },
      ])
    } finally {
      await close()
    }
  })
  it('lists only public chat metadata before desktop sign-in', async () => {
    const { db, get, close } = await local()
    try {
      await db.run("UPDATE rates SET enabled=0 WHERE model='coder'")
      const models = await get<unknown[]>('/api/models')
      expect(models).toEqual([
        { id: 'standard', name: 'Claude Sonnet 4.5', contextWindow: 200000 },
        { id: 'writer', name: 'GPT-4.1 mini', contextWindow: 1047576 },
      ])
    } finally {
      await close()
    }
  })
  it('accepts member passwords of 8 to 256 characters at registration and sign-in', async () => {
    const { call, close } = await local()
    try {
      for (const [length, status] of [
        [7, 400],
        [8, 200],
        [256, 200],
        [257, 400],
      ] as const) {
        const email = 'member-' + length + '@example.test'
        const password = 'x'.repeat(length)
        for (const kind of ['signUp', 'signIn']) {
          const response = await call('/api/member/login', '', { kind, email, password })
          expect(response.status).toBe(status)
        }
      }
    } finally {
      await close()
    }
  })
  it('binds a desktop code to its callback and verifier and revokes the whole session', async () => {
    const { base, call, get, close, db, ledger } = await local()
    try {
      const api = new AccountApi(base, fetch)
      const verifier = secret()
      const redirectUri = 'http://127.0.0.1:51234/callback'
      const request = {
        client_id: DESKTOP_CLIENT,
        redirect_uri: redirectUri,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        state: secret(),
        client_info: JSON.stringify({ kind: 'desktop', name: 'Work', os: 'macOS', arch: 'arm64' }),
      }
      const path = '/api/oauth/authorize'
      const credentials = {
        kind: 'signUp',
        email: 'desktop@example.test',
        password: secret().slice(0, 8),
      }
      for (const bad of [
        { redirect_uri: 'https://example.test/callback' },
        { redirect_uri: redirectUri + '?next=x' },
        { code_challenge_method: 'plain' },
        { client_id: 'kettu-web' },
      ]) {
        expect(
          (await call(path, '', { ...credentials, request: { ...request, ...bad } })).status,
        ).toBe(400)
      }
      const { redirect } = await get<{ redirect: string }>(path, '', { ...credentials, request })
      const url = new URL(redirect)
      expect(url.searchParams.get('state')).toBe(request.state)
      const input = { code: url.searchParams.get('code')!, verifier, redirectUri }
      await expect(api.exchangeCode({ ...input, verifier: secret() })).rejects.toMatchObject({
        code: 'invalid_grant',
      })
      await expect(
        api.exchangeCode({ ...input, redirectUri: 'http://127.0.0.1:51235/callback' }),
      ).rejects.toMatchObject({ code: 'invalid_grant' })
      const tokens = await api.exchangeCode(input)
      await expect(api.exchangeCode(input)).rejects.toMatchObject({ code: 'invalid_grant' })
      const member = await api.me(tokens.accessToken)
      expect(member.account.email).toBe(credentials.email)
      expect(member.wallet).toEqual({ availableMicroCny: 0, heldMicroCny: 0 })
      await ledger.issue(member.account.id, 'test', 'bonus', 1000, db.now() - 1)
      expect((await api.me(tokens.accessToken)).wallet?.availableMicroCny).toBe(0)
      expect(await db.number("SELECT COUNT(*) FROM entries WHERE event='expire'")).toBe(1)
      const order = await ledger.order(member.account.id, 'monthly', 1, 'desktop-plan')
      await ledger.payLocal(member.account.id, order.id)
      expect(await api.me(tokens.accessToken)).toMatchObject({
        subscription: 'active',
        wallet: { availableMicroCny: 39_000_000, heldMicroCny: 0 },
      })
      expect((await call('/api/staff/data', tokens.accessToken)).status).toBe(401)
      expect((await call('/v1/models', tokens.accessToken)).status).toBe(401)
      await api.updateCurrentClient(tokens.accessToken, { name: 'Laptop', version: '1.2' })
      const [client] = await api.clients(tokens.accessToken)
      expect(client).toMatchObject({ name: 'Laptop', version: '1.2', current: true })
      const { token } = await get<{ token: string }>('/api/member/gateway', tokens.accessToken, {})
      expect((await call('/api/v1/me', token)).status).toBe(401)
      const { data } = await get<{ data: { id: string; version: number }[] }>('/v1/models', token)
      const coder = data.find((m) => m.id === 'coder')
      expect(coder).toMatchObject({
        display_name: 'GPT-5-Codex',
        protocol: 'responses',
        ready: true,
        simulated: true,
      })
      const prompt = { model: 'coder', input: 'Hello', max_output_tokens: 64 }
      const route = '/v1/responses'
      expect((await call(route, token, { ...prompt, version: coder!.version + 1 })).status).toBe(
        409,
      )
      expect(await get(route, token, { ...prompt, version: coder!.version })).toMatchObject({
        model: 'coder',
        status: 'completed',
        usage: { output_tokens: expect.any(Number) },
      })
      const available = (await ledger.member(member.account.id)).available
      expect(available % 1000).not.toBe(0)
      expect((await api.me(tokens.accessToken)).wallet?.availableMicroCny).toBe(available)
      await db.run('UPDATE desktop_clients SET access_until=0 WHERE id=?', client.id)
      expect((await call('/api/member/me', tokens.accessToken)).status).toBe(401)
      const refresh = () => api.refresh(DESKTOP_CLIENT, tokens.refreshToken)
      const [fresh, retry] = await Promise.all([refresh(), refresh()])
      expect(fresh.refreshToken === tokens.refreshToken).toBe(false)
      expect(fresh.refreshToken === retry.refreshToken).toBe(true)
      expect((await api.me(fresh.accessToken)).account.id).toBe(member.account.id)
      expect((await call('/v1/models', token)).status).toBe(200)
      await api.revoke(DESKTOP_CLIENT, fresh.refreshToken)
      await expect(api.me(fresh.accessToken)).rejects.toMatchObject({ code: 'invalid_token' })
      expect((await call('/api/v1/me', fresh.accessToken)).status).toBe(401)
      expect((await call('/v1/models', token)).status).toBe(401)
      await expect(refresh()).rejects.toMatchObject({ code: 'invalid_grant' })
    } finally {
      await close()
    }
  })

  it('seeds exactly one default owner across concurrent starts and rolls back failed delivery', async () => {
    const db = await testDatabase()
    try {
      const first = new Access(db)
      const second = new Access(db)
      await expect(
        first.initialize(async () => {
          throw new Error('unwritable')
        }),
      ).rejects.toThrow('unwritable')
      expect(await db.number('SELECT count(*) FROM staff')).toBe(0)
      const delivered: string[] = []
      const save = async (value: string) => {
        delivered.push(value)
      }
      await Promise.all([first.initialize(save), second.initialize(save)])
      expect(delivered).toHaveLength(1)
      expect(await db.all('SELECT id,role,temporary FROM staff')).toEqual([
        { id: 'admin', role: 'owner', temporary: 1 },
      ])
      expect(await db.number('SELECT count(*) FROM sessions')).toBe(0)
      expect(JSON.stringify(await db.all('SELECT * FROM staff'))).not.toContain(delivered[0])
      expect(JSON.stringify(await db.all('SELECT * FROM audit'))).not.toContain(delivered[0])
    } finally {
      await db.close()
    }
  })
  it('accepts only sign-in, requires a new owner password and preserves it on restart', async () => {
    const { db, call, get, ownerLogin, initialPassword, close } = await local()
    try {
      const login = '/api/staff/login'
      const original = { username: 'admin', password: initialPassword }
      expect((await call('/api/staff/setup')).ok).toBe(false)
      expect((await call('/api/staff/setup', '', original)).ok).toBe(false)
      expect((await call(login, '', { ...original, username: 'other' })).status).toBe(401)
      expect((await call(login, '', { ...original, password: secret() })).status).toBe(401)
      expect(await get(login, '', original)).toEqual({ mustChange: true })
      expect(
        (await call(login, '', { ...original, newPassword: secret().slice(0, 9) })).status,
      ).toBe(400)
      const password = secret()
      const token = await ownerLogin(password)
      const settings = await get<StaffData>('/api/staff/data?view=settings', token)
      expect(settings).toMatchObject({ actor: 'admin', role: 'owner' })
      expect(JSON.stringify(settings)).not.toMatch(/digest|password|hash/i)
      await new Access(db).initialize(async () => {
        throw new Error('unexpected reset')
      })
      expect((await call(login, '', original)).status).toBe(401)
      await get('/api/staff/data', token)
      await get(login, '', { username: 'admin', password })
      expect(
        (
          await call('/api/staff/command', token, {
            action: 'newStaff',
            target: 'second',
            reason: 'additional account',
            values: { role: 'owner', enabled: 1, password: secret() },
          })
        ).status,
      ).toBe(403)
    } finally {
      await close()
    }
  })
  it('protects operator password changes, resets and account state across sessions', async () => {
    const { db, ownerLogin, get, call, close } = await local()
    try {
      const login = '/api/staff/login'
      const change = '/api/staff/password'
      const command = '/api/staff/command'
      const data = '/api/staff/data'
      const ownerPassword = secret()
      const owner = await ownerLogin(ownerPassword)
      const temporary = secret()
      const account = {
        action: 'newStaff',
        target: 'ops',
        reason: 'New operator',
        values: { role: 'operator', enabled: 1, password: temporary },
      }
      await get(command, owner, account)
      expect((await call(command, owner, account)).status).toBe(409)
      const credentials = { username: 'ops', password: temporary }
      expect(await get(login, '', credentials)).toEqual({ mustChange: true })
      expect((await call(login, '', { ...credentials, newPassword: temporary })).status).toBe(400)
      const password = secret()
      const { token } = await get<{ token: string }>(login, '', {
        ...credentials,
        newPassword: password,
      })
      expect((await call(login, '', credentials)).status).toBe(401)
      const reset = { ...account, action: 'resetPassword', values: { password: secret() } }
      expect((await call(command, token, reset)).status).toBe(403)
      expect((await call(command, owner, { ...reset, target: 'admin' })).status).toBe(403)
      const newPassword = secret()
      expect((await call(change, token, { password: temporary, newPassword })).status).toBe(401)
      await get(change, token, { password, newPassword })
      expect((await call(data, token)).status).toBe(401)
      const current = { username: 'ops', password: newPassword }
      const { token: active } = await get<{ token: string }>(login, '', current)
      await get(command, owner, reset)
      expect((await call(data, active)).status).toBe(401)
      expect((await call(login, '', current)).status).toBe(401)
      const pending = { username: 'ops', password: reset.values.password }
      expect(await get(login, '', pending)).toEqual({ mustChange: true })
      await get(command, owner, {
        ...account,
        action: 'staff',
        values: { role: 'support', enabled: 0 },
      })
      expect((await call(login, '', pending)).status).toBe(401)
      const audit = JSON.stringify(await db.all('SELECT * FROM audit'))
      for (const value of [temporary, password, newPassword, ownerPassword, reset.values.password])
        expect(audit).not.toContain(value)
    } finally {
      await close()
    }
  })
  it('isolates principals, sessions and gateway leases across members', async () => {
    const { call, get, user, ownerLogin, db, close } = await local()
    try {
      const a = await user('a')
      const b = await user('b')
      const owner = await ownerLogin()
      const me = await get<UserSnapshot>('/api/member/me', a.token)
      expect(JSON.stringify(me)).not.toMatch(/digest|costIn|costOut|budget|hash/)
      expect((await call('/api/member/me', owner)).status).toBe(401)
      expect((await call('/api/staff/data', a.token)).status).toBe(401)
      expect(
        (await call('/api/member/me', a.token, undefined, { origin: 'https://example.test' }))
          .status,
      ).toBe(403)
      const action = '/api/member/action'
      const { profile } = await get<{ profile: UserSnapshot }>(action, a.token, {
        kind: 'order',
        sku: 'monthly',
        key: 'K1',
        version: 1,
      })
      const id = profile.orders[0]!.id
      expect((await call(action, b.token, { kind: 'pay', id })).status).toBe(404)
      expect((await call(action, b.token, { kind: 'revoke', id: me.sessions[0]!.id })).status).toBe(
        404,
      )
      expect((await get<UserSnapshot>('/api/member/me', b.token)).orders).toHaveLength(0)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      expect((await call('/api/member/me', token)).status).toBe(401)
      expect((await call('/v1/models', token)).status).toBe(200)
      const lease = await db.get<{ id: string }>("SELECT id FROM sessions WHERE scope='gateway'")
      const parent = 'parent:' + lease.id
      const other = await get<UserSnapshot>('/api/member/me', b.token)
      await db.set(parent, other.sessions[0]!.id)
      expect((await call('/v1/models', token)).status).toBe(401)
      await db.set(parent, me.sessions[0]!.id)
      expect((await call('/v1/models', token)).status).toBe(200)
      await get('/api/member/logout', a.token, {})
      expect((await call('/v1/models', token)).status).toBe(401)
    } finally {
      await close()
    }
  })
  it('binds live images to a reviewed route and charges only one valid image', async () => {
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const model = 'gpt-image-2.6-flare'
    let sent = 0
    const { ledger, user, call, get, close } = await local({
      live: true,
      providerTransport: async (url, init) => {
        sent++
        expect(String(url)).toBe('https://images.example.com/v1/images/generations')
        expect(init?.redirect).toBe('error')
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer studio-secret')
        expect(JSON.parse(String(init?.body))).toEqual({
          model,
          prompt: 'hill',
          size: 'auto',
          quality: sent === 2 ? 'high' : 'auto',
          background: 'transparent',
          output_format: 'png',
        })
        return Response.json({
          data: [sent <= 2 ? { b64_json: png } : { url: 'https://example.test/private' }],
        })
      },
    })
    try {
      const a = await user('image')
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const catalog = await get<{ data: { id: string }[] }>('/v1/models', token)
      expect(catalog.data.find((item) => item.id === model)).toMatchObject({
        version: 1,
        ready: true,
        simulated: false,
        image_price_micro_cny: 40000,
      })
      expect(sent).toBe(0)
      const body = { prompt: 'hill', transparent_background: true }
      const send = (key: string, version = '1', args: object = body) =>
        call('/v1/tools/image', token, args, { 'x-model-version': version, 'idempotency-key': key })
      expect((await send('unfunded')).status).toBe(402)
      await ledger.issue(a.id, 'bonus', 'bonus', 1000000, null)
      expect((await send('stale', '3')).status).toBe(409)
      expect((await send('bad', '1', { ...body, model: 'other' })).status).toBe(400)
      expect((await send('bad', '1', { ...body, size: '0x0' })).status).toBe(400)
      expect((await send('bad', '1', { ...body, output_format: 'jpeg' })).status).toBe(400)
      expect((await send('bad', '1', { ...body, quality: 'other' })).status).toBe(400)
      expect((await send('bad', '1', { ...body, background: 'opaque' })).status).toBe(400)
      expect((await send('bad', '1', { ...body, n: 2 })).status).toBe(400)
      expect((await send('bad', '1', { ...body, output_compression: 1 })).status).toBe(400)
      expect(sent).toBe(0)
      const ok = await send('image')
      expect(ok.status).toBe(200)
      expect(ok.headers.get('content-type')).toBe('image/png')
      expect(Buffer.from(await ok.arrayBuffer()).toString('base64')).toBe(png)
      const ids = [ok.headers.get('x-request-id')]
      const receiptPath = '/v1/receipts'
      const { token: other } = await get<{ token: string }>(
        '/api/member/gateway',
        (await user('otherimage')).token,
        {},
      )
      expect((await call(receiptPath, token, { ids: ['*'] })).status).toBe(400)
      expect((await call(receiptPath, a.token, { ids })).status).toBe(401)
      expect(await get(receiptPath, other, { ids })).toMatchObject({ calls: [] })
      expect(await get(receiptPath, token, { ids: [...ids, ...ids] })).toEqual({
        calls: [
          {
            id: ids[0],
            model,
            reservedMicroCny: 40_000,
            chargedMicroCny: 40_000,
            state: 'settled',
          },
        ],
      })
      expect((await send('image')).status).toBe(409)
      const standard = { model, prompt: 'hill', n: 1, background: 'transparent', quality: 'high' }
      const generate = (key: string, args: object = standard) =>
        call('/v1/images/generations', token, args, { 'idempotency-key': key })
      expect((await generate('wrong', { ...standard, model: 'other' })).status).toBe(400)
      expect((await generate('image')).status).toBe(409)
      const generated = await generate('standard')
      expect(generated.status).toBe(200)
      expect(await generated.json()).toMatchObject({
        created: expect.any(Number),
        data: [{ b64_json: png }],
      })
      const failed = await send('invalid-result')
      expect(failed.status).toBe(502)
      const id = failed.headers.get('x-request-id')
      expect(id).toMatch(/^R-[a-f0-9]{20}$/)
      expect(failed.headers.has('x-charged-micro-cny')).toBe(false)
      expect(await get(receiptPath, token, { ids: [id] })).toEqual({
        calls: [{ id, model, state: 'uncertain', reservedMicroCny: 40000, chargedMicroCny: 0 }],
      })
      expect(await get(receiptPath, other, { ids: [id] })).toEqual({ calls: [] })
      expect(sent).toBe(3)
      const snapshot = await get<UserSnapshot>('/api/member/me', a.token)
      expect(JSON.stringify(snapshot)).not.toMatch(/studio-secret|images\.example|hill/)
      const paid = snapshot.requests.filter((r) => r.charged > 0)
      expect(paid).toHaveLength(2)
      expect(paid[0]?.charged).toBe(snapshot.models.find((m) => m.model === model)?.output)
    } finally {
      await close()
    }
  })
  it('checks the image edit balance and deduplicates both edit endpoints', async () => {
    const model = 'gpt-image-2.6-flare'
    const png =
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAC0lEQVR4nGNgQAcAABIAAXfx+gAAAAAASUVORK5CYII='
    const ref = { image_url: 'data:image/png;base64,' + png }
    const calls: string[] = []
    const { ledger, user, get, call, base, close } = await local({
      live: true,
      providerTransport: async (url, init) => {
        calls.push(String(url))
        expect(init?.redirect).toBe('error')
        const headers = new Headers(init?.headers)
        expect(headers.get('authorization')).toBe('Bearer studio-secret')
        expect(headers.has('content-type')).toBe(false)
        const form = init?.body as FormData
        expect(form.get('model')).toBe(model)
        expect(form.get('prompt')).toBe('blue')
        expect((form.get('image') as File).type).toBe('image/png')
        expect((form.get('mask') as File).type).toBe('image/png')
        return Response.json({ data: [{ b64_json: png }] })
      },
    })
    try {
      const a = await user('editor')
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const headers = {
        'idempotency-key': 'one-edit',
        'x-image-model': model,
        'x-model-version': '1',
      }
      const body = { model, prompt: 'blue', images: [ref], mask: ref }
      const path = '/v1/tools/image/edit'
      expect((await call(path, token, body, headers)).status).toBe(402)
      await ledger.issue(a.id, 'bonus', 'bonus', 1000000, null)
      expect((await call(path, token, body, { ...headers, 'x-image-model': 'wrong' })).status).toBe(
        400,
      )
      expect((await call(path, token, body, { ...headers, 'x-model-version': '2' })).status).toBe(
        409,
      )
      expect(
        (await call(path, token, { ...body, mask: { image_url: 'file:///local.png' } }, headers))
          .status,
      ).toBe(400)
      expect((await get<UserSnapshot>('/api/member/me', a.token)).requests).toHaveLength(0)
      const edited = await call(path, token, body, headers)
      expect(edited.status).toBe(200)
      expect(Buffer.from(await edited.arrayBuffer()).toString('base64')).toBe(png)
      const form = new FormData()
      form.set('model', model)
      form.set('prompt', 'blue')
      const blob = new Blob([Buffer.from(png, 'base64')], { type: 'image/png' })
      form.set('image', blob, 'private.png')
      form.set('mask', blob, 'region.png')
      const submit = (key: string) =>
        fetch(base + '/v1/images/edits', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, 'idempotency-key': key },
          body: form,
        })
      expect((await submit('one-edit')).status).toBe(409)
      const response = await submit('second-edit')
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        created: expect.any(Number),
        data: [{ b64_json: png }],
      })
      expect(calls).toEqual(Array(2).fill('https://images.example.com/v1/images/edits'))
      const snapshot = await get<UserSnapshot>('/api/member/me', a.token)
      expect(snapshot.requests.map((r) => r.state)).toEqual(['settled', 'settled'])
      expect(JSON.stringify(snapshot)).not.toMatch(/studio-secret|private.png|iVBORw0KGgo/)
    } finally {
      await close()
    }
  })
  it('uses only the chosen image model capabilities, price, credential and upstream', async () => {
    const capabilities = {
      sizes: ['auto'],
      formats: ['png'],
      qualities: ['low'],
      backgrounds: ['opaque'],
      compression: false,
    }
    const model = 'studio-image'
    const endpoint = 'https://images.example.com/v1/images/generations'
    let sent = 0
    const { db, ledger, user, call, get, close } = await local({
      live: true,
      providerTransport: async (url, init) => {
        sent++
        expect(url).toBe(endpoint)
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer studio-secret')
        expect(JSON.parse(String(init?.body))).toEqual({
          model: 'vendor/photo',
          prompt: 'sea',
          size: 'auto',
          quality: 'low',
          background: 'opaque',
          output_format: 'png',
        })
        return Response.json({
          data: [
            {
              b64_json:
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            },
          ],
        })
      },
    })
    try {
      const draft = await modelDraft(db, model, {
        name: 'Studio Image',
        protocol: 'image',
        simulated: 0,
        enabled: 1,
        premium: 0,
        budget: 50000000,
        version: 0,
        output: 40000,
        maxOutput: 1,
        routes: [
          {
            channel: 'studio',
            upstream: 'vendor/photo',
            costOut: 1234,
            imageCapabilities: capabilities,
          },
        ],
      })
      await ledger.rate(draft)
      const a = await user('images')
      await ledger.issue(a.id, 'grant', 'bonus', 50_000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const catalog = await get<{ data: { id: string }[] }>('/v1/models', token)
      expect(catalog.data.find((m) => m.id === model)).toMatchObject({
        image_capabilities: capabilities,
        ready: true,
      })
      expect(JSON.stringify(catalog)).not.toMatch(
        /studio-secret|cent-secret|images\.example|vendor\/photo/,
      )
      const send = (fields: object) =>
        call('/v1/tools/image', token, { model, prompt: 'sea', ...fields })
      expect((await send({ quality: 'high' })).status).toBe(400)
      expect((await send({ size: '1024x1024' })).status).toBe(400)
      expect((await send({ background: 'transparent' })).status).toBe(400)
      expect((await send({ model: 'coder' })).status).toBe(400)
      expect((await send({ endpoint })).status).toBe(400)
      expect(sent).toBe(0)
      const ok = await send({})
      expect(ok.status).toBe(200)
      expect(ok.headers.get('x-charged-micro-cny')).toBe('40000')
      expect(await db.one('SELECT model,charged,cost FROM requests')).toEqual({
        model,
        charged: 40_000,
        cost: 1234,
      })
      expect(await ledger.member(a.id)).toMatchObject({ available: 10_000, held: 0 })
      expect((await send({})).status).toBe(402)
      expect(sent).toBe(1)
    } finally {
      await close()
    }
  })
  it('uses the approved database channel for both speech tools without exposing supplier keys', async () => {
    const paths: string[] = []
    const wav = Buffer.alloc(60)
    wav.write('RIFF')
    wav.write('WAVE', 8)
    const { user, base, get, ledger, call, close } = await local({
      live: true,
      providerTransport: async (url, init) => {
        paths.push(url)
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer voice-secret')
        if (url.endsWith('/tts')) {
          expect(JSON.parse(String(init.body))).toEqual({
            text: 'test',
            voice_id: 'stella',
            format: 'wav',
          })
          return new Response(wav)
        }
        expect((init.body as FormData).get('file')).toBeInstanceOf(Blob)
        return Response.json({ text: 'test', duration_ms: 1200 })
      },
    })
    try {
      const account = await user('voice')
      await ledger.issue(account.id, 'bonus', 'bonus', 50000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', account.token, {})
      const speech = await call('/v1/tools/tts', token, { text: 'test' })
      expect(speech.status).toBe(200)
      const response = await fetch(base + '/v1/tools/asr', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/octet-stream' },
        body: await speech.arrayBuffer(),
      })
      expect(await response.json()).toEqual({ text: 'test', duration_ms: 1200 })
      expect(paths).toEqual([
        'https://voice.example.com/v1/tools/tts',
        'https://voice.example.com/v1/tools/asr',
      ])
      const profile = await get<UserSnapshot>('/api/member/me', account.token)
      expect(JSON.stringify(profile)).not.toMatch(/voice-secret|voice\.example/)
      expect(profile.requests.map((r) => r.state)).toEqual(['settled', 'settled'])
    } finally {
      await close()
    }
  })
  it('lists database models at zero balance and refuses unfunded calls before dispatch', async () => {
    let dispatched = 0
    const { db, gateway, user, get, call, close } = await local({
      live: true,
      providerTransport: async () => {
        dispatched++
        throw Error('Unexpected dispatch')
      },
    })
    try {
      const model = 'gpt-6.3-astra'
      expect(await get('/api/models')).toEqual([
        { id: model, name: 'GPT-6.3 Astra', contextWindow: 300000 },
      ])
      const member = await user('chat')
      const { token } = await get<{ token: string }>('/api/member/gateway', member.token, {})
      const list = await get<{ data: { id: string; ready: boolean }[] }>('/v1/models', token)
      const models = ['deepseek-asr', 'deepseek-tts', 'gpt-6.3-astra', 'gpt-image-2.6-flare']
      expect(
        list.data
          .filter((m) => m.ready)
          .map((m) => m.id)
          .sort(),
      ).toEqual(models)
      const profile = await get<UserSnapshot>('/api/member/me', member.token)
      expect(profile.member.available).toBe(0)
      expect(
        profile.models
          .filter((m) => m.ready)
          .map((m) => m.model)
          .sort(),
      ).toEqual(models)
      const chat = await call('/v1/responses', token, { model, input: 'hello', stream: true })
      expect(chat.status).toBe(402)
      expect(chat.headers.has('x-request-id')).toBe(false)
      expect(await chat.json()).toMatchObject({
        error: { code: 'balance', message: 'Insufficient balance' },
      })
      const web = await call('/api/member/action', member.token, {
        kind: 'generate',
        model,
        version: 1,
        prompt: 'hello',
        maxOutput: 32,
        task: 'web',
        key: 'one',
      })
      expect(web.status).toBe(402)
      expect(await web.json()).toEqual({ error: 'balance' })
      expect((await call('/v1/tools/image', token, { prompt: 'hill' })).status).toBe(402)
      expect((await call('/v1/tools/tts', token, { text: 'hello' })).status).toBe(402)
      await db.set('live:legacy', 'yes')
      await gateway.initialize()
      expect(await db.config('live:legacy')).toBe('')
      expect((await call('/v1/responses', token, { model: 'coder', input: 'hello' })).status).toBe(
        409,
      )
      expect(dispatched).toBe(0)
      expect(await db.number('SELECT COUNT(*) FROM requests')).toBe(0)
      expect(await db.number('SELECT COUNT(*) FROM holds')).toBe(0)
      expect(await db.number("SELECT COUNT(*) FROM audit WHERE action='pause'")).toBe(3)
    } finally {
      await close()
    }
  })
  it('dispatches local generation directly and settles once on the shared ledger', async () => {
    let calls = 0
    const { db, user, get, ledger, close } = await local({ live: true })
    const account = await user('local')
    const { server } = await operationsServer(db, '.', {
      providerKey: testMaster,
      saveInitialPassword: async () => {},
      providerTransport: async (url, init) => {
        expect(String(url)).toBe('https://chat.example.com/v1/responses')
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-only')
        expect(await db.number("SELECT count(*) FROM sessions WHERE scope='gateway'")).toBe(0)
        calls++
        const response = {
          status: 'completed',
          usage: { input_tokens: 12, output_tokens: 3 },
          output: [{ type: 'message', content: [{ type: 'output_text', text: 'Hello' }] }],
        }
        return new Response(
          'data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n',
        )
      },
    })
    try {
      const origin = await listen(server)
      expect(await (await fetch(origin + '/health')).json()).toMatchObject({ gateway: 'direct' })
      const generate = () =>
        fetch(origin + '/api/member/action', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + account.token, 'content-type': 'application/json' },
          body: JSON.stringify({
            kind: 'generate',
            model: 'gpt-6.3-astra',
            version: 1,
            prompt: 'hello',
            maxOutput: 32,
            task: 'web',
            key: 'once',
          }),
        })
      const refused = await generate()
      expect(refused.status).toBe(402)
      expect(await refused.json()).toEqual({ error: 'balance' })
      expect(calls).toBe(0)
      expect(await db.number('SELECT count(*) FROM requests')).toBe(0)
      await ledger.issue(account.id, 'bonus', 'bonus', 1000000, null)
      const result = await generate()
      expect(result.status).toBe(200)
      const receipt = await db.get<{ id: string }>(
        'SELECT id FROM requests WHERE task=? AND state=?',
        'web',
        'settled',
      )
      expect(await result.json()).toMatchObject({ output: 'Hello', requestId: receipt.id })
      expect((await generate()).status).toBe(409)
      expect(calls).toBe(1)
      expect(await db.number("SELECT count(*) FROM sessions WHERE scope='gateway'")).toBe(0)
      expect(await db.number("SELECT count(*) FROM config WHERE name LIKE 'parent:%'")).toBe(0)
      const { token } = await get<{ token: string }>('/api/member/gateway', account.token, {})
      const catalog = async () => {
        const response = await fetch(origin + '/v1/models', {
          headers: { authorization: 'Bearer ' + token },
        })
        return response.json()
      }
      const models = await catalog()
      expect(models).toMatchObject({
        data: expect.arrayContaining([
          expect.objectContaining({ id: 'gpt-6.3-astra', ready: true }),
        ]),
      })
      expect(JSON.stringify(models)).not.toContain('test-only')
      await db.run("DELETE FROM config WHERE name='provider:chat'")
      expect(await catalog()).toMatchObject({
        data: expect.arrayContaining([
          expect.objectContaining({
            id: 'gpt-6.3-astra',
            ready: false,
            unavailable_reason: 'provider',
          }),
        ]),
      })
    } finally {
      server.close()
      await once(server, 'close')
      await close()
    }
  })
  it('fits live Responses to spendable credits and charges only the final usage', async () => {
    const model = 'gpt-6.3-astra'
    const sent: number[] = []
    const { ledger, user, call, get, close } = await local({
      live: true,
      providerTransport: async (_, init) => {
        const payload = JSON.parse(String(init?.body))
        sent.push(payload.max_output_tokens)
        if (payload.input === 'throttle') return new Response(null, { status: 429 })
        const usage = {
          input_tokens: 14000,
          input_tokens_details: { cached_tokens: 13800 },
          output_tokens: 70,
          output_tokens_details: { reasoning_tokens: 45 },
        }
        const response = { status: 'completed', output: [], usage }
        return new Response(
          'data: ' + JSON.stringify({ type: 'response.completed', response }) + '\n\n',
        )
      },
    })
    try {
      const a = await user('astra')
      await ledger.issue(a.id, 'pack', 'pack', 6_500_000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const body = {
        model,
        instructions: 'context '.repeat(9600),
        input: 'hello',
        max_output_tokens: 16384,
      }
      const send = (id: string, args = body) =>
        call('/v1/responses', token, args, { 'idempotency-key': id })
      const denied = await send('disabled')
      expect(denied.status).toBe(409)
      expect(denied.headers.has('x-request-id')).toBe(false)
      expect(sent).toEqual([])
      await ledger.issue(a.id, 'monthly', 'monthly', 3_320_967, null)
      expect((await send('one')).status).toBe(200)
      expect(sent[0]).toBeGreaterThanOrEqual(16)
      expect(sent[0]).toBeLessThan(16384)
      expect((await send('one')).status).toBe(409)
      expect((await send('two', { ...body, max_output_tokens: 100 })).status).toBe(200)
      expect(sent).toEqual([sent[0], 100])
      const failed = await call('/v1/responses', token, {
        model,
        input: 'throttle',
        stream: true,
        max_output_tokens: 100,
      })
      expect(failed.status).toBe(502)
      const id = failed.headers.get('x-request-id')
      expect(id).toMatch(/^R-[a-f0-9]{20}$/)
      expect(await get('/v1/receipts', token, { ids: [id] })).toMatchObject({
        calls: [{ id, model, state: 'released', chargedMicroCny: 0 }],
      })
      const charged = Math.ceil(200 * 57.6 + 13800 * 2.88 + 70 * 288)
      expect(await ledger.member(a.id)).toMatchObject({
        held: 0,
        monthly: 3_320_967 - 2 * charged,
        pack: 6_500_000,
      })
    } finally {
      await close()
    }
  })
  it('isolates video jobs and rejects media submitted through the text protocol', async () => {
    const { user, ownerLogin, operator, ledger, get, call, close } = await local()
    try {
      const a = await user('video'),
        b = await user('other')
      await ledger.issue(a.id, 'bonus', 'bonus', 100000, null)
      const owner = await ownerLogin(),
        finance = await operator(owner)
      const command = '/api/staff/command'
      const values = {
        name: 'Test',
        protocol: 'video',
        version: 0,
        maxOutput: 10,
        budget: 100000,
        premium: 0,
        enabled: 1,
        output: 200,
        routes: [{ channel: 'local-a', upstream: 'internal-upstream', costOut: 25 }],
      }
      await get(command, owner, {
        action: 'publishModel',
        target: 'film',
        values,
        reason: 'new model',
      })
      const { reviews } = await get<StaffData>('/api/staff/data?view=reviews', finance)
      await get(command, finance, { action: 'approve', target: reviews[0]!.id, reason: 'verified' })
      const lease = async (t: string) =>
        (await get<{ token: string }>('/api/member/gateway', t, {})).token
      const first = await lease(a.token),
        second = await lease(b.token)
      const req = {
        model: 'film',
        version: 1,
        prompt: 'sample',
        quantity: 5,
        channel: 'untrusted',
        cost: 0,
      }
      const path = '/v1/media/jobs'
      expect(
        (
          await call('/v1/messages', first, {
            ...req,
            messages: [{ role: 'user', content: 'input' }],
          })
        ).status,
      ).toBe(400)
      expect((await call(path, first, { ...req, quantity: 11 })).status).toBe(400)
      expect((await call(path, first, { ...req, protocol: 'speech' })).status).toBe(400)
      const start = await call(path, first, req, { 'idempotency-key': 'one' })
      expect(start.status).toBe(202)
      const id = start.headers.get('X-Request-Id')
      expect(await start.json()).toMatchObject({
        reserved: 1000,
        media: { protocol: 'video', quantity: 5 },
      })
      const job = path + '/' + id
      expect((await call(path, first, req, { 'idempotency-key': 'one' })).status).toBe(409)
      expect((await call(job, second)).status).toBe(404)
      expect((await call(job + '/cancel', second, {})).status).toBe(404)
      expect(await (await call(job, first)).text()).not.toMatch(
        /upstream|channel|private|sample|cost/,
      )
      expect(await get(job + '/cancel', first, {})).toMatchObject({ state: 'released', charged: 0 })
      expect((await ledger.member(a.id)).held).toBe(0)
    } finally {
      await close()
    }
  })
  it('requires an independent authorized reviewer and stores a single grant', async () => {
    const { db, user, ownerLogin, operator, get, call, close } = await local()
    try {
      const a = await user('member')
      const owner = await ownerLogin()
      const finance = await operator(owner)
      const cmd = '/api/staff/command'
      const grant = {
        action: 'grant',
        target: a.id,
        values: { points: 100, days: 30 },
        reason: 'ticket',
      }
      expect((await call(cmd, finance, grant)).status).toBe(403)
      await get(cmd, owner, grant)
      expect((await call(cmd, owner, grant)).status).toBe(409)
      const { reviews } = await get<StaffData>('/api/staff/data?view=reviews', owner)
      const approve = { action: 'approve', target: reviews[0]!.id, reason: 'verified' }
      expect((await call(cmd, owner, approve)).status).toBe(403)
      await get(cmd, finance, approve)
      expect((await call(cmd, finance, approve)).status).toBe(409)
      const profile = await get<UserSnapshot>('/api/member/me', a.token)
      expect(profile.member.available).toBe(1_300_000)
      expect(profile.entries).toHaveLength(1)
      expect(await db.number("SELECT count(*) FROM audit WHERE action='denied'")).toBe(4)
    } finally {
      await close()
    }
  })
  it('requires consent from the pack owner even for a gateway lease', async () => {
    const { user, ledger, get, call, close } = await local()
    try {
      const a = await user('packs')
      const b = await user('another')
      await ledger.issue(a.id, 'source', 'pack', 1_300_000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const create = () =>
        call('/v1/messages', token, {
          model: 'standard',
          messages: [{ role: 'user', content: 'draft' }],
        })
      const opt = { kind: 'spendPack', enabled: true, user: a.id }
      await get('/api/member/action', b.token, opt)
      expect((await create()).status).toBe(409)
      expect((await ledger.member(a.id)).available).toBe(1_300_000)
      await get('/api/member/action', a.token, opt)
      expect((await create()).status).toBe(200)
      await get('/api/member/action', a.token, { ...opt, enabled: false })
      expect((await create()).status).toBe(409)
      expect((await ledger.member(a.id)).held).toBe(0)
    } finally {
      await close()
    }
  })
  it('moves prepaid periods once for an independently approved extension and rejects a stale preview', async () => {
    const { user, ownerLogin, operator, ledger, db, call, get, close } = await local()
    try {
      const a = await user('extended')
      const owner = await ownerLogin()
      const finance = await operator(owner)
      const buy = async (id: string) =>
        ledger.payLocal(a.id, (await ledger.order(a.id, 'monthly', 1, id)).id)
      await buy('a')
      await buy('b')
      const before = await ledger.member(a.id)
      const cmd = '/api/staff/command'
      const request = async () => {
        const m = await ledger.member(a.id)
        await get(cmd, owner, {
          action: 'extend',
          target: a.id,
          values: { days: 3, cycleEnd: m.cycleEnd, memberUntil: m.memberUntil },
          reason: 'Outage',
        })
        const { reviews } = await get<StaffData>('/api/staff/data?view=reviews', finance)
        return { action: 'approve', target: reviews[0]!.id, reason: 'Checked' }
      }
      const ok = await request()
      expect((await call(cmd, owner, ok)).status).toBe(403)
      await get(cmd, finance, ok)
      expect((await call(cmd, finance, ok)).status).toBe(409)
      const shift = 3 * 86400000
      expect(await ledger.member(a.id)).toMatchObject({
        monthly: before.monthly,
        cycleEnd: before.cycleEnd + shift,
        memberUntil: before.memberUntil + shift,
      })
      expect(await db.number('SELECT expires FROM batches')).toBe(before.cycleEnd + shift)
      expect(await db.number('SELECT starts FROM periods WHERE issued=0')).toBe(
        before.cycleEnd + shift,
      )
      expect(await db.number('SELECT COUNT(*) FROM batches')).toBe(1)
      const stale = await request()
      await buy('c')
      expect((await call(cmd, finance, stale)).status).toBe(409)
    } finally {
      await close()
    }
  })
  it('limits exports to finance, records the range and omits personal and request data', async () => {
    const { user, ownerLogin, operator, ledger, db, call, get, close } = await local()
    try {
      const a = await user('sales')
      await ledger.payLocal(a.id, (await ledger.order(a.id, 'monthly', 1, 'order')).id)
      const r = await ledger.reserve(a.id, 'standard', 'r', 'private-task', 40, 50)
      await ledger.settle(r.id, { input: 3, output: 4, cached: 0, writes: 0 })
      const owner = await ownerLogin()
      const viewer = await operator(owner, 'read', 'auditor')
      const finance = await operator(owner)
      const route = '/api/staff/report'
      const query = { days: 2, reason: 'Compare trial costs' }
      expect((await call(route, viewer, query)).status).toBe(403)
      expect((await call(route, finance, { ...query, days: 32 })).status).toBe(400)
      const { csv } = await get<{ csv: string }>(route, finance, query)
      expect(csv).not.toMatch(/@|private-task|Compare trial costs/)
      expect(csv).not.toContain(a.id)
      const [header, , row] = csv.trim().split(/\r?\n/)
      const keys = header!.split(',')
      const value = (k: string) => row!.split(',')[keys.indexOf(k)]
      expect(value('test_receipts_cny')).toBe('39.00')
      expect(value('simulated_cost_cny')).toBe('0.000046')
      expect(value('live_cost_cny')).toBe('0.000000')
      expect(value('net_charged_cny')).toBe('0.000702')
      expect(value('settled')).toBe('1')
      expect(await db.number("SELECT COUNT(*) FROM audit WHERE action='dailyReport'")).toBe(1)
      expect(await db.number("SELECT COUNT(*) FROM audit WHERE action='denied'")).toBe(2)
    } finally {
      await close()
    }
  })
  it('finds an old order and only its matching batch entries across pages', async () => {
    const { user, ownerLogin, ledger, get, close } = await local()
    try {
      const a = await user('ledger')
      const owner = await ownerLogin()
      const order = await ledger.order(a.id, 'monthly', 1, 'start')
      await ledger.payLocal(a.id, order.id)
      for (let i = 0; i < 26; i++) {
        const pack = await ledger.order(a.id, 'pack', 1, 'pack-' + i)
        await ledger.payLocal(a.id, pack.id)
      }
      const orders = await get<StaffData>('/api/staff/data?view=orders&q=' + order.id, owner)
      expect(orders.orders.map((o) => o.id)).toEqual([order.id])
      const entries = await get<StaffData>('/api/staff/data?view=entries&q=' + order.id, owner)
      expect(entries.entries.map((e) => e.source)).toEqual([order.id])
    } finally {
      await close()
    }
  })
  it('does not allow staff management to cross the member session boundary', async () => {
    const { get, call, user, ownerLogin, access, close } = await local()
    try {
      const a = await user('isolated')
      const owner = await ownerLogin()
      const cmd = '/api/staff/command'
      const account = {
        action: 'staff',
        target: a.id,
        reason: 'setup',
        values: { role: 'support', enabled: 1 },
      }
      expect((await call(cmd, owner, account)).status).toBe(400)
      const revoke = {
        action: 'revoke',
        target: (await access.staff(owner)).id,
        reason: 'unrelated',
        values: { user: 'admin' },
      }
      expect((await call(cmd, owner, revoke)).status).toBe(404)
      await get('/api/staff/data', owner)
    } finally {
      await close()
    }
  })
})

describe('image edit request boundaries', () => {
  const source =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAC0lEQVR4nGNgQAYAAA4AAamRc7EAAAAASUVORK5CYII='
  const alpha =
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAC0lEQVR4nGNgQAcAABIAAXfx+gAAAAAASUVORK5CYII='
  const inline = (data: string) => ({ image_url: 'data:image/png;base64,' + data })
  const adapter = openAIImages('vendor/paint', { ...DEFAULT_IMAGE_CAPABILITIES, edits: true })
  const edit = { model: 'paint', prompt: 'blue', images: [inline(source)], mask: inline(alpha) }
  it('rejects unsupported edits, remote references and invalid masks before dispatch', () => {
    expect(() =>
      imageJob(openAIImages('generate', DEFAULT_IMAGE_CAPABILITIES), edit, true),
    ).toThrow()
    expect(() => imageJob(adapter, edit)).toThrow()
    for (const changes of [
      { images: [] },
      { images: [{ image_url: 'https://example.test/img.png' }] },
      { images: [{ ...inline(source), file_id: 'private' }] },
      { mask: inline(source) },
      { images: [inline(source + '?')] },
      {
        mask: inline(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        ),
      },
      { n: 2 },
      { endpoint: 'https://example.test/' },
      { mask: null },
    ])
      expect(() => imageJob(adapter, { ...edit, ...changes }, true)).toThrow()
  })
  it('keeps image order, strips filenames and forwards the adapter model and one mask', async () => {
    const form = new FormData()
    const blob = (data: string) => new Blob([Buffer.from(data, 'base64')], { type: 'image/png' })
    form.set('model', 'paint')
    form.set('prompt', 'blue')
    form.append('image[]', blob(source), 'private.png')
    form.append('image[]', blob(alpha), 'private2.png')
    form.set('mask', blob(alpha), 'mask.png')
    form.set('n', '1')
    const { body, quantity } = imageJob(adapter, await multipartEdit(form), true)
    expect(quantity).toBe(1)
    if (typeof body === 'string') throw Error('expected multipart')
    expect(body.get('model')).toBe('vendor/paint')
    expect(body.getAll('image[]')).toHaveLength(2)
    const file = body.getAll('image[]')[0] as File
    expect(file.name).not.toContain('private')
    expect(Buffer.from(await file.arrayBuffer()).toString('base64')).toBe(source)
    expect(Buffer.from(await (body.get('mask') as File).arrayBuffer()).toString('base64')).toBe(
      alpha,
    )
    form.append('prompt', 'duplicate')
    await expect(multipartEdit(form)).rejects.toThrow()
  })
})
