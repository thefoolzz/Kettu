import type {
  ChannelHealth,
  CreditEntry,
  Member,
  MeteredGeneration,
  Operation,
  PaymentOrder,
  ProductVersion,
  Rate,
  Review,
  StaffData,
  UserSnapshot,
} from '@shared/operations'
import { ALLOWANCE_STEP } from '@shared/operations'
import {
  catalogRates,
  channels,
  channelDraft,
  saveChannel,
  memberModels,
  modelDraft,
  priceMultiplier,
  unitPrice,
  plan,
  receipts,
} from './catalog'
import { MAX_SALE_RATE } from '@shared/model-billing'
import type { ProviderConnections } from './provider-connections'
import { reconcile } from './reconcile'
import { Access, permit, type Staff } from './access'
import { check, DAY, int, key, object, str, uid } from './database'
import { latestProducts, latestRates, Ledger } from './ledger'

const orderCols = 'id,"user",sku,version,cents,points,state,"transactionId",created,paid,refunded'
const sessionCols = 'id,"user",device,expires,created'
const requestCols =
  'id,"user",model,task,version,state,reserved,charged,input,output,cached,writes,reason,at,finished'
const periodCols = 'id,"user",starts,ends,points,issued'
const PAGE = 25
const operations: Operation[] = [
  'extend',
  'grant',
  'refund',
  'reverse',
  'release',
  'price',
  'product',
  'changeChannel',
  'publishModel',
]
type Body = Record<string, unknown>
const mask = (user: Member) => ({
  ...user,
  email: user.email.slice(0, 1) + '***@' + user.email.split('@')[1],
})
export class Operations {
  readonly ledger: Ledger
  readonly access: Access
  constructor(
    ledger: Ledger,
    access: Access,
    private readonly connections?: ProviderConnections,
  ) {
    this.ledger = ledger
    this.access = access
  }
  async snapshot(user: string): Promise<UserSnapshot> {
    await this.ledger.finishMedia()
    const db = this.ledger.db
    return db.transaction(async () => {
      await this.ledger.advance(user)
      // Fetch the bounded history in one round trip while the wallet transaction is open.
      const asOf = db.now()
      const history = await db.get<
        Omit<UserSnapshot, 'models' | 'member' | 'testPayments' | 'asOf'>
      >(
        `WITH account AS (SELECT ?::text AS uid)
         SELECT EXISTS(SELECT 1 FROM config WHERE name='live:'||uid AND value='yes') AS "liveAllowed",
           COALESCE((SELECT value FROM config WHERE name='notice'),'') AS notice,
           ARRAY(SELECT row_to_json(p) FROM (${latestProducts} AND enabled=1 ORDER BY sku) p
             WHERE NOT EXISTS(SELECT 1 FROM config WHERE name='paymentsPaused' AND value<>'')) products,
           ARRAY(SELECT row_to_json(o) FROM (SELECT ${orderCols} FROM orders
             WHERE "user"=uid ORDER BY rowid DESC LIMIT 50) o) orders,
           ARRAY(SELECT row_to_json(s) FROM (SELECT ${sessionCols} FROM sessions
             WHERE "user"=uid AND scope='member' AND expires>? ORDER BY created DESC LIMIT 50) s) sessions,
           ARRAY(SELECT row_to_json(r) FROM (SELECT ${requestCols} FROM requests
             WHERE "user"=uid ORDER BY rowid DESC LIMIT 50) r) requests,
           ARRAY(SELECT to_jsonb(e)-'rowid' FROM entries e
             WHERE "user"=uid ORDER BY rowid DESC LIMIT 100) entries,
           ARRAY(SELECT to_jsonb(b)-'rowid' FROM batches b
             WHERE "user"=uid AND remaining>0 ORDER BY rowid DESC LIMIT 50) batches,
           ARRAY(SELECT row_to_json(p) FROM (SELECT ${periodCols} FROM periods
             WHERE "user"=uid ORDER BY starts DESC LIMIT 30) p) periods
         FROM account`,
        user,
        asOf,
      )
      return {
        ...history,
        asOf,
        member: await this.ledger.member(user),
        testPayments: this.ledger.checkout.test,
        models: await memberModels(db),
        requests: await receipts(db, history.requests),
      }
    })
  }
  private async report(overview: boolean, seeCosts: boolean) {
    const db = this.ledger.db
    const at = db.now()
    const pending = await db.number(
      "SELECT count(*) FROM reviews WHERE state='pending'" +
        (seeCosts ? '' : " AND kind NOT IN ('price','product','publishModel','changeChannel')"),
    )
    if (!overview) return { at, pending }
    const from = Math.floor(at / DAY) * DAY
    return {
      at,
      pending,
      users: await db.number('SELECT count(*) FROM members'),
      members: await db.number(
        'SELECT count(DISTINCT "user") FROM periods WHERE starts<=? AND ends>?',
        db.now(),
        db.now(),
      ),
      unpaidCredits: await db.number("SELECT count(*) FROM orders WHERE state='paid'"),
      uncertain: await db.number("SELECT count(*) FROM requests WHERE state='uncertain'"),
      requests: await db.number('SELECT count(*) FROM requests WHERE at>=?', from),
      income: seeCosts ? await db.number('SELECT sum(cents) FROM orders WHERE paid>=?', from) : 0,
      refunds: seeCosts
        ? await db.number('SELECT sum(cents) FROM orders WHERE refunded>=?', from)
        : 0,
      active: seeCosts
        ? 0
        : await db.number('SELECT count(DISTINCT "user") FROM requests WHERE at>=?', from),
    }
  }
  async read(actor: Staff, query: URLSearchParams): Promise<StaffData> {
    const db = this.ledger.db
    const page = int(Number(query.get('page') ?? 0), 0, 100000)
    const find = (query.get('q') ?? '').trim().toLowerCase()
    check(find.length <= 180)
    const view = query.get('view') ?? 'users'
    const filter = query.get('filter') ?? ''
    const match = find
      ? await db.one<{ user: string; kind: string; ref: string }>(
          `SELECT id "user",'member' kind,id ref FROM members WHERE lower(id)=? OR email=?
     UNION ALL SELECT "user",'order',id FROM orders WHERE lower(id)=? OR lower("transactionId")=?
     UNION ALL SELECT "user",'request',id FROM requests WHERE lower(id)=?
     UNION ALL SELECT "user",'entry',id FROM entries WHERE lower(id)=?
     UNION ALL SELECT "user",'batch',id FROM batches WHERE lower(id)=?
     UNION ALL SELECT "user",'task',task FROM requests WHERE lower(task)=? LIMIT 1`,
          ...Array<string>(8).fill(find),
        )
      : undefined
    const user = match?.user
    const where = find ? (user ? ' AND "user"=?' : ' AND FALSE') : ''
    const params = user ? [user] : []
    let more = false
    async function list<T>(
      name: string,
      sql: string,
      values: (number | string)[] = [],
    ): Promise<T[]> {
      if (view !== name) return []
      const rows = await db.all<T>(sql + ' LIMIT ? OFFSET ?', ...values, PAGE + 1, page * PAGE)
      more = rows.length > PAGE
      return rows.slice(0, PAGE)
    }
    const users = await list<{ id: string }>(
      'users',
      'SELECT id FROM members WHERE TRUE' +
        where.replace('"user"=', 'id=') +
        ' ORDER BY rowid DESC',
      params,
    )
    const selected = await Promise.all(
      users.map(async ({ id }) => mask(await this.ledger.member(id))),
    )
    const exact = (fields: Record<string, string>) => {
      const field = match && fields[match.kind]
      return {
        sql: field ? where + ' AND ' + field + '=?' : where,
        values: field && match ? [...params, match.ref] : params,
      }
    }
    const seeCosts = actor.role !== 'support'
    const o = exact({ order: 'id' })
    const e = exact({ entry: 'id', batch: 'batch', order: 'source', request: 'ref' })
    const r =
      filter === 'modelCode'
        ? { sql: ' AND model=?', values: [find] }
        : filter === 'channelCode'
          ? seeCosts
            ? { sql: ' AND id IN (SELECT ref FROM dispatches WHERE channel=?)', values: [find] }
            : { sql: ' AND FALSE', values: [] }
          : exact({ request: 'id', task: 'task' })
    const orders = await list<PaymentOrder>(
      'orders',
      'SELECT ' +
        orderCols +
        ' FROM orders WHERE TRUE' +
        o.sql +
        (filter === 'paid' ? " AND state='paid'" : '') +
        ' ORDER BY rowid DESC',
      o.values,
    )
    const requests = await list<MeteredGeneration>(
      'requests',
      'SELECT ' +
        requestCols +
        ',cost,"firstByte" FROM requests WHERE TRUE' +
        r.sql +
        (filter === 'uncertain' ? " AND state='uncertain'" : '') +
        ' ORDER BY rowid DESC',
      r.values,
    )
    const entries = await list<CreditEntry>(
      'entries',
      'SELECT * FROM entries WHERE TRUE' + e.sql + ' ORDER BY rowid DESC',
      e.values,
    )
    const reviews = await list<Review>(
      'reviews',
      `SELECT reviews.*,
       (SELECT detail FROM audit WHERE target=reviews.id AND actor=reviews.reviewer
         AND action IN ('approve','reject') LIMIT 1) feedback FROM reviews WHERE TRUE` +
        (seeCosts ? '' : " AND kind NOT IN ('price','product','publishModel','changeChannel')") +
        (filter === 'pending' ? " AND state='pending'" : '') +
        (find ? ' AND (lower(id)=? OR lower(target)=?)' : '') +
        ' ORDER BY rowid DESC',
      find ? [find, find] : [],
    )
    const queryLog = find ? [find, find, find] : []
    const events = await list<StaffData['events'][number]>(
      'events',
      'SELECT * FROM audit' +
        (find ? ' WHERE lower(target)=? OR lower(actor)=? OR lower(id)=?' : '') +
        ' ORDER BY rowid DESC',
      queryLog,
    )
    const report = await this.report(view === 'overview', seeCosts)
    const health =
      view === 'models' || view === 'reviews'
        ? await db.all<ChannelHealth>(
            `WITH usage AS (SELECT *,at>=? today FROM requests)
     SELECT model,COUNT(*) FILTER (WHERE today) requests,
     COUNT(*) FILTER (WHERE today AND state IN ('settled','reversed')) successful,
     COUNT(*) FILTER (WHERE today AND state='released' AND reason<>'cancelled') failed,
     COUNT(*) FILTER (WHERE today AND state='uncertain') uncertain,SUM(CASE WHEN today THEN cost ELSE 0 END) cost,
     SUM(CASE WHEN state IN ('reserved','uncertain') THEN "costLimit" ELSE 0 END) "costLimit"
     FROM usage WHERE today OR state IN ('reserved','uncertain') GROUP BY model`,
            Math.floor(db.now() / DAY) * DAY,
          )
        : []
    return {
      canConnect: actor.role === 'owner' && !!this.connections?.available,
      health: seeCosts ? health : health.map((row) => ({ ...row, cost: 0, costLimit: 0 })),
      reconciliation: view === 'orders' && seeCosts ? await reconcile(db) : null,
      users: selected,
      orders,
      requests: await receipts(
        db,
        seeCosts ? requests : requests.map((r) => ({ ...r, cost: 0 })),
        seeCosts,
      ),
      entries,
      reviews,
      catalogReviews:
        seeCosts && ['models', 'reviews'].includes(view)
          ? await db.all(
              `SELECT id,kind,target,payload::jsonb->>'name' name FROM reviews
               WHERE state='pending' AND kind IN ('publishModel','changeChannel','price')
               ORDER BY rowid DESC`,
            )
          : [],
      events,
      more,
      report,
      actor: actor.user,
      role: actor.role,
      testPayments: this.ledger.checkout.test,
      paymentsPaused: !!(await db.config('paymentsPaused')),
      notice: await db.config('notice'),
      sessions:
        view === 'users' && user
          ? await db.all(
              'SELECT ' +
                sessionCols +
                ` FROM sessions WHERE "user"=? AND scope='member' AND expires>? ORDER BY created DESC LIMIT 50`,
              user,
              db.now(),
            )
          : [],
      periods:
        view === 'users' && user
          ? await db.all(
              'SELECT ' + periodCols + ' FROM periods WHERE "user"=? ORDER BY starts DESC LIMIT 50',
              user,
            )
          : [],
      batches:
        view === 'users' && user
          ? await db.all('SELECT * FROM batches WHERE "user"=? ORDER BY rowid DESC LIMIT 50', user)
          : [],
      channels:
        seeCosts && ['models', 'reviews', 'requests'].includes(view) ? await channels(db) : [],
      models:
        view === 'models' || view === 'reviews'
          ? await catalogRates(db, latestRates + ' ORDER BY model', seeCosts)
          : [],
      history:
        view === 'models'
          ? await catalogRates(db, 'SELECT * FROM rates ORDER BY rowid DESC LIMIT 50', seeCosts)
          : [],
      products:
        view === 'products' || view === 'reviews' || (view === 'models' && seeCosts)
          ? await db.all(latestProducts + ' ORDER BY sku')
          : [],
      accounts:
        view === 'settings' && actor.role === 'owner'
          ? await db.all('SELECT id,role,enabled,temporary FROM staff ORDER BY id')
          : [],
    }
  }
  private async payload(kind: Operation, target: string, values: Body) {
    const db = this.ledger.db
    switch (kind) {
      case 'extend': {
        const { cycleEnd, memberUntil } = await this.ledger.member(target)
        const days = int(values.days, 1, 90)
        check(
          cycleEnd > db.now() && cycleEnd === values.cycleEnd && memberUntil === values.memberUntil,
          'stale',
          409,
        )
        return {
          days,
          cycleEnd,
          memberUntil,
          newCycleEnd: cycleEnd + days * DAY,
          newMemberUntil: memberUntil + days * DAY,
        }
      }
      case 'grant':
        await this.ledger.member(target)
        return {
          points: int(values.points, 1, 100000) * ALLOWANCE_STEP,
          days: int(values.days, 1, 365),
        }
      case 'publishModel':
        return modelDraft(db, target, values)
      case 'changeChannel':
        return channelDraft(db, target, values, false)
      case 'price': {
        const rate = await db.get<Rate>(latestRates + ' AND model=?', target)
        check(!(await plan(db, rate)), 'managedModel', 409)
        check(rate.version === values.version, 'stale', 409)
        return {
          ...rate,
          multiplier: priceMultiplier(values.multiplier, rate),
          input: unitPrice(values.input, true, MAX_SALE_RATE),
          output: unitPrice(values.output, true, MAX_SALE_RATE),
          cached: unitPrice(values.cached, false, MAX_SALE_RATE),
          write: unitPrice(values.write, false, MAX_SALE_RATE),
          costIn: int(values.costIn, 1),
          costOut: int(values.costOut, 1),
          costCached: int(values.costCached),
          costWrite: int(values.costWrite),
          contextWindow:
            values.contextWindow == null
              ? rate.contextWindow
              : int(values.contextWindow, 1, 100000000),
          maxOutput: int(values.maxOutput, 1, 64000),
          budget: int(values.budget, 1, 1_000_000_000_000),
          enabled: int(values.enabled, 0, 1),
          premium: int(values.premium, 0, 1),
        }
      }
      case 'product': {
        const p = await db.get<ProductVersion>(latestProducts + ' AND sku=?', target)
        check(p.version === values.version, 'stale', 409)
        return {
          ...p,
          cents: int(values.cents, 1, 100_000_000),
          points: int(values.points, 1, 1000000) * ALLOWANCE_STEP,
          enabled: int(values.enabled, 0, 1),
        }
      }
      case 'refund': {
        const eligible = await db.one(
          `SELECT 1 FROM orders o JOIN batches b ON b.source=o.id WHERE o.id=? AND o.state='fulfilled'
         AND o.sku='pack' AND b.remaining=b.initial AND b.held=0`,
          target,
        )
        check(eligible, 'ineligible', 409)
        return db.get<{ cents: number; points: number; user: string }>(
          'SELECT cents,points,"user" FROM orders WHERE id=?',
          target,
        )
      }
      case 'reverse':
      case 'release': {
        const r = await db.get<MeteredGeneration>('SELECT * FROM requests WHERE id=?', target)
        check(
          kind === 'release' ? r.state === 'uncertain' : r.state === 'settled' && r.charged > 0,
          'ineligible',
          409,
        )
        return { user: r.user, points: kind === 'release' ? r.reserved : r.charged }
      }
    }
  }
  private async review(actor: Staff, id: string, approve: boolean, reason: string) {
    const db = this.ledger.db
    const review = await db.get<Review>('SELECT * FROM reviews WHERE id=?', id)
    check(review.state === 'pending', 'stale', 409)
    check(actor.user !== review.maker, 'selfReview', 403)
    permit(actor, 'approve:' + review.kind)
    if (approve) {
      const { kind, target } = review
      const data = object(JSON.parse(review.payload))
      switch (kind) {
        case 'extend':
          await this.ledger.extend(
            target,
            int(data.cycleEnd, 1, Number.MAX_SAFE_INTEGER),
            int(data.memberUntil, 1, Number.MAX_SAFE_INTEGER),
            int(data.days, 1, 90),
          )
          break
        case 'grant':
          await this.ledger.issue(
            target,
            id,
            'bonus',
            int(data.points, 1, 100_000 * ALLOWANCE_STEP),
            db.now() + int(data.days, 1, 365) * DAY,
          )
          break
        case 'refund':
          await this.ledger.refund(target, id)
          break
        case 'reverse':
          await this.ledger.reverse(target, id)
          break
        case 'release': {
          check(
            await db.one("SELECT 1 FROM requests WHERE id=? AND state='uncertain'", target),
            'stale',
            409,
          )
          await this.ledger.resolve(target, null, 'review')
          break
        }
        case 'publishModel':
          await this.ledger.rate(await modelDraft(db, target, data))
          break
        case 'changeChannel':
          await saveChannel(db, await channelDraft(db, target, data, false))
          break
        case 'price':
          await this.ledger.rate((await this.payload('price', target, data)) as Rate)
          break
        case 'product': {
          const p = await db.get<ProductVersion>(latestProducts + ' AND sku=?', target)
          check(data.version === p.version, 'stale', 409)
          await db.run(
            'INSERT INTO products VALUES(?,?,?,?,?)',
            target,
            p.version + 1,
            int(data.cents, 1, 100_000_000),
            int(data.points, 1, 1_000_000 * ALLOWANCE_STEP),
            int(data.enabled, 0, 1),
          )
          break
        }
      }
    }
    await db.run(
      'UPDATE reviews SET state=?,reviewer=? WHERE id=?',
      approve ? 'approved' : 'rejected',
      actor.user,
      id,
    )
    await db.audit(actor.user, approve ? 'approve' : 'reject', id, reason)
  }
  async command(actor: Staff, body: Body) {
    const db = this.ledger.db
    const action = key(body.action),
      target = key(body.target),
      reason = str(body.reason, 300)
    const values = object(body.values ?? {})
    if (body.connection !== undefined || action === 'rotateProvider') {
      check(actor.role === 'owner' && this.connections?.available, 'forbidden', 403)
      check(action === 'addChannel' || action === 'rotateProvider')
    }
    if (action === 'retry') {
      permit(actor, 'retry')
      await this.ledger.fulfill(target, actor.user)
      await db.audit(actor.user, action, target, reason)
      return
    }
    return db.transaction(async () => {
      if (action === 'approve' || action === 'reject') {
        await this.review(actor, target, action === 'approve', reason)
        return
      }
      permit(actor, action)
      if (operations.includes(action as Operation)) {
        const payload = await this.payload(action as Operation, target, values)
        check(
          !(await db.one(
            "SELECT 1 FROM reviews WHERE kind=? AND target=? AND state='pending'",
            action,
            target,
          )),
          'reviewPending',
          409,
        )
        const id = uid('V')
        await db.run(
          "INSERT INTO reviews VALUES(?,?,?,?,?,?,NULL,'pending',?)",
          id,
          action,
          target,
          JSON.stringify(payload),
          reason,
          actor.user,
          db.now(),
        )
        await db.audit(actor.user, action, target, JSON.stringify({ review: id, reason }))
        return id
      }
      switch (action) {
        case 'addChannel': {
          const channel = await channelDraft(db, target, values, true)
          await saveChannel(db, channel)
          if (body.connection !== undefined) await this.connections!.save(channel, body.connection)
          break
        }
        case 'rotateProvider': {
          const channel = (await channels(db)).find((c) => c.id === target)
          check(channel?.baseUrl && channel.version === values.version, 'stale', 409)
          await this.connections!.save(channel, body.connection, true)
          await db.run('UPDATE channels SET version=version+1 WHERE id=?', target)
          break
        }
        case 'stopChannel':
          check(
            (
              await db.run(
                'UPDATE channels SET enabled=0,version=version+1 WHERE id=? AND enabled=1',
                target,
              )
            ).changes,
            'stale',
            409,
          )
          break
        case 'lock':
          await this.ledger.member(target)
          await db.run('UPDATE members SET locked=? WHERE id=?', int(values.enabled, 0, 1), target)
          break
        case 'revoke':
          await this.access.revoke(target, key(values.user))
          break
        case 'notice':
          await db.set('notice', values.text === '' ? '' : str(values.text, 500))
          break
        case 'payments':
          await db.set('paymentsPaused', int(values.enabled, 0, 1) ? 'yes' : '')
          break
        case 'pause':
          await this.ledger.pause(target)
          break
        default:
          check(false)
      }
      await db.audit(
        actor.user,
        action,
        target,
        JSON.stringify({
          reason,
          enabled: typeof values.enabled === 'number' ? values.enabled : undefined,
        }),
      )
    })
  }
}
