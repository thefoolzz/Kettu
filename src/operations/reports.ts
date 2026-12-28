import { permit, type Staff } from './access'
import { Database, DAY, int, str } from './database'

type Totals = {
  day: number
  receipts: number
  refunds: number
  requests: number
  settled: number
  uncertain: number
  charged: number
  simulated: number
  live: number
}

// The CSV contains only generated dates and numbers. Reasons belong in the audit trail.
export async function dailyReport(db: Database, staff: Staff, body: Record<string, unknown>) {
  permit(staff, 'dailyReport')
  const days = int(body.days, 1, 31)
  const reason = str(body.reason, 300)
  const today = Math.floor(db.now() / DAY)
  const first = today - days + 1
  const start = first * DAY
  const rows = await db.all<Totals>(
    `
    WITH daily(day,receipts,refunds,requests,settled,uncertain,charged,simulated,live) AS (
      SELECT CAST(paid / ? AS INTEGER), SUM(cents),0,0,0,0,0,0,0 FROM orders WHERE paid>=? GROUP BY 1
      UNION ALL SELECT CAST(refunded / ? AS INTEGER), 0,SUM(cents),0,0,0,0,0,0 FROM orders WHERE refunded>=? GROUP BY 1
      UNION ALL SELECT CAST(r.at / ? AS INTEGER), 0,0,COUNT(*),COUNT(*) FILTER (WHERE state IN ('settled','reversed')),COUNT(*) FILTER (WHERE state='uncertain'),
        SUM(CASE WHEN state='settled' THEN charged ELSE 0 END),
        SUM(CASE WHEN v.simulated=1 THEN cost ELSE 0 END),
        SUM(CASE WHEN v.simulated=0 THEN cost ELSE 0 END)
        FROM requests r JOIN rates v ON v.model=r.model AND v.version=r.version
        WHERE r.at>=? GROUP BY 1
    ) SELECT day,SUM(receipts) receipts,SUM(refunds) refunds,SUM(requests) requests,
      SUM(settled) settled,SUM(uncertain) uncertain,SUM(charged) charged,
      SUM(simulated) simulated,SUM(live) live FROM daily GROUP BY day`,
    DAY,
    start,
    DAY,
    start,
    DAY,
    start,
  )
  const date = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
  const lines = [
    'date_utc,test_receipts_cny,test_refunds_cny,requests,settled,uncertain,net_charged_cny,simulated_cost_cny,live_cost_cny',
  ]
  for (let d = first; d <= today; d++) {
    const r = rows.find((row) => row.day === d)
    lines.push(
      [
        date(d),
        ((r?.receipts ?? 0) / 100).toFixed(2),
        ((r?.refunds ?? 0) / 100).toFixed(2),
        r?.requests ?? 0,
        r?.settled ?? 0,
        r?.uncertain ?? 0,
        ((r?.charged ?? 0) / 1_000_000).toFixed(6),
        ((r?.simulated ?? 0) / 1_000_000).toFixed(6),
        ((r?.live ?? 0) / 1_000_000).toFixed(6),
      ].join(','),
    )
  }
  const from = date(first),
    to = date(today)
  await db.audit(
    staff.user,
    'dailyReport',
    'orders',
    JSON.stringify({ role: staff.role, from, to, reason }),
  )
  return { csv: lines.join('\r\n') + '\r\n', from, to }
}
