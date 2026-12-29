import { localCheckout, type Checkout, type PaymentEvent } from './checkout'
import {
  isTextModel,
  type CatalogRate,
  type Procurement,
  type Batch,
  type CreditEntry,
  type Member,
  type PaymentOrder,
  type ProductVersion,
  type Rate,
  type MeteredGeneration,
} from '@shared/operations'
import { check, Database, DAY, Fault, int, key, str, uid } from './database'
import { latestRates, plan, selectChannel, saveDispatch, receipts } from './catalog'

import { charge, cost, type Meter } from '@shared/operations-routing'
export { charge, cost, type Meter }
const emptyMeter = { input: 0, output: 0, cached: 0, writes: 0 }
export const latestProducts =
  'SELECT * FROM products p WHERE version=(SELECT MAX(version) FROM products WHERE sku=p.sku)'
export { latestRates }

// Periods are anchored in UTC. Clamping the 31st in February must not move the March renewal.
function monthAfter(start: number, anchor: number) {
  const next = new Date(start)
  next.setUTCMonth(next.getUTCMonth() + 2, 0)
  next.setUTCDate(Math.min(anchor, next.getUTCDate()))
  return next.valueOf()
}

export class Ledger {
  readonly db: Database
  readonly checkout: Checkout
  constructor(db: Database, checkout = localCheckout) {
    this.db = db
    this.checkout = checkout
  }
  member(user: string): Promise<Member> {
    return this.db.get<Member>(
      `SELECT m.id,m.email,m.locked,m.created,p.*,b.*,
        EXISTS(SELECT 1 FROM config WHERE name='spendPack:'||m.id AND value='yes') AS "spendPack"
      FROM members m CROSS JOIN LATERAL (
        SELECT COALESCE(MAX(ends),0) "memberUntil",COALESCE(MIN(ends),0) "cycleEnd"
        FROM periods WHERE "user"=m.id AND ends>?
      ) p CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(remaining) FILTER (WHERE kind='monthly'),0) monthly,
          COALESCE(SUM(remaining) FILTER (WHERE kind='pack'),0) pack,
          COALESCE(SUM(remaining-held) FILTER (WHERE kind='pack'),0) "packAvailable",
          COALESCE(SUM(remaining) FILTER (WHERE kind='bonus'),0) bonus,
          COALESCE(SUM(held),0) held, COALESCE(SUM(remaining-held),0) available
        FROM batches WHERE "user"=m.id
      ) b WHERE m.id=?`,
      this.db.now(),
      user,
    )
  }
  private async record(
    id: string,
    ref: string,
    event: CreditEntry['event'],
    delta: number,
    reserved: number,
  ) {
    const db = this.db
    // The aggregate sees the pre-update snapshot. Apply this entry's change exactly once.
    const result = await db.run(
      `WITH changed AS (
        UPDATE batches SET remaining=remaining+?,held=held+? WHERE id=?
        RETURNING id,"user",source
      ) INSERT INTO entries(id,"user",batch,source,ref,event,delta,reserved,balance,at)
        SELECT ?,c."user",c.id,c.source,?,?,?,?,
          (SELECT SUM(remaining-held) FROM batches WHERE "user"=c."user")+?::bigint-?::bigint,?
        FROM changed c`,
      delta,
      reserved,
      id,
      uid('E'),
      ref,
      event,
      delta,
      reserved,
      delta,
      reserved,
      db.now(),
    )
    check(result.changes === 1, 'missing', 404)
  }
  async issue(
    user: string,
    source: string,
    kind: Batch['kind'],
    points: number,
    expires: number | null,
  ) {
    const db = this.db
    check(Number.isSafeInteger(points) && points > 0)
    const id = uid('B')
    await db.run(
      'INSERT INTO batches(id,"user",kind,source,initial,remaining,expires) VALUES(?,?,?,?,?,0,?)',
      id,
      user,
      kind,
      source,
      points,
      expires,
    )
    await this.record(id, source, 'issue', points, 0)
  }
  // Call inside the mutation's transaction so the same balance is checked and consumed.
  async advance(user: string) {
    const db = this.db
    for (const b of await db.all<Batch>(
      'SELECT * FROM batches WHERE "user"=? AND expires<=? AND remaining>held',
      user,
      db.now(),
    )) {
      await this.record(b.id, b.source, 'expire', b.held - b.remaining, 0)
    }
    for (const p of await db.all<{ id: string; points: number; ends: number }>(
      'SELECT * FROM periods WHERE "user"=? AND starts<=? AND issued=0 ORDER BY starts',
      user,
      db.now(),
    )) {
      await this.issue(user, p.id, 'monthly', p.points, p.ends)
      await db.run('UPDATE periods SET issued=1 WHERE id=?', p.id)
      if (p.ends <= db.now()) {
        const b = await db.get<Batch>('SELECT * FROM batches WHERE source=?', p.id)
        await this.record(b.id, p.id, 'expire', -b.remaining, 0)
      }
    }
  }
  async order(user: string, sku: string, version: number, orderKey: string): Promise<PaymentOrder> {
    const db = this.db
    return db.transaction(async () => {
      const prev = await db.one<PaymentOrder>(
        'SELECT * FROM orders WHERE "user"=? AND "orderKey"=?',
        user,
        key(orderKey),
      )
      if (prev) {
        check(prev.sku === sku && prev.version === version, 'conflict', 409)
        return prev
      }
      const member = await this.member(user)
      check(!member.locked, 'locked', 403)
      check(!(await db.config('paymentsPaused')), 'paused', 409)
      const item = await db.get<ProductVersion>(latestProducts + ' AND sku=?', sku)
      check(item.enabled && item.version === version, 'stale', 409)
      if (item.sku === 'pack') check(member.memberUntil > db.now(), 'membership', 409)
      const id = uid('O')
      await db.run(
        `INSERT INTO orders(id,"user",sku,version,cents,points,state,"orderKey",created) VALUES(?,?,?,?,?,?,'pending',?,?)`,
        id,
        user,
        sku,
        version,
        item.cents,
        item.points,
        orderKey,
        db.now(),
      )
      return db.get<PaymentOrder>('SELECT * FROM orders WHERE id=?', id)
    })
  }
  async payLocal(user: string, id: string) {
    const db = this.db
    const order = await db.get<PaymentOrder>(
      'SELECT * FROM orders WHERE "user"=? AND id=?',
      user,
      id,
    )
    check(this.checkout.test, 'disabled', 403)
    if (order.state === 'pending') {
      check(!(await this.member(user)).locked, 'locked', 403)
      check(!(await db.config('paymentsPaused')), 'paused', 409)
      check(order.created + 30 * 60_000 > db.now(), 'expired', 409)
      if (order.sku === 'pack')
        check((await this.member(user)).memberUntil > db.now(), 'membership', 409)
    }
    await this.capture(this.checkout.pay(order))
    await this.fulfill(id)
  }
  // Only a verified channel event reaches here. Commit payment even if delivery fails later.
  async capture(e: PaymentEvent) {
    const db = this.db
    await db.transaction(async () => {
      const order = await db.get<PaymentOrder>('SELECT * FROM orders WHERE id=?', e.orderId)
      check(
        e.cents === order.cents && e.currency === 'CNY' && key(e.transactionId) && key(e.event),
        'payment',
        409,
      )
      const prev = await db.one<PaymentEvent>('SELECT * FROM paymentEvents WHERE event=?', e.event)
      if (prev) {
        check(prev.transactionId === e.transactionId && prev.orderId === e.orderId, 'conflict', 409)
        await db.audit('checkout', 'duplicate', e.orderId, e.transactionId)
        return
      }
      check(order.state === 'pending' || order.transactionId === e.transactionId, 'conflict', 409)
      check(
        !(await db.one(
          'SELECT 1 FROM orders WHERE "transactionId"=? AND id<>?',
          e.transactionId,
          e.orderId,
        )),
        'conflict',
        409,
      )
      await db.run(
        'INSERT INTO paymentEvents VALUES(?,?,?,?)',
        e.event,
        e.transactionId,
        e.orderId,
        db.now(),
      )
      if (order.state === 'pending') {
        await db.run(
          `UPDATE orders SET state='paid',paid=?,"transactionId"=? WHERE id=?`,
          db.now(),
          e.transactionId,
          e.orderId,
        )
        await db.audit('checkout', 'paid', e.orderId, e.transactionId)
      } else await db.audit('checkout', 'duplicate', e.orderId, e.transactionId)
    })
  }
  async fulfill(id: string, actor = 'checkout') {
    const db = this.db
    await db.transaction(async () => {
      const o = await db.get<PaymentOrder>('SELECT * FROM orders WHERE id=?', id)
      if (o.state === 'fulfilled' || o.state === 'refunded') return
      check(o.state === 'paid', 'payment', 409)
      await this.advance(o.user)
      if (o.sku === 'monthly') {
        const prior = await db.one<{ ends: number; anchor: number }>(
          'SELECT ends,anchor FROM periods WHERE "user"=? AND ends>? ORDER BY ends DESC LIMIT 1',
          o.user,
          db.now(),
        )
        const starts = prior?.ends ?? db.now()
        const anchor = prior?.anchor ?? new Date(starts).getUTCDate()
        await db.run(
          'INSERT INTO periods VALUES(?,?,?,?,?,?,0)',
          o.id,
          o.user,
          starts,
          monthAfter(starts, anchor),
          anchor,
          o.points,
        )
        await this.advance(o.user)
      } else await this.issue(o.user, id, 'pack', o.points, null)
      await db.run("UPDATE orders SET state='fulfilled' WHERE id=?", id)
      await db.audit(actor, 'fulfilled', id, o.user)
    })
  }
  // Move later periods from last to first to keep the unique start dates valid.
  async extend(user: string, cycleEnd: number, memberUntil: number, days: number) {
    const db = this.db
    await this.advance(user)
    const m = await this.member(user)
    check(
      cycleEnd > db.now() && m.cycleEnd === cycleEnd && m.memberUntil === memberUntil,
      'stale',
      409,
    )
    const shift = int(days, 1, 90) * DAY
    const periods = await db.all<{ id: string; starts: number; ends: number }>(
      'SELECT id,starts,ends FROM periods WHERE "user"=? AND ends>=? ORDER BY starts DESC',
      user,
      cycleEnd,
    )
    for (const period of periods) {
      const starts = period.ends === cycleEnd ? period.starts : period.starts + shift
      const ends = period.ends + shift
      await db.run(
        'UPDATE periods SET starts=?,ends=?,anchor=? WHERE id=?',
        starts,
        ends,
        new Date(ends).getUTCDate(),
        period.id,
      )
      await db.run(
        'UPDATE batches SET expires=? WHERE source=? AND "user"=?',
        ends,
        period.id,
        user,
      )
    }
  }
  async refund(id: string, approval: string) {
    const db = this.db
    const order = await db.get<PaymentOrder>('SELECT * FROM orders WHERE id=?', id)
    check(order.state === 'fulfilled' && order.sku === 'pack', 'ineligible', 409)
    const batch = await db.get<Batch>('SELECT * FROM batches WHERE source=?', id)
    check(batch.initial === batch.remaining && batch.held === 0, 'ineligible', 409)
    check(this.checkout.test, 'disabled', 403)
    this.checkout.refund(order, approval)
    await this.record(batch.id, approval, 'refund', -batch.remaining, 0)
    await db.run("UPDATE orders SET state='refunded',refunded=? WHERE id=?", db.now(), id)
  }
  async media(user: string, body: Record<string, unknown>) {
    const model = key(body.model)
    const r = await this.db.get<Rate>(latestRates + ' AND model=?', model)
    check(!isTextModel(r.protocol) && r.simulated === 1, 'protocol')
    check(body.protocol === undefined || body.protocol === r.protocol, 'protocol')
    check(body.version === r.version, 'estimateChanged', 409)
    const quantity = int(body.quantity, 1, r.maxOutput)
    if (r.protocol !== 'transcription') {
      const prompt = str(body.prompt, 32000)
      if (r.protocol === 'speech') check([...prompt].length === quantity, 'invalid')
    }
    const { id } = await this.reserve(
      user,
      model,
      key(body.key),
      key(body.task),
      0,
      quantity,
      r.version,
    )
    return id
  }
  async mediaReceipt(user: string, id: string) {
    const row = await this.db.get<MeteredGeneration>(
      `SELECT id,"user",model,task,version,state,reserved,charged,input,output,cached,writes,reason,at,finished
      FROM requests WHERE "user"=? AND id=?`,
      user,
      id,
    )
    const result = (await receipts(this.db, [row]))[0]!
    check(result.media, 'missing', 404)
    return result
  }
  async cancelMedia(user: string, id: string) {
    await this.db.transaction(async () => {
      const receipt = await this.mediaReceipt(user, id)
      check(
        receipt.state === 'reserved' && receipt.media?.due && receipt.media.due > this.db.now(),
        'stale',
        409,
      )
      await this.resolve(id, null, 'cancelled')
    })
  }
  async finishMedia() {
    const db = this.db
    const pending = await db.all<{ ref: string }>(
      `SELECT d.ref FROM dispatches d JOIN requests r ON r.id=d.ref
      WHERE d.due<=? AND r.state='reserved'`,
      db.now(),
    )
    for (const { ref } of pending) await this.settle(ref, emptyMeter)
  }
  async reserve(
    user: string,
    model: string,
    requestKey: string,
    task: string,
    inputLimit: number,
    outputLimit: number,
    expectedVersion?: number,
    responseEstimate?: number,
  ) {
    const db = this.db
    return db.transaction(async () => {
      await this.advance(user)
      const member = await this.member(user)
      check(!member.locked, 'locked', 403)
      const rate = await db.get<Rate>(latestRates + ' AND model=?', model)
      check(rate.enabled, 'paused', 409)
      check(!expectedVersion || expectedVersion === rate.version, 'stale', 409)
      check(!rate.premium || member.memberUntil > db.now(), 'membership', 409)
      int(outputLimit, 1, rate.maxOutput)
      if (isTextModel(rate.protocol)) int(inputLimit, 1, 2_000_000)
      else check(inputLimit === 0, 'protocol')
      const holdRate = { ...rate, input: Math.max(rate.input, rate.cached, rate.write) }
      const holdFor = (output: number) =>
        charge(holdRate, { ...emptyMeter, input: responseEstimate ?? inputLimit, output })
      if (responseEstimate !== undefined) {
        check(rate.protocol === 'responses' && !rate.simulated, 'protocol')
        int(responseEstimate, 1, 2_000_000)
        // Fit the upstream ceiling to the same wallet snapshot that will fund the hold.
        const available = member.available - (member.spendPack ? 0 : member.packAvailable)
        let low = Math.min(16, outputLimit)
        let high = outputLimit
        if (holdFor(high) > available) {
          while (low < high) {
            const mid = Math.ceil((low + high) / 2)
            if (holdFor(mid) <= available) low = mid
            else high = mid - 1
          }
          outputLimit = low
        }
      }
      const amount = holdFor(outputLimit)
      const { duplicate, active, spent } = await db.get<{
        duplicate: boolean
        active: number
        spent: number
      }>(
        `SELECT EXISTS(SELECT 1 FROM requests WHERE "user"=? AND "requestKey"=?) AS duplicate,
          (SELECT COUNT(*) FROM requests WHERE "user"=? AND state='reserved') AS active,
          COALESCE(SUM(CASE WHEN state IN ('reserved','uncertain') THEN "costLimit" ELSE cost END),0) AS spent
          FROM requests WHERE model=? AND (at>=? OR state IN ('reserved','uncertain'))`,
        user,
        key(requestKey),
        user,
        model,
        Math.floor(db.now() / DAY) * DAY,
      )
      check(!duplicate, 'duplicate', 409)
      check(active < 3, 'concurrency', 429)
      check(member.available >= amount, 'balance', 402)
      check(
        member.spendPack || member.available - member.packAvailable >= amount,
        'packDisabled',
        409,
      )
      const selection = await selectChannel(db, rate, inputLimit, outputLimit, rate.budget - spent)
      const id = uid('R')
      await db.run(
        `INSERT INTO requests(id,"user",model,task,version,state,reserved,at,"costLimit","requestKey")
        VALUES(?,?,?,?,?,'reserved',?,?,?,?)`,
        id,
        user,
        model,
        key(task),
        rate.version,
        amount,
        db.now(),
        selection.limit,
        requestKey,
      )
      await saveDispatch(db, id, selection, rate.protocol, outputLimit)
      let needed = amount
      for (const batch of await db.all<Batch>(
        `SELECT * FROM batches WHERE "user"=? AND remaining>held
        ORDER BY expires IS NULL,expires,CASE kind WHEN 'monthly' THEN 0 WHEN 'bonus' THEN 1 ELSE 2 END,rowid`,
        user,
      )) {
        if (!needed) break
        if (batch.kind === 'pack' && !member.spendPack) continue
        const part = Math.min(needed, batch.remaining - batch.held)
        await this.record(batch.id, id, 'hold', 0, part)
        await db.run('INSERT INTO holds(ref,batch,amount) VALUES(?,?,?)', id, batch.id, part)
        needed -= part
      }
      check(!needed, 'balance', 402)
      if (rate.simulated && !isTextModel(rate.protocol) && rate.protocol !== 'video')
        await this.resolve(id, emptyMeter, '')
      return { id, rate, amount, outputLimit, dispatch: selection.dispatch }
    })
  }
  async settle(id: string, meter: Meter | null, reason = '', firstByte: number | null = null) {
    const db = this.db
    return db.transaction(async () => this.resolve(id, meter, reason, firstByte))
  }
  async resolve(id: string, meter: Meter | null, reason: string, firstByte: number | null = null) {
    const db = this.db
    const req = await db.get<MeteredGeneration>('SELECT * FROM requests WHERE id=?', id)
    if (req.state !== 'reserved' && req.state !== 'uncertain') return req.charged
    const rate = await db.get<Rate>(
      'SELECT * FROM rates WHERE model=? AND version=?',
      req.model,
      req.version,
    )
    const dispatch = await db.one<Procurement & { quantity: number }>(
      'SELECT * FROM dispatches WHERE ref=?',
      id,
    )
    const m = meter ?? emptyMeter
    for (const n of Object.values(m)) int(n, 0, 10_000_000)
    const units = meter && dispatch && !isTextModel(rate.protocol) ? dispatch.quantity : 0
    const billable = units ? { ...emptyMeter, output: units } : m
    const actual = charge(rate, billable)
    const total = Math.min(req.reserved, actual)
    let left = total
    for (const hold of await db.all<{ batch: string; amount: number }>(
      'SELECT * FROM holds WHERE ref=? ORDER BY rowid',
      id,
    )) {
      const use = Math.min(hold.amount, left)
      if (use) await this.record(hold.batch, id, 'spend', -use, -use)
      if (hold.amount > use) await this.record(hold.batch, id, 'release', 0, use - hold.amount)
      await db.run('UPDATE holds SET charged=? WHERE ref=? AND batch=?', use, id, hold.batch)
      left -= use
    }
    check(!left, 'conflict', 409)
    await this.advance(req.user)
    await db.run(
      `UPDATE requests SET state=?,charged=?,input=?,output=?,cached=?,writes=?,cost=?,reason=?,"firstByte"=?,finished=? WHERE id=?`,
      meter ? 'settled' : 'released',
      total,
      m.input,
      m.output,
      m.cached,
      m.writes,
      cost(dispatch ?? rate, billable),
      actual > total ? 'capped' : reason,
      firstByte,
      db.now(),
      id,
    )
    if (actual > total) {
      await db.audit('gateway', 'capped', id, String(actual))
      await this.pause(req.model)
    }
    return total
  }
  async pause(model: string) {
    const rate = await this.db.get<Rate>(latestRates + ' AND model=?', model)
    if (rate.enabled) await this.rate({ ...rate, enabled: 0 })
  }
  async rate(r: CatalogRate) {
    await this.db.run(
      `INSERT INTO rates(model,protocol,version,input,output,cached,write,"costIn","costOut","costCached","costWrite","maxOutput",budget,premium,enabled,simulated,"contextWindow",multiplier) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      r.model,
      r.protocol,
      r.version + 1,
      r.input,
      r.output,
      r.cached,
      r.write,
      r.costIn,
      r.costOut,
      r.costCached,
      r.costWrite,
      r.maxOutput,
      r.budget,
      r.premium,
      r.enabled,
      r.simulated,
      r.contextWindow ?? null,
      r.multiplier ?? 1,
    )
    const config = r.routes ? r : await plan(this.db, r)
    if (config)
      await this.db.run(
        'INSERT INTO modelPlans VALUES(?,?,?,?)',
        r.model,
        r.version + 1,
        config.name!,
        JSON.stringify(config.routes),
      )
  }
  async reverse(id: string, review: string) {
    const db = this.db
    const req = await db.get<MeteredGeneration>('SELECT * FROM requests WHERE id=?', id)
    check(req.state === 'settled' && req.charged > 0, 'ineligible', 409)
    await this.advance(req.user)
    let expired = 0
    for (const h of await db.all<{ batch: string; charged: number; expires: number | null }>(
      'SELECT h.batch,h.charged,b.expires FROM holds h JOIN batches b ON b.id=h.batch WHERE h.ref=? AND h.charged>0',
      id,
    )) {
      if (h.expires !== null && h.expires <= db.now()) expired += h.charged
      else await this.record(h.batch, id, 'restore', h.charged, 0)
    }
    if (expired) await this.issue(req.user, review, 'bonus', expired, db.now() + 30 * DAY)
    await db.run("UPDATE requests SET state='reversed' WHERE id=?", id)
  }
  async uncertain(id: string, reason: string) {
    await this.db.run(
      "UPDATE requests SET state='uncertain',reason=? WHERE id=? AND state='reserved'",
      reason,
      id,
    )
  }
  async maintain() {
    await this.finishMedia()
    const db = this.db
    for (const o of await db.all<{ id: string }>(
      "SELECT id FROM orders WHERE state='paid' ORDER BY paid LIMIT 100",
    )) {
      try {
        await this.fulfill(o.id)
      } catch (error) {
        if (!(error instanceof Fault)) throw error
      }
    }
    await db.transaction(async () => {
      for (const { user } of await db.all<{ user: string }>(
        `SELECT "user" FROM periods WHERE issued=0 AND starts<=?
        UNION SELECT "user" FROM batches WHERE expires<=? AND remaining>held`,
        db.now(),
        db.now(),
      ))
        await this.advance(user)
      await db.run(
        "UPDATE orders SET state='cancelled' WHERE state='pending' AND created<=?",
        db.now() - 30 * 60_000,
      )
      await db.run(
        "UPDATE requests SET state='uncertain',reason='timeout' WHERE state='reserved' AND at<?",
        db.now() - 15 * 60_000,
      )
      for (const { id } of await db.all<{ id: string }>(
        "SELECT id FROM requests WHERE state='uncertain' AND at<=?",
        db.now() - DAY,
      )) {
        await this.resolve(id, null, 'timeout')
        await db.audit('gateway', 'release', id, 'timeout')
      }
      await db.run('DELETE FROM desktop_codes WHERE expires<=?', db.now())
      await db.run('DELETE FROM sessions WHERE expires<=?', db.now())
      await db.run(
        "DELETE FROM config WHERE name LIKE 'parent:%' AND NOT EXISTS (SELECT 1 FROM sessions WHERE id=substr(config.name,8))",
      )
    })
  }
}
