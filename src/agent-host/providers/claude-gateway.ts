import { createHash } from 'node:crypto'
import type { ModelProvider } from '@shared/providers'
import { t } from '../i18n'
import type { Fetch } from '../proxy-fetch'
import { deriveProtocolEndpointsFromBaseUrl, fetchProviderModels } from './probe'
import { validateEndpoints } from './validate'

/** An explicitly configured gateway owns the entire model list for this desktop process. */
export class ClaudeGateway {
  private pending: Promise<void> | null = null
  private current: ModelProvider | null = null
  private readonly key = process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY || null

  constructor(
    private readonly address: string,
    private readonly fetch: Fetch,
    private readonly changed: () => void,
  ) {}

  list(): ModelProvider[] {
    return this.current ? [this.current] : []
  }

  get(id: string): ModelProvider | null {
    return this.current?.id === id ? this.current : null
  }

  secret(id: string): string | null {
    return this.get(id) ? this.key : null
  }

  refresh(): Promise<void> {
    this.pending ??= this.read().finally(() => {
      this.pending = null
    })
    return this.pending
  }

  private async read(): Promise<void> {
    try {
      const { anthropic } = deriveProtocolEndpointsFromBaseUrl(this.address)
      const endpoints = validateEndpoints({ anthropic }, true)
      const url = new URL(anthropic)
      if (url.search || url.hash) throw new Error('Invalid gateway address')
      const authKind = process.env.ANTHROPIC_AUTH_TOKEN ? 'bearer' : this.key ? 'x-api-key' : 'none'
      const result = await fetchProviderModels({
        endpoints,
        authKind,
        apiKey: this.key,
        enabledOnly: true,
        fetch: (input, init) => this.fetch(input, { ...init, redirect: 'error' }),
      })
      if (result.outcome !== 'ok') throw new Error('Could not read gateway models')
      const models = result.models.map((model) => ({
        ...model,
        price: model.price ?? null,
        source: 'synced' as const,
        enabled: true,
      }))
      if (this.current && JSON.stringify(this.current.models) === JSON.stringify(models)) return
      const now = Date.now()
      this.current = {
        id: 'gateway-' + createHash('sha256').update(url.href).digest('hex').slice(0, 24),
        name: url.host,
        kind: 'custom',
        icon: 'custom',
        presetId: null,
        followPresetUpdates: false,
        isLocal: result.isLocal,
        endpoints,
        authKind,
        headers: {},
        key: { set: Boolean(this.key), last4: null },
        currency: null,
        balanceSpec: null,
        balance: null,
        budget: null,
        status: { state: 'unknown', checkedAt: now, latencyMs: result.latencyMs, error: null },
        models,
        createdAt: this.current?.createdAt ?? now,
        updatedAt: now,
      }
    } catch {
      const hadModels = this.current !== null
      this.current = null
      if (hadModels) this.changed()
      throw new Error(t('agent.modelCatalogFailed'))
    }
    this.changed()
  }
}
