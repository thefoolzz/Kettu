import { localCheckout } from './checkout'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { testDatabase, postgresTests } from './test-database'
import { Ledger } from './ledger'
import { snapshot, restore, reconcile } from './reconcile'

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
