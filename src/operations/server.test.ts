import { testDatabase, postgresTests } from './test-database'
import { createHash } from 'node:crypto'
import { AccountApi, DESKTOP_CLIENT } from '@shared/account-api'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { Access, secret } from './access'
import { operationsServer } from './server'
import type { StaffData, UserSnapshot } from '@shared/operations'

async function local() {
  const db = await testDatabase()
  let initialPassword = ''
  const { server, access, ledger } = await operationsServer(db, '.', {
    saveInitialPassword: async (value) => {
      initialPassword = value
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing port')
  const base = 'http://127.0.0.1:' + address.port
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
  return { db, access, ledger, call, get, user, ownerLogin, operator, close, base, initialPassword }
}
describe.skipIf(!postgresTests)('operations authorization and stored records', () => {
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
      const credentials = { kind: 'signUp', email: 'desktop@example.test', password: secret() }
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
      expect(member.points).toBe(0)
      const order = await ledger.order(member.account.id, 'monthly', 1, 'desktop-plan')
      await ledger.payLocal(member.account.id, order.id)
      expect(await api.me(tokens.accessToken)).toMatchObject({
        subscription: 'active',
        points: 3000,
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
      expect((await api.me(tokens.accessToken)).points).toBeLessThan(3000)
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
      expect((await call(login, '', { ...original, newPassword: 'short' })).status).toBe(400)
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
    const { call, get, user, ownerLogin, close } = await local()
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
      await get('/api/member/logout', a.token, {})
      expect((await call('/v1/models', token)).status).toBe(401)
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
      expect(profile.member.available).toBe(100000)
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
      await ledger.issue(a.id, 'source', 'pack', 100_000, null)
      const { token } = await get<{ token: string }>('/api/member/gateway', a.token, {})
      const create = () =>
        call('/v1/messages', token, {
          model: 'standard',
          messages: [{ role: 'user', content: 'draft' }],
        })
      const opt = { kind: 'spendPack', enabled: true, user: a.id }
      await get('/api/member/action', b.token, opt)
      expect((await create()).status).toBe(409)
      expect((await ledger.member(a.id)).available).toBe(100_000)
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
