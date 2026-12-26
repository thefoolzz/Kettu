import {
  resolveProviderRoute,
  type AgentProviderBinding,
  type AgentProvidersConfig,
} from '@shared/agent-providers'
import { offeredProviderModels, type ModelProvider } from '@shared/providers'

/** The host owns the catalog. A remembered choice cannot bring a withdrawn model back. */
export function claudeCatalog(
  providers: readonly ModelProvider[],
  saved: AgentProvidersConfig,
): { providers: ModelProvider[]; config: AgentProvidersConfig } {
  const available: ModelProvider[] = []
  const bindings: AgentProviderBinding[] = []
  const previous = new Map(saved.bindings.map((binding) => [binding.providerId, binding]))
  const selected = saved.defaultSelection
  const config: AgentProvidersConfig = { bindings, officialDisabled: true }
  for (const provider of providers) {
    if (
      provider.key.unconfirmed ||
      (!provider.isLocal && provider.authKind !== 'none' && !provider.key.set)
    )
      continue
    const binding = previous.get(provider.id)
    const models = offeredProviderModels(provider).filter(
      (model) =>
        model.enabled &&
        resolveProviderRoute('claude-code', provider, binding, model).kind !== 'unavailable',
    )
    const first = models[0]
    if (!first) continue
    const offered = (id?: string | null) => models.some((model) => model.id === id)
    const mainModel = models.find((model) => model.id === binding?.mainModel)?.id ?? first.id
    bindings.push({
      providerId: provider.id,
      mainModel,
      ...(binding?.convert !== undefined && { convert: binding.convert }),
      ...(offered(binding?.fastModel) && { fastModel: binding?.fastModel }),
      ...(offered(binding?.subagentModel) && { subagentModel: binding?.subagentModel }),
      ...(binding?.contextWindow && { contextWindow: binding.contextWindow }),
    })
    available.push({ ...provider, models })
    if (selected?.kind === 'provider' && selected.providerId === provider.id) {
      config.defaultSelection = {
        ...selected,
        model: offered(selected.model) ? selected.model : mainModel,
      }
    }
  }
  return { providers: available, config }
}
