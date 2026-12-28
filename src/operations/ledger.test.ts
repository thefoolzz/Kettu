import { testDatabase, postgresTests } from './test-database'
import { localCheckout } from './checkout'
import { describe, expect, it } from 'vitest'
import { DAY } from './database'
import { Ledger } from './ledger'
import type { PaymentOrder } from '@shared/operations'

async function fixture() {
  let now = Date.UTC(2027, 0, 31, 12)
  const db = await testDatabase(() => now)
  await db.run("INSERT INTO members VALUES('u','u@example.test','',0,?)", now)
  const l = new Ledger(db)
  const buy = async (sku: 'monthly' | 'pack', id: string) => {
    const o = await l.order('u', sku, 1, id)
    await l.payLocal('u', o.id)
    return o
  }
  return {
    db,
    l,
    buy,
    move: async (days: number) => {
      now += DAY * days
      await l.maintain()
    },
  }
}

describe.skipIf(!postgresTests)('stored membership and quota boundaries', () => {
  it('recovers paid orders exactly once across duplicate transaction notifications', async () => {
    const { l, db } = await fixture()
    const o = await l.order('u', 'monthly', 1, 'buy')
    const e = localCheckout.pay(o)
    await expect(l.capture({ ...e, cents: 0 })).rejects.toThrow('payment')
    for (let i = 0; i < 10; i++) await l.capture({ ...e, event: 'test-' + i })
    expect((await l.member('u')).available).toBe(0)
    await l.maintain()
    await l.fulfill(o.id)
    expect((await l.member('u')).available).toBe(o.points)
    expect(await db.number('SELECT COUNT(*) FROM entries')).toBe(1)
    expect((await l.order('u', 'monthly', 1, 'buy')).id).toBe(o.id)
    const another = await l.order('u', 'monthly', 1, 'buy2')
    await expect(l.capture({ ...e, orderId: another.id })).rejects.toThrow('conflict')
    await expect(l.payLocal('other', o.id)).rejects.toThrow('missing')
    await db.close()
  })
  it('anchors month ends and keeps pack balances after expiry', async () => {
    const { db, l, buy, move } = await fixture()
    const first = await buy('monthly', 'a')
    await buy('monthly', 'b')
    const pack = await buy('pack', 'p')
    expect((await l.member('u')).monthly).toBe(first.points)
    expect((await l.member('u')).memberUntil).toBe(Date.UTC(2027, 2, 31, 12))
    await move(28)
    expect((await l.member('u')).available).toBe(first.points + pack.points)
    await move(31)
    expect((await l.member('u')).available).toBe(pack.points)
    await expect(buy('pack', 'p2')).rejects.toThrow('membership')
    await db.close()
  })
  it('reserves once and disallows simultaneous use of the same funds', async () => {
    const { l, db } = await fixture()
    await l.issue('u', 'grant', 'bonus', 650, null)
    const r = await l.reserve('u', 'standard', 'a', 't', 1, 3)
    await expect(l.reserve('u', 'standard', 'a', 't', 1, 3)).rejects.toThrow('duplicate')
    await expect(l.reserve('u', 'standard', 'b', 't', 1, 3)).rejects.toThrow('balance')
    await l.settle(r.id, { input: 1, output: 1, cached: 0, writes: 0 })
    await l.settle(r.id, { input: 1, output: 1, cached: 0, writes: 0 })
    expect(await l.member('u')).toMatchObject({ available: 468, held: 0 })
    expect(await db.number('SELECT SUM(delta-reserved) FROM entries')).toBe(468)
    await db.close()
  })
  it('records split allocation and never refunds a held pack', async () => {
    const { db, l, buy } = await fixture()
    await db.run("UPDATE products SET points=260 WHERE sku='monthly'")
    await db.run("UPDATE products SET points=1300 WHERE sku='pack'")
    await buy('monthly', 'a')
    const pack = await buy('pack', 'b')
    await expect(l.reserve('u', 'standard', 'op', 'job', 8, 2)).rejects.toThrow('packDisabled')
    expect((await l.member('u')).held).toBe(0)
    await db.set('spendPack:u', 'yes')
    const { id } = await l.reserve('u', 'standard', 'op', 'job', 8, 2)
    await expect(db.transaction(async () => l.refund(pack.id, 'F'))).rejects.toThrow('ineligible')
    expect(await l.settle(id, { input: 4, output: 2, cached: 0, writes: 0 })).toBe(416)
    expect(await l.member('u')).toMatchObject({ monthly: 0, pack: 1144, available: 1144 })
    await db.transaction(async () => l.reverse(id, 'review'))
    expect(await l.member('u')).toMatchObject({ monthly: 260, pack: 1300, available: 1560 })
    await expect(l.reverse(id, 'review')).rejects.toThrow('ineligible')
    await db.transaction(async () => l.refund(pack.id, 'F'))
    expect((await db.get<PaymentOrder>('SELECT * FROM orders WHERE id=?', pack.id)).state).toBe(
      'refunded',
    )
    expect((await l.member('u')).available).toBe(260)
    await db.close()
  })
  it('expires released holds at rollover without charging a new period', async () => {
    const { db, l, buy, move } = await fixture()
    const a = await buy('monthly', 'a')
    await buy('monthly', 'b')
    await move(27.999)
    const { id } = await l.reserve('u', 'standard', 'op', 'job', 8, 2)
    await move(0.002)
    await l.settle(id, { input: 1, output: 1, cached: 0, writes: 0 })
    expect(await l.member('u')).toMatchObject({ monthly: a.points, available: a.points, held: 0 })
    await db.close()
  })
  it('releases unverified usage only after the settlement window', async () => {
    const { db, l, buy, move } = await fixture()
    const a = await buy('monthly', 'a')
    const { id } = await l.reserve('u', 'standard', 'op', 'job', 8, 2)
    await l.uncertain(id, 'interrupted')
    await move(0.5)
    expect((await l.member('u')).held).toBeGreaterThan(0)
    await move(0.5)
    expect((await l.member('u')).available).toBe(a.points)
    expect(await l.settle(id, { input: 1, output: 1, cached: 0, writes: 0 })).toBe(0)
    await db.close()
  })
})
