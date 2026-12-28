import { check, type Database } from './database'

// A legacy wallet held 3,000,000 units for CNY 39. Procurement already used microyuan.
const legacyUnit = 13
const fields = ['input', 'output', 'cached', 'write'] as const

function originalPrice(value: number) {
  const price = value * legacyUnit
  const rounded = Number(price.toFixed(4))
  return Number((rounded / legacyUnit).toFixed(6)) === value ? rounded : Number(price.toFixed(6))
}

// Run under the same transaction as the reconciliation check and the unit marker.
export async function upgradeWallet(db: Database) {
  const unit = await db.config('walletUnit')
  if (unit === 'microCny') return
  check(!unit, 'unknownWalletUnit')
  for (const [table, columns] of [
    ['products', ['points']],
    ['orders', ['points']],
    ['periods', ['points']],
    ['batches', ['initial', 'remaining', 'held']],
    ['entries', ['delta', 'reserved', 'balance']],
    ['requests', ['reserved', 'charged']],
    ['holds', ['amount', 'charged']],
  ] as const) {
    const assignments = columns.map((column) => column + '=' + column + '*' + legacyUnit)
    await db.run('UPDATE ' + table + ' SET ' + assignments.join(','))
  }
  type Prices = Record<(typeof fields)[number], number>
  for (const rate of await db.all<Prices & { model: string; version: number }>(
    'SELECT model,version,input,output,cached,write FROM rates',
  )) {
    await db.run(
      'UPDATE rates SET input=?,output=?,cached=?,write=? WHERE model=? AND version=?',
      ...fields.map((key) => originalPrice(rate[key])),
      rate.model,
      rate.version,
    )
  }
  for (const row of await db.all<{ id: string; kind: string; payload: string }>(
    "SELECT id,kind,payload FROM reviews WHERE kind IN ('price','publishModel','grant','product','release','reverse','refund')",
  )) {
    const data = JSON.parse(row.payload)
    if (row.kind === 'price' || row.kind === 'publishModel') {
      for (const key of fields) data[key] = originalPrice(data[key])
    } else {
      check(Number.isSafeInteger(data.points), 'invalidAllowance')
      data.points *= legacyUnit
    }
    await db.run('UPDATE reviews SET payload=? WHERE id=?', JSON.stringify(data), row.id)
  }
  await db.set('walletUnit', 'microCny')
  await db.audit('system', 'upgradeWallet', 'microCny', JSON.stringify({ legacyUnit }))
}
