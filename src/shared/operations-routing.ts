import type { ChannelStatus, ModelProtocol, ModelRoute, Procurement, Rate } from './operations'

export type Meter = { input: number; output: number; cached: number; writes: number }
// Rates have six decimal places. Round once per receipt, including for very short audio.
function amount(input: number, output: number, cached: number, write: number, m: Meter) {
  const subtotal = input * m.input + output * m.output + cached * m.cached + write * m.writes
  if (
    !Number.isFinite(subtotal) ||
    !Object.values(m).every(Number.isSafeInteger) ||
    Number.isSafeInteger(subtotal)
  )
    return subtotal
  const scaled = (value: number) => BigInt(Math.round(value * 1_000_000))
  const total =
    scaled(input) * BigInt(m.input) +
    scaled(output) * BigInt(m.output) +
    scaled(cached) * BigInt(m.cached) +
    scaled(write) * BigInt(m.writes)
  return Number((total + 999999n) / 1000000n)
}
export const cost = (r: Procurement, m: Meter) =>
  amount(r.costIn, r.costOut, r.costCached, r.costWrite, m)
export const charge = (r: Rate, m: Meter) => amount(r.input, r.output, r.cached, r.write, m)

export function costLimit(r: Procurement, input: number, output: number) {
  return amount(Math.max(r.costIn, r.costCached, r.costWrite), r.costOut, 0, 0, {
    input,
    output,
    cached: 0,
    writes: 0,
  })
}

// Both the dry run and the transaction use the same priority and budget rules.
// A dry run cannot reserve capacity. The transaction always checks again.
export function chooseUpstream(
  protocol: ModelProtocol,
  routes: ModelRoute[],
  channels: ChannelStatus[],
  input: number,
  output: number,
  remaining: number,
  skipFirst = false,
) {
  const available = new Map(channels.map((c) => [c.id, c]))
  const skipped: string[] = []
  for (const [index, route] of routes.entries()) {
    const c = available.get(route.channel)
    const limit = costLimit(route, input, output)
    if (!c?.enabled || !c.protocols.includes(protocol) || (skipFirst && index === 0))
      skipped.push('routePaused')
    else if (c.active >= c.parallel) skipped.push('routeBusy')
    else if (c.used + limit > c.budget || limit > remaining) skipped.push('routeBudget')
    else return { route, channel: c, priority: index + 1, limit, skipped }
  }
  return { skipped }
}
