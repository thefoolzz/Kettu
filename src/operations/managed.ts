import { MAX_SALE_RATE } from '@shared/model-billing'
import { readFile } from 'node:fs/promises'
import {
  DEFAULT_IMAGE_CAPABILITIES,
  IMAGE_MODEL,
  isImageCapabilities,
} from '@shared/generated-image'
import type { CatalogRate } from '@shared/operations'
import { latestRates, plan, saveChannel } from './catalog'
import { check, int, object, str } from './database'
import { openAIImages, type ImageAdapter } from './image'
import type { Ledger } from './ledger'

// Only the service can set a live destination. The catalog contains no credentials.
interface ManagedRoute {
  channel: string
  provider: string
  endpoint: string
  streamOnly?: boolean
  image?: ImageAdapter
  upstream?: string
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
        input: 57.6,
        output: 288,
        cached: 2.88,
        write: 72,
        costIn: 0.32,
        costOut: 1.6,
        costCached: 0.016,
        costWrite: 0.4,
      },
    })
  }
  if (env.KETTU_OPS_CENTOS_KEY_FILE) {
    // Pilot estimate per image, editable in the same rate review as other managed routes.
    const costOut = 1_300_000
    routes.set(IMAGE_MODEL, {
      channel: 'centos',
      provider: 'CentOS ImageGen',
      endpoint: 'https://api.centos.hk/v1/images/generations',
      image: openAIImages(IMAGE_MODEL, { ...DEFAULT_IMAGE_CAPABILITIES, edits: true }),
      secret: await read(env.KETTU_OPS_CENTOS_KEY_FILE),
      rate: {
        ...defaults,
        model: IMAGE_MODEL,
        name: 'GPT Image 2.6 Flare',
        protocol: 'image',
        maxOutput: 1,
        input: 0,
        cached: 0,
        write: 0,
        output: 40_000,
        costIn: 0,
        costCached: 0,
        costWrite: 0,
        costOut,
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
          output: Number(standard.toFixed(6)),
          costIn: 0,
          costCached: 0,
          costWrite: 0,
          costOut: Number((standard / 2).toFixed(6)),
        },
      })
    }
  }
  if (env.KETTU_OPS_IMAGE_MODELS_FILE) {
    const definitions: unknown = JSON.parse(await readFile(env.KETTU_OPS_IMAGE_MODELS_FILE, 'utf8'))
    check(Array.isArray(definitions) && definitions.length <= 64, 'configuration')
    for (const value of definitions) {
      const config = object(value)
      const model = str(config.model, 48)
      const channel = str(config.channel, 48)
      const upstream = str(config.upstream ?? model, 128)
      const url = new URL(str(config.endpoint, 2048))
      const caps = config.capabilities ?? DEFAULT_IMAGE_CAPABILITIES
      check(
        config.adapter === 'openai-images' &&
          !routes.has(model) &&
          [model, channel].every((id) => /^[a-z][a-z0-9._-]*$/.test(id)) &&
          /^[a-zA-Z0-9][a-zA-Z0-9_./:-]*$/.test(upstream) &&
          !upstream.includes('://') &&
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          !url.search &&
          !url.hash &&
          isImageCapabilities(caps) &&
          (!caps.edits || url.pathname.endsWith('/images/generations')),
        'configuration',
      )
      routes.set(model, {
        channel,
        provider: str(config.provider, 64),
        endpoint: url.href,
        upstream,
        secret: await read(str(config.keyFile, 4096)),
        image: openAIImages(upstream, caps),
        rate: {
          ...defaults,
          model,
          name: str(config.name, 64),
          protocol: 'image',
          maxOutput: 1,
          input: 0,
          cached: 0,
          write: 0,
          output: int(config.priceMicroCny, 1, MAX_SALE_RATE),
          costIn: 0,
          costCached: 0,
          costWrite: 0,
          costOut: int(config.microCny, 1, 1_000_000_000),
        },
      })
    }
  }
  return routes
}

// Preserve later pauses and reviewed price changes across restarts.
export async function installRoutes(ledger: Ledger, routes: ManagedRoutes) {
  const db = ledger.db
  for (const { channel, provider, rate, upstream = rate.model } of routes.values()) {
    const model = rate.model
    const prior = await db.one<CatalogRate>(latestRates + ' AND model=?', model)
    if (prior) {
      const config = await plan(db, prior)
      check(
        !prior.simulated &&
          prior.protocol === rate.protocol &&
          config?.routes.length === 1 &&
          config.routes[0]?.channel === channel &&
          config.routes[0].upstream === upstream,
        'configuration',
      )
      continue
    }
    const protocols = [
      ...new Set(
        [...routes.values()].filter((r) => r.channel === channel).map((r) => r.rate.protocol),
      ),
    ]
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
      routes: [{ channel, upstream, costIn, costOut, costCached, costWrite }],
    })
    await db.audit(
      'gateway',
      'routeChanged',
      model,
      JSON.stringify({ channel, version: 1, simulated: 0 }),
    )
  }
}
