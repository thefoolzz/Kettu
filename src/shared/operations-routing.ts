import type { ChannelStatus, ModelProtocol, ModelRoute, Procurement, Rate } from './operations'

export type Meter = { input: number; output: number; cached: number; writes: number }
// Rates have six decimal places. Round once per receipt, including for very short audio.
function amount(
  input: number,
  output: number,
  cached: number,
  write: number,
  m: Meter,
  multiplier = 1,
) {
  const subtotal = input * m.input + output * m.output + cached * m.cached + write * m.writes
  if (
    !Number.isFinite(subtotal * multiplier) ||
    !Object.values(m).every(Number.isSafeInteger) ||
    (multiplier === 1 && Number.isSafeInteger(subtotal))
  )
    return subtotal * multiplier
  const scaled = (value: number) => BigInt(Math.round(value * 1_000_000))
  const total =
    scaled(input) * BigInt(m.input) +
    scaled(output) * BigInt(m.output) +
    scaled(cached) * BigInt(m.cached) +
    scaled(write) * BigInt(m.writes)
  // Round only after multiplying the entire request, never per token or category.
  const divisor = 1_000_000_000_000n
  return Number((total * scaled(multiplier) + divisor - 1n) / divisor)
}
export const cost = (r: Procurement, m: Meter) =>
  amount(r.costIn, r.costOut, r.costCached, r.costWrite, m)
export const charge = (
  r: Pick<Rate, 'input' | 'output' | 'cached' | 'write' | 'multiplier'>,
  m: Meter,
) => amount(r.input, r.output, r.cached, r.write, m, r.multiplier)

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
