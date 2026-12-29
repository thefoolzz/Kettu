import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { privateCopies, saveCopies, stageCopies } from './sharing/backup'
import type { ObjectStore } from './sharing/storage'
import { upgradeWallet } from './wallet-migration'
import { Database, check, object } from './database'

export async function reconcile(db: Database) {
  const batchDrift = await db.number(`SELECT COUNT(*) FROM batches b LEFT JOIN (
   SELECT batch,SUM(delta) remaining,SUM(reserved) held FROM entries GROUP BY batch
 ) e ON e.batch=b.id WHERE b.remaining IS DISTINCT FROM e.remaining OR b.held IS DISTINCT FROM e.held`)
  const holdDrift = await db.number(`SELECT COUNT(*) FROM batches b LEFT JOIN (
   SELECT h.batch,SUM(h.amount) held FROM holds h JOIN requests r ON h.ref=r.id
   WHERE r.state IN ('reserved','uncertain') GROUP BY h.batch
 ) h ON b.id=h.batch WHERE b.held<>COALESCE(h.held,0)`)
  const requestDrift = await db.number(`SELECT COUNT(*) FROM requests r LEFT JOIN (
   SELECT ref,SUM(amount) reserved,SUM(charged) charged FROM holds GROUP BY ref
 ) h ON h.ref=r.id WHERE h.reserved IS DISTINCT FROM r.reserved OR h.charged IS DISTINCT FROM r.charged OR r.charged>r.reserved`)
  const orderDrift = await db.number(`SELECT COUNT(*) FROM orders o WHERE
   (o.state IN ('paid','fulfilled','refunded')) <> EXISTS(
     SELECT 1 FROM paymentEvents p WHERE p."orderId"=o.id AND p."transactionId"=o."transactionId")
   OR (o.state='fulfilled' AND o.sku='monthly' AND NOT EXISTS(
     SELECT 1 FROM periods p WHERE p.id=o.id AND p."user"=o."user" AND p.points=o.points))
   OR (o.state IN ('fulfilled','refunded') AND o.sku='pack' AND NOT EXISTS(
     SELECT 1 FROM batches b WHERE b.source=o.id AND b."user"=o."user" AND b.initial=o.points
       AND (o.state<>'refunded' OR b.remaining=0)))`)
  const periodDrift = await db.number(`SELECT COUNT(*) FROM periods p WHERE (p.issued=1) <> EXISTS(
   SELECT 1 FROM batches b WHERE b.source=p.id AND b."user"=p."user" AND b.initial=p.points AND b.expires=p.ends)`)
  const pendingDelivery = await db.number("SELECT COUNT(*) FROM orders WHERE state='paid'")
  return {
    batchDrift,
    holdDrift,
    requestDrift,
    orderDrift,
    periodDrift,
    pendingDelivery,
    differences: batchDrift + holdDrift + requestDrift + orderDrift + periodDrift,
  }
}

const tables = [
  'members',
  'staff',
  'products',
  'orders',
  'paymentevents',
  'periods',
  'batches',
  'entries',
  'rates',
  'requests',
  'holds',
  'channels',
  'modelplans',
  'dispatches',
  'reviews',
  'audit',
  'config',
]

export async function snapshot(db: Database, directory: string, store?: ObjectStore) {
  const saved = await db.transaction(async () => {
    const rows: Record<string, unknown[]> = {}
    for (const table of tables) {
      const filter =
        table === 'config' ? " WHERE name NOT LIKE 'parent:%' AND name NOT LIKE 'live:%'" : ''
      const order = await db.one(
        "SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND column_name='rowid'",
        table,
      )
      rows[table] = await db.all(
        'SELECT * FROM ' + table + filter + (order ? ' ORDER BY rowid' : ''),
      )
    }
    rows.privateCopies = await privateCopies(db)
    return { rows, report: await reconcile(db) }
  })
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const dest = await mkdtemp(join(directory, 'snapshot-'))
  const file = join(dest, 'operations.json')
  await saveCopies(
    saved.rows.privateCopies as Awaited<ReturnType<typeof privateCopies>>,
    dest,
    store,
  )
  await writeFile(file, JSON.stringify(saved.rows), { mode: 0o600, flag: 'wx' })
  return { file, report: saved.report }
}

export async function migrateWallet(db: Database) {
  return db.transaction(async () => {
    await db.initialize(false)
    check(!(await reconcile(db)).differences, 'invalid')
    await upgradeWallet(db)
    const report = await reconcile(db)
    check(!report.differences, 'invalid')
    return { report }
  })
}

export async function restore(db: Database, file: string, store?: ObjectStore) {
  const rows = object(JSON.parse(await readFile(file, 'utf8')))
  const copies = await stageCopies(rows.privateCopies, file, store)
  try {
    return await db.transaction(async () => {
      check(
        !(await db.one(
          'SELECT 1 FROM information_schema.tables WHERE table_schema=current_schema()',
        )),
        'notEmpty',
      )
      await db.initialize(false)
      for (const table of tables) {
        check(Array.isArray(rows[table]))
        const { columns } = await db.get<{ columns: string }>(
          "SELECT string_agg(quote_ident(column_name),',' ORDER BY ordinal_position) AS columns FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND is_identity='NO'",
          table,
        )
        await db.run(
          'INSERT INTO ' +
            table +
            '(' +
            columns +
            ') SELECT ' +
            columns +
            ' FROM jsonb_populate_recordset(NULL::' +
            table +
            ',?::text::jsonb)',
          JSON.stringify(
            table === 'rates'
              ? rows[table].map((rate) => ({ multiplier: 1, ...object(rate) }))
              : rows[table],
          ),
        )
      }
      await copies.insert(db)
      await db.run("DELETE FROM config WHERE name LIKE 'parent:%' OR name LIKE 'live:%'")
      await upgradeWallet(db)
      const report = await reconcile(db)
      check(!report.differences, 'invalid')
      return { report }
    })
  } catch (error) {
    await copies.cleanup()
    throw error
  }
}
