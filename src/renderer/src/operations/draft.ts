import type { CatalogRate, ChannelStatus, StaffData, Upstream } from '@shared/operations'
import { usedModelCodes } from './model-presets'
export type Draft = {
  catalog?: {
    model?: CatalogRate
    previous?: CatalogRate
    channel?: ChannelStatus
    proposedChannel?: Upstream
    channels: ChannelStatus[]
    version?: number
    convert?: boolean
    starter?: CatalogRate
    startStep?: 0 | 1 | 2
    feedback?: string
    used?: number
    existing?: string[]
    saved?: { rate: CatalogRate; step: number; reason: string }
  }
  action: string
  target: string
  values?: Record<string, string | number>
  summary?: string
}
export type Submission = {
  connection?: { baseUrl?: string; apiKey: string }
  action: string
  target: string
  reason: string
  values: Record<string, unknown>
}
export type Open = (draft: Draft) => void

export function newModelDraft(data: StaffData, starter?: CatalogRate): Draft {
  return {
    action: 'publishModel',
    target: '',
    catalog: { channels: data.channels, existing: usedModelCodes(data), starter },
  }
}
