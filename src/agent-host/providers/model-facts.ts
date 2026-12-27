// What public model data says about a model whose provider lists only its name: how much context it
// takes, and whether an agent can use it at all.

import { modelFactKey, publicLimit } from '@shared/model-limits'
import type { ProviderDiscoveredModel, ProviderModel } from '@shared/providers'
import facts from '@shared/model-facts.json'
import { NON_CHAT_MODEL_RE } from './probe'

const CONTEXT = new Map(Object.entries(facts.context as Record<string, number>))
const NOT_CHAT = new Set<string>(facts.notChat)

export { modelFactKey }
export function publicContextWindow(id: string): number | null {
  return publicLimit(CONTEXT, id)
}

/** Whether an agent can run on the model: not one for images, video, speech, embeddings or ranking. */
export function isAgentModel(id: string): boolean {
  const key = modelFactKey(id)
  if (NOT_CHAT.has(key)) return false
  return CONTEXT.has(key) || !NON_CHAT_MODEL_RE.test(id)
}

/** The listed models an agent can run on, or all of them when that would leave none. */
export function agentModelsOf(
  models: readonly ProviderDiscoveredModel[],
): readonly ProviderDiscoveredModel[] {
  const kept = models.filter((model) => isAgentModel(model.id))
  return kept.length > 0 ? kept : models
}

/** Adds the context length public data gives where neither the provider nor the user said one. */
export function withPublicContext<
  T extends Pick<ProviderModel, 'id' | 'contextWindow' | 'contextFilled'>,
>(model: T): T {
  if (model.contextWindow !== null && !model.contextFilled) return model
  const contextWindow = publicContextWindow(model.id)
  if (contextWindow === model.contextWindow) return model
  const next: T = { ...model, contextWindow }
  if (contextWindow === null) delete next.contextFilled
  else next.contextFilled = true
  return next
}

/** Stored models as this version shows them: without the ones no agent can run on. */
export function knownModels(models: readonly ProviderModel[]): ProviderModel[] {
  const kept = models.filter((model) => model.source !== 'synced' || isAgentModel(model.id))
  return (kept.length > 0 ? kept : models).map((model) => withPublicContext(model))
}

/**
 * The window Claude Code's settings give `model`, unless public data knows it. They hold one size
 * for every model Claude Code does not know, so a gateway writes the largest of all it offers.
 */
export function importedClaudeWindow(
  env: Readonly<Record<string, unknown>>,
  model: string | null,
): number | null {
  if (!model || publicContextWindow(model) !== null) return null
  for (const name of ['CLAUDE_CODE_MAX_CONTEXT_TOKENS', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW']) {
    const size = Number(env[name] ?? Number.NaN)
    if (Number.isSafeInteger(size) && size > 0) return size
  }
  return null
}
