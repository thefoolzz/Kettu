import {
  isTextModel,
  type CatalogRate,
  type ModelProtocol,
  type StaffData,
} from '@shared/operations'
import facts from '@shared/model-facts.json'
import { publicLimit } from '@shared/model-limits'
const contexts = new Map(Object.entries(facts.context))
const outputs = new Map(Object.entries(facts.output))
export function limitsFor(model: string) {
  return { contextWindow: publicLimit(contexts, model), output: publicLimit(outputs, model) }
}
export const placeholders = {
  chat: { id: 'gpt-4.1-mini', name: 'sampleWriting' },
  responses: { id: 'gpt-5-codex', name: 'sampleCode' },
  messages: { id: 'claude-sonnet-4-5', name: 'sampleReview' },
  image: { id: 'gpt-image-1', name: 'sampleCover' },
  speech: { id: 'tts-1', name: 'sampleVoice' },
  transcription: { id: 'whisper-1', name: 'sampleSubtitles' },
  video: { id: 'sora-2', name: 'sampleClip' },
} as const

// Illustrative rates in the same units as the ledger, independent of provider price lists.
const textPrices = {
  chat: {
    input: 13,
    output: 26,
    cached: 0,
    write: 13,
    costIn: 3,
    costOut: 12,
    costCached: 1,
    costWrite: 3,
  },
  responses: {
    input: 26,
    output: 117,
    cached: 13,
    write: 26,
    costIn: 9,
    costOut: 70,
    costCached: 1,
    costWrite: 9,
  },
  messages: {
    input: 39,
    output: 182,
    cached: 13,
    write: 52,
    costIn: 21,
    costOut: 105,
    costCached: 2,
    costWrite: 26,
  },
}
const mediaPrices = {
  image: { maxOutput: 4, output: 390000, costOut: 300000 },
  speech: { maxOutput: 2000, output: 195, costOut: 105 },
  transcription: { maxOutput: 600, output: 1040, costOut: 700 },
  video: { maxOutput: 30, output: 1040000, costOut: 700000 },
}
export function preset(protocol: ModelProtocol): CatalogRate {
  return {
    protocol,
    model: '',
    name: '',
    version: 0,
    enabled: 1,
    premium: 0,
    simulated: 1,
    budget: 50000000,
    routes: [],
    ...(isTextModel(protocol)
      ? { maxOutput: 4096, ...textPrices[protocol] }
      : {
          input: 0,
          cached: 0,
          write: 0,
          costIn: 0,
          costCached: 0,
          costWrite: 0,
          ...mediaPrices[protocol],
        }),
  }
}

export function usedModelCodes(data: StaffData) {
  return [
    ...data.models.map((m) => m.model),
    ...data.catalogReviews.filter((r) => r.kind === 'publishModel').map((r) => r.target),
  ]
}
export function freeCode(ids: string[], base: string) {
  const taken = new Set(ids)
  let code = base.slice(0, 48)
  for (let n = 2; taken.has(code); n++) {
    const suffix = '-' + n
    code = base.slice(0, 48 - suffix.length) + suffix
  }
  return code
}
