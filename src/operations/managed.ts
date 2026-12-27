import { readFile } from 'node:fs/promises'
import type { CatalogRate } from '@shared/operations'
import { latestRates, plan, saveChannel } from './catalog'
import { check } from './database'
import type { Ledger } from './ledger'

// Only the service can set a live destination. The catalog contains no credentials.
interface ManagedRoute {
  channel: string
  provider: string
  endpoint: string
  streamOnly?: boolean
  secret: string
  rate: CatalogRate
}
export type ManagedRoutes = Map<string, ManagedRoute>

export async function managedRoutes(env: NodeJS.ProcessEnv): Promise<ManagedRoutes> {
  const routes: ManagedRoutes = new Map()
  const defaults = { version: 0, enabled: 1, premium: 0, simulated: 0, budget: 50000000 }
  async function read(file: string) {
    const key = (await readFile(file, 'utf8')).trim()
    check(key && !/\s/.test(key), 'configuration')
    return key
  }
  // One point costs CNY 0.013 on the standard monthly plan. Rates are milli-points per unit.
  const price = (microCny: number) => Number((microCny / 13).toFixed(6))
  if (env.KETTU_OPS_PANSHI_KEY_FILE) {
    const model = 'gpt-6.3-astra'
    routes.set(model, {
      channel: 'panshi',
      provider: 'Panshi API',
      endpoint: 'https://panshiapi.com/v1/responses',
      streamOnly: true,
      secret: await read(env.KETTU_OPS_PANSHI_KEY_FILE),
      rate: {
        ...defaults,
        model,
        name: 'GPT-6.3 Astra',
        protocol: 'responses',
        contextWindow: 300000,
        maxOutput: 16384,
        input: price(57.6),
        output: price(288),
        cached: price(2.88),
        write: price(72),
        costIn: 0.32,
        costOut: 1.6,
        costCached: 0.016,
        costWrite: 0.4,
      },
    })
  }
  if (env.KETTU_OPS_DEEPSEEK_KEY_FILE) {
    const secret = await read(env.KETTU_OPS_DEEPSEEK_KEY_FILE)
    for (const kind of ['tts', 'asr'] as const) {
      const speech = kind === 'tts'
      const model = 'deepseek-' + kind
      const standard = speech ? 300 : 780000 / 3600
      routes.set(model, {
        channel: 'deepseek',
        provider: 'DeepSeek',
        endpoint: 'https://api.deepseek.com/v1/tools/' + kind,
        secret,
        rate: {
          ...defaults,
          model,
          name: 'DeepSeek ' + kind.toUpperCase(),
          protocol: speech ? 'speech' : 'transcription',
          maxOutput: speech ? 10000 : 120,
          input: 0,
          cached: 0,
          write: 0,
          output: price(standard),
          costIn: 0,
          costCached: 0,
          costWrite: 0,
          costOut: Number((standard / 2).toFixed(6)),
        },
      })
    }
  }
  return routes
}

// Preserve later pauses and reviewed price changes across restarts.
export async function installRoutes(ledger: Ledger, routes: ManagedRoutes) {
  const db = ledger.db
  for (const { channel, provider, rate } of routes.values()) {
    const model = rate.model
    const prior = await db.one<CatalogRate>(latestRates + ' AND model=?', model)
    if (prior) {
      const config = await plan(db, prior)
      check(
        !prior.simulated &&
          prior.protocol === rate.protocol &&
          config?.routes.length === 1 &&
          config.routes[0]?.channel === channel &&
          config.routes[0].upstream === model,
        'configuration',
      )
      continue
    }
    const protocols = [...routes.values()]
      .filter((r) => r.channel === channel)
      .map((r) => r.rate.protocol)
    const existing = await db.one<{ provider: string }>(
      'SELECT provider FROM channels WHERE id=?',
      channel,
    )
    if (!existing)
      await saveChannel(db, {
        id: channel,
        provider,
        name: provider,
        protocols,
        budget: rate.budget,
        parallel: 5,
        enabled: 1,
        version: 0,
      })
    else check(existing.provider === provider, 'configuration')
    const { costIn, costOut, costCached, costWrite } = rate
    await ledger.rate({
      ...rate,
      routes: [{ channel, upstream: model, costIn, costOut, costCached, costWrite }],
    })
    await db.audit(
      'gateway',
      'routeChanged',
      model,
      JSON.stringify({ channel, version: 1, simulated: 0 }),
    )
  }
}
