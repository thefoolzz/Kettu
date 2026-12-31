import { validUpstream } from './provider-connections'
import { isImageCapabilities } from '@shared/generated-image'
import { MAX_SALE_RATE } from '@shared/model-billing'
import { chooseUpstream, costLimit } from '@shared/operations-routing'
import {
  MAX_RATE_MULTIPLIER,
  isTextModel,
  mediaLimits,
  modelProtocols,
  type CatalogRate,
  type ChannelStatus,
  type Dispatch,
  type Generation,
  type MediaUsage,
  type ModelProtocol,
  type ModelRoute,
  type Procurement,
  type Rate,
  type Upstream,
  type UserSnapshot,
} from '@shared/operations'
import { check, Database, DAY, int, key, object, str } from './database'

export const latestRates =
  'SELECT * FROM rates r WHERE version=(SELECT MAX(version) FROM rates WHERE model=r.model)'
const budget = (v: unknown) => int(v, 1, 1_000_000_000_000)
const slug = (target: string) => check(/^[a-z][a-z0-9._-]{0,47}$/.test(target), 'invalidCode')
function label(value: unknown) {
  const name = str(value, 64)
  check(!/\p{Cc}/u.test(name), 'invalid')
  return name
}
type Values = Record<string, unknown>
type RawChannel = Omit<Upstream, 'protocols'> & { protocols: string }
type Plan = { name: string; routes: string }

function parseChannel<T extends RawChannel>(row: T) {
  return { ...row, protocols: JSON.parse(row.protocols) as ModelProtocol[] }
}
function protocol(value: unknown) {
  check(modelProtocols.includes(value as ModelProtocol), 'protocol')
  return value as ModelProtocol
}
export async function channels(db: Database): Promise<ChannelStatus[]> {
  const start = Math.floor(db.now() / DAY) * DAY
  return (
    await db.all<RawChannel & Pick<ChannelStatus, 'used' | 'active' | 'calls'>>(
      `
 SELECT c.*,p.value::jsonb->>'baseUrl' "baseUrl",COALESCE(s.used,0) used,COALESCE(s.active,0) active,COALESCE(s.calls,0) calls
 FROM channels c LEFT JOIN config p ON p.name='provider:'||c.id LEFT JOIN (
 SELECT d.channel,
 SUM(CASE WHEN r.state IN ('reserved','uncertain') THEN r."costLimit" ELSE r.cost END) used,
 COUNT(*) FILTER (WHERE r.state='reserved') active, COUNT(*) FILTER (WHERE r.at>=?) calls
 FROM dispatches d JOIN requests r ON r.id=d.ref
 WHERE r.at>=? OR r.state IN ('reserved','uncertain') GROUP BY d.channel
 ) s ON c.id=s.channel ORDER BY c.rowid`,
      start,
      start,
    )
  ).map(parseChannel)
}
export async function channelDraft(
  db: Database,
  id: string,
  body: Values,
  create: boolean,
): Promise<Upstream> {
  slug(id)
  const previous = await db.one<RawChannel>('SELECT * FROM channels WHERE id=?', id)
  if (create) check(!previous, 'channelExists', 409)
  else check(previous && previous.version === body.version, 'stale', 409)
  const list = previous ? parseChannel(previous).protocols : body.protocols
  check(Array.isArray(list) && list.length > 0 && list.length <= modelProtocols.length, 'protocol')
  const protocols = [...new Set(list.map(protocol))]
  return {
    id,
    name: label(body.name),
    provider: previous?.provider ?? label(body.provider),
    protocols,
    budget: budget(body.budget),
    parallel: int(body.parallel, 1, 1000),
    version: previous?.version ?? 0,
    enabled: create ? 1 : int(body.enabled, 0, 1),
  }
}
export async function saveChannel(db: Database, c: Upstream) {
  await db.run(
    `INSERT INTO channels VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,budget=excluded.budget,
 parallel=excluded.parallel,enabled=excluded.enabled,version=excluded.version`,
    c.id,
    c.provider,
    c.name,
    JSON.stringify(c.protocols),
    c.budget,
    c.parallel,
    c.version + 1,
    c.enabled,
  )
}

export async function plan(db: Database, rate: Pick<Rate, 'model' | 'version'>) {
  const row = await db.one<Plan>(
    'SELECT name,routes FROM modelPlans WHERE model=? AND version=?',
    rate.model,
    rate.version,
  )
  return row ? { name: row.name, routes: JSON.parse(row.routes) as ModelRoute[] } : undefined
}
const demoModels: Record<string, { name: string; contextWindow: number }> = {
  standard: { name: 'Claude Sonnet 4.5', contextWindow: 200000 },
  writer: { name: 'GPT-4.1 mini', contextWindow: 1047576 },
  coder: { name: 'GPT-5-Codex', contextWindow: 400000 },
}
export function isChatDemo(rate: Pick<Rate, 'model' | 'simulated'>) {
  return rate.simulated === 1 && Object.hasOwn(demoModels, rate.model)
}

export async function catalogRates(
  db: Database,
  sql: string,
  privateFields: boolean,
): Promise<CatalogRate[]> {
  const rows = await db.all<Rate & Partial<Plan>>(`SELECT r.*,p.name,p.routes FROM (${sql}) r
  LEFT JOIN modelPlans p ON p.model=r.model AND p.version=r.version`)
  return rows.map(({ name, routes, ...rate }) => {
    const result: CatalogRate = { ...rate }
    if (name) result.name = name
    else if (isChatDemo(rate)) {
      const demo = demoModels[rate.model]!
      result.name = demo.name
      result.contextWindow ??= demo.contextWindow
    }
    if (privateFields && routes) result.routes = JSON.parse(routes) as ModelRoute[]
    if (!privateFields)
      Object.assign(result, { costIn: 0, costOut: 0, costCached: 0, costWrite: 0, budget: 0 })
    return result
  })
}
export async function memberModels(db: Database): Promise<UserSnapshot['models']> {
  return (await memberCatalog(db)).models
}
export async function memberCatalog(db: Database) {
  const active = new Map(
    (
      await db.all<{ id: string; connected: boolean }>(
        "SELECT c.id,p.name IS NOT NULL AS connected FROM channels c LEFT JOIN config p ON p.name='provider:'||c.id WHERE c.enabled=1",
      )
    ).map((c) => [c.id, c.connected]),
  )
  const rates = await catalogRates(
    db,
    latestRates + ' AND enabled=1 ORDER BY simulated,model',
    true,
  )
  const connected = new Map<string, ModelRoute>()
  for (const rate of rates) {
    if (rate.simulated || !rate.routes?.length) continue
    const route = rate.routes.find((r) => r.connected && active.get(r.channel))
    if (route) connected.set(rate.model, route)
  }
  const models = rates.map((r) => ({
    name: r.name,
    contextWindow: r.contextWindow,
    model: r.model,
    protocol: r.protocol,
    version: r.version,
    multiplier: r.multiplier,
    input: r.input,
    output: r.output,
    cached: r.cached,
    write: r.write,
    maxOutput: r.maxOutput,
    premium: r.premium,
    enabled: r.enabled,
    simulated: r.simulated,
    ready: !r.routes || r.routes.some((x) => active.has(x.channel)),
  }))
  return { models, connected }
}
export function unitPrice(value: unknown, required = false, max = 1_000_000) {
  check(
    typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= (required ? 0.000001 : 0) &&
      value <= max &&
      Number(value.toFixed(6)) === value,
  )
  return value
}
export function priceMultiplier(value: unknown, previous?: Rate) {
  return value === undefined
    ? (previous?.multiplier ?? 1)
    : unitPrice(value, true, MAX_RATE_MULTIPLIER)
}
export async function modelDraft(db: Database, model: string, body: Values): Promise<CatalogRate> {
  slug(model)
  const previous = await db.one<Rate>(latestRates + ' AND model=?', model)
  if (body.version === 0) check(!previous, 'modelExists', 409)
  else check(previous && previous.version === body.version, 'stale', 409)
  const kind = protocol(body.protocol)
  check(!previous || previous.protocol === kind, 'incompatible', 409)
  const live = previous?.simulated === 0 ? await plan(db, previous) : undefined
  check(previous?.simulated !== 0 || live, 'incompatible', 409)
  const text = isTextModel(kind)
  const enabled = int(body.enabled, 0, 1)
  check(
    Array.isArray(body.routes) && body.routes.length > 0 && body.routes.length <= 16,
    'routeRequired',
  )
  const selected = new Set<string>()
  let ready = false
  const routes: ModelRoute[] = []
  for (const item of body.routes) {
    const r = object(item),
      channel = key(r.channel)
    check(!selected.has(channel), 'duplicateChannel')
    selected.add(channel)
    const c = parseChannel(
      await db.get<RawChannel & { connected: boolean }>(
        "SELECT c.*,p.name IS NOT NULL AS connected FROM channels c LEFT JOIN config p ON p.name='provider:'||c.id WHERE c.id=?",
        channel,
      ),
    )
    check(c.protocols.includes(kind), 'incompatible')
    if (c.enabled) ready = true
    const upstream = str(r.upstream, 128)
    check(validUpstream(upstream), 'invalidUpstream')
    const caps = r.imageCapabilities
    if (caps !== undefined) {
      check(kind === 'image' && c.connected && isImageCapabilities(caps))
      check(
        Object.keys(caps).every((k) =>
          ['sizes', 'formats', 'qualities', 'backgrounds', 'compression', 'edits'].includes(k),
        ),
      )
    }
    routes.push({
      ...(caps && { imageCapabilities: caps }),
      ...(c.connected ? { connected: true } : {}),
      channel,
      upstream,
      costIn: text ? unitPrice(r.costIn, true) : 0,
      costOut: unitPrice(r.costOut, true, text ? 1_000_000 : 1_000_000_000),
      costCached: text ? unitPrice(r.costCached) : 0,
      costWrite: text ? unitPrice(r.costWrite) : 0,
    })
  }
  const connected = routes[0]!.connected === true
  check(
    routes.every((r) => !!r.connected === connected),
    'mixedChannels',
  )
  if (connected) {
    check(body.simulated === 0 && kind !== 'video', 'mixedChannels')
    check(!previous || live?.routes[0]?.connected, 'incompatible', 409)
    // The editor advertises one capability set before a provider is selected.
    if (kind === 'image') {
      const caps = JSON.stringify(routes[0]!.imageCapabilities)
      check(
        routes.every((r) => JSON.stringify(r.imageCapabilities) === caps),
        'incompatible',
      )
    }
  } else check(!live && body.simulated !== 0, 'mixedChannels')
  check(!enabled || ready, 'noRoute', 409)
  const first = routes[0]!
  return {
    model,
    name: label(body.name),
    protocol: kind,
    version: previous?.version ?? 0,
    enabled,
    premium: int(body.premium, 0, 1),
    simulated: connected ? 0 : 1,
    budget: budget(body.budget),
    contextWindow:
      text && body.contextWindow != null ? int(body.contextWindow, 1, 100000000) : null,
    maxOutput:
      connected && kind === 'transcription'
        ? int(body.maxOutput, 120, 120)
        : int(
            body.maxOutput,
            1,
            isTextModel(kind)
              ? 64000
              : connected && kind === 'speech'
                ? 10000
                : connected && kind === 'image'
                  ? 1
                  : mediaLimits[kind],
          ),
    multiplier: priceMultiplier(body.multiplier, previous),
    input: text ? unitPrice(body.input, true, MAX_SALE_RATE) : 0,
    output: unitPrice(body.output, true, MAX_SALE_RATE),
    cached: text ? unitPrice(body.cached, false, MAX_SALE_RATE) : 0,
    write: text ? unitPrice(body.write, false, MAX_SALE_RATE) : 0,
    costIn: first.costIn,
    costOut: first.costOut,
    costCached: first.costCached,
    costWrite: first.costWrite,
    routes,
  }
}

type Selection = { limit: number; dispatch?: Dispatch & Procurement }
export async function selectChannel(
  db: Database,
  rate: Rate,
  input: number,
  output: number,
  remaining: number,
): Promise<Selection> {
  const config = await plan(db, rate)
  if (!config) {
    check(isTextModel(rate.protocol), 'noRoute', 409)
    const limit = costLimit(rate, input, output)
    check(limit <= remaining, 'budget', 429)
    return { limit }
  }
  const pick = chooseUpstream(
    rate.protocol,
    config.routes,
    await channels(db),
    input,
    output,
    remaining,
  )
  if (pick.route)
    return {
      limit: pick.limit,
      dispatch: { ...pick.route, priority: pick.priority, skipped: pick.skipped.join(',') },
    }
  if (pick.skipped.includes('routeBudget')) check(false, 'budget', 429)
  if (pick.skipped.includes('routeBusy')) check(false, 'routeBusy', 429)
  check(false, 'noRoute', 409)
}

export async function saveDispatch(
  db: Database,
  id: string,
  selection: Selection,
  protocol: ModelProtocol,
  quantity: number,
) {
  const r = selection.dispatch
  if (!r) return
  const due = protocol === 'video' ? db.now() + 8000 : null
  await db.run(
    'INSERT INTO dispatches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    r.channel,
    r.upstream,
    r.priority,
    r.skipped,
    protocol,
    isTextModel(protocol) ? 0 : quantity,
    due,
    r.costIn,
    r.costOut,
    r.costCached,
    r.costWrite,
  )
}

// Only the metering unit and quantity belong on the member receipt.
export async function receipts<T extends Generation>(
  db: Database,
  rows: T[],
  includeRoute = false,
): Promise<T[]> {
  if (!rows.length) return rows
  const dispatches = await db.all<Dispatch & MediaUsage & { ref: string }>(
    'SELECT ref,channel,upstream,priority,skipped,protocol,quantity,due FROM dispatches WHERE ref IN (' +
      rows.map(() => '?').join(',') +
      ')',
    ...rows.map((r) => r.id),
  )
  const byId = new Map(dispatches.map((d) => [d.ref, d]))
  return rows.map((r) => {
    const route = byId.get(r.id)
    if (!route) return r
    const { channel, upstream, priority, skipped, protocol, quantity, due } = route
    return {
      ...r,
      ...(includeRoute ? { dispatch: { channel, upstream, priority, skipped } } : {}),
      ...(!isTextModel(protocol) ? { media: { protocol, quantity, due } } : {}),
    }
  })
}
