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
