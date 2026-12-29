import type { AgentProvidersConfig } from '@shared/agent-providers'
import type { PlatformCatalog } from '@shared/host-control'
import { isPlatformProvider, type ModelProvider, type ProviderModel } from '@shared/providers'
import type { AgentId } from '@shared/thread'
import { t } from '../i18n'
import type { ProviderLibraryPort } from './port'
import { turnReceipts } from './turn-receipts'

const protocols = new Map<AgentId, string>([
  ['claude-code', 'anthropic'],
  ['codex', 'responses'],
])

function providers(catalog: PlatformCatalog, keys: Map<string, string>): ModelProvider[] {
  const groups = new Map<string, ProviderModel[]>()
  const entries: ModelProvider[] = []
  const now = Date.now()
  for (const model of catalog.models) {
    const { protocol, simulated } = model
    const wire = protocol === 'messages' ? 'anthropic' : protocol
    const id = ['platform', catalog.scope, simulated ? 'test' : 'live', protocol].join('-')
    let models = groups.get(id)
    if (!models) {
      models = []
      groups.set(id, models)
      keys.set(id, simulated ? catalog.keys.test : catalog.keys.live)
      entries.push({
        id,
        name: t('agent.platformModels'),
        kind: 'custom',
        icon: 'custom',
        presetId: null,
        followPresetUpdates: false,
        isLocal: true,
        endpoints: { [wire]: catalog.origin + (wire === 'anthropic' ? '' : '/v1') },
        authKind: 'bearer',
        headers: {},
        key: { set: true, last4: null },
        currency: null,
        balanceSpec: null,
        balance: null,
        budget: null,
        status: { state: 'unknown', checkedAt: now, latencyMs: null, error: null },
        models,
        createdAt: now,
        updatedAt: now,
      })
    }
    models.push({
      id: model.id,
      name: model.name,
      enabled: true,
      protocols: [wire],
      source: 'synced',
      contextWindow: model.contextWindow ?? null,
      maxOutputTokens: model.maxOutput,
      price: null,
    })
  }
  return entries
}

// The account contributes session choices only. Terminal sync, library edits and exports
// continue to use the underlying port, which has no access to the local capability.
export class PlatformProviders {
  private catalog: PlatformCatalog | null = null
  private readonly keys = new Map<string, string>()
  list: ModelProvider[] = []

  update(catalog: PlatformCatalog | null): AgentId[] {
    if (JSON.stringify(catalog) === JSON.stringify(this.catalog)) return []
    this.catalog = catalog
    this.keys.clear()
    this.list = catalog ? providers(catalog, this.keys) : []
    return [...protocols.keys()]
  }

  receipts(sessionId: string, from: number, through: number) {
    return turnReceipts(this.catalog, sessionId, from, through)
  }

  image() {
    if (!this.catalog?.image) return null
    return { origin: this.catalog.origin, ...this.catalog.image }
  }

  // A price or credential refresh does not change the tool a session loaded at startup.
  imageToolRevision(): string {
    const models = this.catalog?.image?.models ?? []
    return JSON.stringify(
      models.map(({ id, version, capabilities }) => [id, version, capabilities]),
    )
  }

  speech() {
    if (!this.catalog?.speech) return null
    return { origin: this.catalog.origin, ...this.catalog.speech }
  }

  private forAgent(agentId: AgentId) {
    if (agentId === 'claude-code') return this.list
    const protocol = protocols.get(agentId)
    return this.list.filter((p) => protocol && protocol in p.endpoints)
  }

  config(agentId: AgentId, saved: AgentProvidersConfig): AgentProvidersConfig {
    const choices = this.forAgent(agentId)
    const { defaultSelection, ...rest } = saved
    const managed =
      defaultSelection?.kind === 'provider' && isPlatformProvider(defaultSelection.providerId)
    if (!choices.length && !managed) return saved
    const config: AgentProvidersConfig = {
      ...rest,
      bindings: [
        ...saved.bindings,
        ...choices.map((provider) => ({
          providerId: provider.id,
          mainModel: provider.models[0]!.id,
          convert: agentId === 'claude-code',
        })),
      ],
    }
    if (
      defaultSelection &&
      (!managed ||
        choices.some(
          (p) =>
            p.id === defaultSelection.providerId &&
            (!defaultSelection.model || p.models.some((m) => m.id === defaultSelection.model)),
        ))
    )
      config.defaultSelection = defaultSelection
    return config
  }

  configs(saved: Partial<Record<AgentId, AgentProvidersConfig>>) {
    const result = { ...saved }
    for (const id of protocols.keys()) {
      const config = this.config(id, saved[id] ?? { bindings: [] })
      if (saved[id] || config.bindings.length) result[id] = config
    }
    return result
  }

  requireModel(agentId: AgentId, providerId: string, model: string) {
    if (!isPlatformProvider(providerId)) return
    const provider = this.forAgent(agentId).find((p) => p.id === providerId)
    if (!provider || (model && !provider.models.some((m) => m.id === model)))
      throw new Error(t('agent.modelUnavailable'))
  }

  sessionPort(port: ProviderLibraryPort) {
    if (!this.catalog) return port
    const lookup = (id: string) => this.list.find((p) => p.id === id) ?? null
    return {
      getProviderSync: (id: string) =>
        isPlatformProvider(id) ? lookup(id) : (port.getProviderSync?.(id) ?? null),
      getProvider: async (id: string) =>
        isPlatformProvider(id) ? lookup(id) : port.getProvider(id),
      readProviderKey: async (id: string) =>
        isPlatformProvider(id) ? (this.keys.get(id) ?? null) : port.readProviderKey(id),
      onProvidersChanged: port.onProvidersChanged,
    }
  }
}
