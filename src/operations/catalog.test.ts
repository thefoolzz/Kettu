import { testDatabase, postgresTests } from './test-database'
import { describe, it, expect } from 'vitest'
import { Access, type Staff } from './access'
import { DAY } from './database'
import { Gateway } from './gateway'
import { Ledger } from './ledger'
import { reconcile } from './reconcile'
import { Operations } from './staff'
import type { ModelProtocol } from '@shared/operations'

const owner: Staff = { user: 'owner', role: 'owner', id: 'o' }
const reviewer: Staff = { user: 'reviewer', role: 'finance', id: 'r' }
const support: Staff = { user: 'support', role: 'support', id: 's' }
async function setup() {
  let now = Date.UTC(2026, 11, 20)
  const db = await testDatabase(() => now)
  const ledger = new Ledger(db)
  const ops = new Operations(ledger, new Access(db))
  await db.run("INSERT INTO members VALUES('u','u@example.test','',0,?)", now)
  await ledger.issue('u', 'source', 'bonus', 1_000_000, null)
  const channel = (channel: string, costOut: number) => ({
    channel,
    upstream: 'private/model-' + channel,
    costIn: 2,
    costOut,
    costCached: 1,
    costWrite: 3,
  })
  const model = (protocol: ModelProtocol) => ({
    version: 0,
    protocol,
    name: 'Example',
    enabled: 1,
    premium: 0,
    input: 2,
    output: 125,
    cached: 1,
    write: 2,
    maxOutput: 8,
    budget: 50_000_000,
    routes: [channel('local-a', 310), channel('local-b', 720)],
  })
  const command = async (action: string, target: string, values: object = {}, actor = owner) =>
    ops.command(actor, { action, target, values, reason: 'verification' })
  const pending = async () =>
    (await db.get<{ id: string }>("SELECT id FROM reviews WHERE state='pending'")).id
  const approve = async () => command('approve', await pending(), {}, reviewer)
  const publish = async (protocol: ModelProtocol, other: object = {}) => {
    await command('publishModel', 'demo', { ...model(protocol), ...other })
    await approve()
  }
  const media = async (key = 'req', quantity = 2) =>
    ledger.media('u', {
      model: 'demo',
      prompt: 'private content',
      quantity,
      key,
      task: 'task',
      version: 1,
    })
  return {
    db,
    ledger,
    ops,
    command,
    model,
    approve,
    publish,
    media,
    advance: (ms = 60_000) => {
      now += ms
    },
  }
}
describe.skipIf(!postgresTests)('model routing and stored settlement', () => {
  it('requires approval, enforces protocol compatibility and hides procurement data', async () => {
    const { db, ops, command, approve, model } = await setup()
    try {
      await expect(command('publishModel', 'demo', model('image'), support)).rejects.toThrow(
        'forbidden',
      )
      await command('addChannel', 'pictures', {
        provider: 'Source',
        name: 'East',
        protocols: ['image'],
        budget: 1000000,
        parallel: 2,
      })
      await expect(
        command('publishModel', 'demo', {
          ...model('video'),
          routes: [{ ...model('video').routes[0], channel: 'pictures' }],
        }),
      ).rejects.toThrow('incompatible')
      await expect(
        command('publishModel', 'demo', {
          ...model('image'),
          routes: Array(2).fill(model('image').routes[0]),
        }),
      ).rejects.toThrow('duplicateChannel')
      await command('publishModel', 'demo', model('image'))
      expect((await ops.snapshot('u')).models.some((r) => r.model === 'demo')).toBe(false)
      await approve()
      expect((await ops.snapshot('u')).models.find((r) => r.model === 'demo')).toMatchObject({
        name: 'Example',
        protocol: 'image',
        version: 1,
      })
      expect(JSON.stringify(await ops.snapshot('u'))).not.toMatch(/private|costOut|local-a|budget/)
      expect(
        JSON.stringify(await ops.read(support, new URLSearchParams('view=reviews'))),
      ).not.toContain('private/model')
      await expect(command('price', 'demo', { ...model('image'), version: 1 })).rejects.toThrow(
        'managedModel',
      )
      await expect(command('publishModel', 'demo', model('image'))).rejects.toThrow('modelExists')
      await expect(
        command('publishModel', 'demo', { ...model('video'), version: 1 }),
      ).rejects.toThrow('incompatible')
    } finally {
      await db.close()
    }
  })
  it('locates an exact approval after newer proposals without exposing its costs to support', async () => {
    const { db, ops, command, model } = await setup()
    try {
      const id = await command('publishModel', 'poster', model('image'))
      await command('publishModel', 'later', model('video'))
      expect(id).toMatch(/^V-/)
      const query = new URLSearchParams({ view: 'reviews', q: String(id) })
      expect((await ops.read(owner, query)).reviews).toMatchObject([
        { id, target: 'poster', state: 'pending' },
      ])
      expect((await ops.read(support, query)).reviews).toEqual([])
      const catalog = new URLSearchParams({ view: 'models' })
      expect((await ops.read(support, catalog)).catalogReviews).toEqual([])
      expect((await ops.read(owner, catalog)).catalogReviews).toContainEqual({
        id,
        target: 'poster',
        kind: 'publishModel',
        name: 'Example',
      })
      await command('approve', String(id), {}, reviewer)
      expect((await ops.read(owner, query)).reviews).toMatchObject([
        { id, state: 'approved', feedback: 'verification' },
      ])
      query.set('filter', 'pending')
      expect((await ops.read(owner, query)).reviews).toEqual([])
      query.delete('filter')
      query.set('q', 'later')
      const other = (await ops.read(owner, query)).reviews[0]!
      await ops.command(reviewer, {
        action: 'reject',
        target: other.id,
        values: {},
        reason: 'Confirm the upstream ID',
      })
      expect((await ops.read(owner, query)).reviews).toMatchObject([
        { state: 'rejected', feedback: 'Confirm the upstream ID' },
      ])
      expect((await ops.read(owner, catalog)).catalogReviews).toEqual([])
      expect((await ops.read(support, query)).reviews).toEqual([])
    } finally {
      await db.close()
    }
  })
  it('uses one user price across upstreams and never charges if every route is paused', async () => {
    const { db, ledger, ops, publish, command, media } = await setup()
    try {
      await publish('image')
      await media()
      await command('stopChannel', 'local-a')
      await media('next')
      await expect(media()).rejects.toThrow('duplicate')
      await command('stopChannel', 'local-b')
      await expect(media('third')).rejects.toThrow('noRoute')
      const data = await ops.read(owner, new URLSearchParams('view=requests'))
      expect(data.requests).toMatchObject([
        {
          charged: 250,
          cost: 1440,
          dispatch: { channel: 'local-b', priority: 2 },
          media: { protocol: 'image', quantity: 2 },
        },
        { charged: 250, cost: 620, dispatch: { channel: 'local-a', priority: 1 } },
      ])
      expect(await ledger.member('u')).toMatchObject({ available: 999500, held: 0 })
      expect(JSON.stringify(await ops.snapshot('u'))).not.toMatch(/private|local-b/)
      expect((await reconcile(db)).differences).toBe(0)
    } finally {
      await db.close()
    }
  })
  it('respects in-flight limits and both budgets before recording any debit', async () => {
    const { db, ledger, command, approve, publish, media } = await setup()
    try {
      const cap = async (version: number, parallel: number, budget: number) => {
        await command('changeChannel', 'local-a', {
          version,
          name: 'Local A',
          parallel,
          budget,
          enabled: 1,
        })
        await approve()
      }
      await cap(1, 1, 620)
      await publish('video', { budget: 2060 })
      const first = await media('first')
      const second = await media('second')
      const route = async (id: string) =>
        db.get('SELECT channel,skipped FROM dispatches WHERE ref=?', id)
      expect(await route(first)).toEqual({ channel: 'local-a', skipped: '' })
      expect(await route(second)).toEqual({ channel: 'local-b', skipped: 'routeBusy' })
      await expect(media('over')).rejects.toThrow('budget')
      expect((await ledger.member('u')).held).toBe(500)
      expect(await db.number('SELECT count(*) FROM requests')).toBe(2)
      await ledger.cancelMedia('u', second)
      await cap(2, 2, 620)
      const third = await media('over')
      expect(await route(third)).toEqual({ channel: 'local-b', skipped: 'routeBudget' })
      await ledger.cancelMedia('u', first)
      expect(await route(await media('again'))).toEqual({ channel: 'local-a', skipped: '' })
      expect((await reconcile(db)).differences).toBe(0)
    } finally {
      await db.close()
    }
  })
  it('counts open holds across midnight without carrying over traffic from the previous day', async () => {
    const { db, ops, publish, media, advance, ledger } = await setup()
    try {
      advance(DAY - 1000)
      await publish('video', { budget: 620 })
      const id = await media()
      advance(1000)
      const summary = await ops.read(owner, new URLSearchParams('view=overview'))
      expect(summary).toMatchObject({
        health: [],
        channels: [],
        models: [],
        requests: [],
        orders: [],
        report: { requests: 0 },
      })
      const query = new URLSearchParams('view=models')
      const view = await ops.read(owner, query)
      expect(view.health).toMatchObject([{ model: 'demo', requests: 0, cost: 0, costLimit: 620 }])
      expect(view.channels.find((c) => c.id === 'local-a')).toMatchObject({ active: 1, used: 620 })
      await expect(media('again')).rejects.toThrow('budget')
      expect((await ops.read(support, query)).channels).toEqual([])
      await ledger.cancelMedia('u', id)
      await media('again')
      expect((await ops.read(owner, query)).health).toMatchObject([{ requests: 1, costLimit: 620 }])
    } finally {
      await db.close()
    }
  })
  it('filters stored dispatches by exact channel without exposing the routes to support', async () => {
    const { db, ops, publish, media, command } = await setup()
    try {
      await publish('image')
      const first = await media()
      await command('stopChannel', 'local-a')
      const second = await media('next')
      const query = new URLSearchParams('view=requests&filter=channelCode&q=local-b')
      expect((await ops.read(owner, query)).requests.map((r) => r.id)).toEqual([second])
      expect((await ops.read(support, query)).requests).toEqual([])
      query.set('filter', 'modelCode')
      query.set('q', 'demo')
      expect((await ops.read(owner, query)).requests.map((r) => r.id)).toEqual([second, first])
      query.set('q', 'dem')
      expect((await ops.read(owner, query)).requests).toEqual([])
    } finally {
      await db.close()
    }
  })
  it('rechecks pending edits after an emergency pause and preserves the approved routes', async () => {
    const { db, command, model, approve, publish, ops } = await setup()
    try {
      await publish('image')
      await command('publishModel', 'demo', { ...model('image'), version: 1, output: 2345 })
      await command('pause', 'demo')
      await expect(approve()).rejects.toThrow('stale')
      const rate = (await ops.read(owner, new URLSearchParams('view=models'))).models.find(
        (m) => m.model === 'demo',
      )
      expect(rate).toMatchObject({
        version: 2,
        enabled: 0,
        output: 125,
        name: 'Example',
        routes: [{ channel: 'local-a' }, { channel: 'local-b' }],
      })
      expect((await ops.snapshot('u')).models.some((m) => m.model === 'demo')).toBe(false)
    } finally {
      await db.close()
    }
  })
  it('freezes the approved price multiplier for holds and settlement, including cache usage', async () => {
    const { db, ledger, publish, model, command, approve, ops } = await setup()
    try {
      await publish('responses', { multiplier: 0.1 })
      const hold = await ledger.reserve('u', 'demo', 'before', 'task', 10, 8)
      expect(hold.amount).toBe(102)
      expect((await ops.snapshot('u')).models.find((r) => r.model === 'demo')).toMatchObject({
        multiplier: 0.1,
        version: 1,
      })
      await command('publishModel', 'demo', { ...model('responses'), version: 1, multiplier: 1 })
      await approve()
      const next = await ledger.reserve('u', 'demo', 'after', 'task', 10, 8)
      expect(next.amount).toBe(1020)
      const usage = { input: 3, output: 2, cached: 2, writes: 1 }
      expect(await ledger.settle(hold.id, usage)).toBe(26)
      expect(await ledger.settle(next.id, usage)).toBe(260)
      expect(await db.number('SELECT SUM(cost) FROM requests')).toBe(1262)
      expect(await ledger.member('u')).toMatchObject({ held: 0, available: 999714 })
      expect((await reconcile(db)).differences).toBe(0)
    } finally {
      await db.close()
    }
  })
  it('validates the multiplier and rounds the whole image charge only once', async () => {
    const { db, publish, command, model, media } = await setup()
    try {
      for (const multiplier of [0, -1, '0.1', 0.0000001, 101, null]) {
        await expect(
          command('publishModel', 'demo', { ...model('image'), multiplier }),
        ).rejects.toThrow('invalid')
      }
      await publish('image', { multiplier: 0.1, output: 50 })
      const id = await media()
      expect(await db.get('SELECT * FROM requests WHERE id=?', id)).toMatchObject({
        charged: 10,
        reserved: 10,
        cost: 620,
      })
    } finally {
      await db.close()
    }
  })
  it('settles a queued video at the frozen rate once, even across channel and price changes', async () => {
    const { db, ledger, publish, command, media, advance, model, approve } = await setup()
    try {
      await publish('video')
      const id = await media()
      expect((await ledger.member('u')).held).toBe(250)
      await expect(ledger.cancelMedia('other', id)).rejects.toThrow('missing')
      await command('stopChannel', 'local-a')
      await command('publishModel', 'demo', {
        ...model('video'),
        version: 1,
        output: 500,
        routes: [model('video').routes[1]],
      })
      await approve()
      await expect(media('stale')).rejects.toThrow('estimateChanged')
      advance()
      await ledger.maintain()
      await ledger.maintain()
      expect(await db.get('SELECT * FROM requests WHERE id=?', id)).toMatchObject({
        charged: 250,
        cost: 620,
        state: 'settled',
        input: 0,
        output: 0,
      })
      expect(await ledger.member('u')).toMatchObject({ held: 0, available: 999750 })
      expect((await reconcile(db)).differences).toBe(0)
    } finally {
      await db.close()
    }
  })
  it('releases a cancellation exactly once and prevents client-supplied speech units', async () => {
    const { db, ledger, publish, media, advance } = await setup()
    try {
      await publish('video')
      const id = await media()
      await ledger.cancelMedia('u', id)
      await expect(ledger.cancelMedia('u', id)).rejects.toThrow('stale')
      advance()
      await ledger.maintain()
      expect(await ledger.member('u')).toMatchObject({ held: 0, available: 1000000 })
      expect(await db.number('SELECT cost FROM requests')).toBe(0)
    } finally {
      await db.close()
    }
    const a = await setup()
    try {
      await a.publish('speech', { maxOutput: 500 })
      await expect(a.media()).rejects.toThrow('invalid')
      await a.media('ok', 15)
      expect((await a.ledger.member('u')).available).toBe(1000000 - 15 * 125)
    } finally {
      await a.db.close()
    }
  })
  it('never dispatches a catalog simulation through a configured live text provider', async () => {
    const { db, ledger, publish } = await setup()
    try {
      await publish('chat')
      await db.set('live:u', 'yes')
      let calls = 0
      const gateway = new Gateway(
        ledger,
        { chat: { endpoint: 'https://example.test', secret: 'example', model: 'other' } },
        async () => {
          calls++
          throw Error('unexpected')
        },
      )
      await gateway.initialize()
      const args = {
        user: 'u',
        protocol: 'chat' as const,
        requestKey: 'demo',
        body: { model: 'demo', messages: [{ role: 'user', content: 'private' }], max_tokens: 2 },
        signal: new AbortController().signal,
      }
      const run = await gateway.run(args)
      expect(calls).toBe(0)
      expect(await db.get('SELECT * FROM requests WHERE id=?', run.id)).toMatchObject({
        state: 'settled',
        version: 1,
      })
      expect(await db.number('SELECT COUNT(*) FROM dispatches')).toBe(1)
    } finally {
      await db.close()
    }
  })
})
