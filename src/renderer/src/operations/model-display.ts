import {
  isTextModel,
  mediaUnits,
  type ModelProtocol,
  type CatalogRate,
  type Procurement,
  type Upstream,
  type StaffData,
} from '@shared/operations'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import { chooseUpstream } from '@shared/operations-routing'
import { useWords } from './words'
export const modelTypes = ['conversation', 'image', 'voice', 'video'] as const
export type ModelType = (typeof modelTypes)[number]
export const protocolsForType: Record<ModelType, readonly [ModelProtocol, ...ModelProtocol[]]> = {
  conversation: ['chat', 'messages', 'responses'],
  image: ['image'],
  voice: ['speech', 'transcription'],
  video: ['video'],
}
export const typeOf = (v: ModelProtocol): ModelType => {
  if (isTextModel(v)) return 'conversation'
  if (v === 'speech' || v === 'transcription') return 'voice'
  return v
}
export const typeChoices = (protocols: ModelProtocol[]) =>
  modelTypes.filter((k) => protocols.some((p) => typeOf(p) === k))

export function modelFields(protocol: ModelProtocol, word: (key: string) => string) {
  const type = typeOf(protocol)
  const fields: [string, string][] = [['modelType', word(type)]]
  if (type === 'voice') fields.push(['voiceUse', word(protocol)])
  if (type === 'conversation') fields.push(['protocol', word(protocol)])
  return fields
}

export const defaultUnits = { image: 1, speech: 100, transcription: 30, video: 5 }
export function sampleUsage({ protocol, maxOutput }: CatalogRate) {
  const count = isTextModel(protocol) ? 250 : protocol === 'image' ? 2 : defaultUnits[protocol]
  return { input: isTextModel(protocol) ? 1000 : 0, output: Math.min(maxOutput, count) }
}

export function routingPreview(data: StaffData) {
  const used = new Map(data.health.map((row) => [row.model, row.cost + row.costLimit]))
  const usage = (model: string) => used.get(model) ?? 0
  const problems = new Map<string, 'sampleBlocked' | 'usingBackup'>()
  for (const m of data.models) {
    if (!m.routes || !m.enabled) continue
    const { input, output } = sampleUsage(m)
    const primary = chooseUpstream(
      m.protocol,
      m.routes,
      data.channels,
      input,
      output,
      m.budget - usage(m.model),
    )
    if (!primary.route) problems.set(m.model, 'sampleBlocked')
    else if (primary.priority > 1) problems.set(m.model, 'usingBackup')
  }
  return { usage, problems }
}
export function useRates() {
  const { number, t, word } = useWords()
  const modelName = (r: CatalogRate) => r.name ?? r.model
  const channelName = (ch: Upstream) => {
    if (ch.id === 'local-a' && ch.name === 'Local A') return t('localEast')
    if (ch.id === 'local-b' && ch.name === 'Local B') return t('localSouth')
    return ch.name
  }
  const unit = (v: ModelProtocol) => (isTextModel(v) ? t('perThousand') : word(mediaUnits[v]))
  const price = (r: CatalogRate) => {
    const factor = r.multiplier ?? 1
    if (isTextModel(r.protocol)) {
      return t('textPrice', {
        input: number(r.input * factor),
        output: number(r.output * factor),
      })
    }
    return '¥' + number((r.output * factor) / MICRO_CNY_PER_YUAN) + ' / ' + unit(r.protocol)
  }
  const cachePrices = (r: CatalogRate) =>
    [r.cached, r.write].map((v) => number(v * (r.multiplier ?? 1))).join(' / ') +
    ' ' +
    t('perMillion')
  const costs = (r: Procurement, v: ModelProtocol) =>
    isTextModel(v)
      ? t('textCosts', {
          input: r.costIn,
          output: r.costOut,
          cached: r.costCached,
          write: r.costWrite,
        })
      : '¥' + r.costOut / 1000000 + ' / ' + unit(v)
  return { unit, price, cachePrices, costs, modelName, channelName }
}
