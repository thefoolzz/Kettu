import {
  isScenePatch,
  isVideoScene,
  SCENE_PALETTES,
  type ScenePalette,
  type ScenePatch,
  type VideoScene,
} from './scenes'
import type { TemplateLocale } from './template-catalog'

export interface SlotInput extends ScenePatch {
  asset?: string
  seconds?: number
  prompt?: string
  narration?: string
}
export interface TemplateInput {
  id: string
  version?: number
  locale?: TemplateLocale
  palette?: ScenePalette
  slots?: SlotInput[]
}
export type TemplateOperation = { op: 'template'; template: TemplateInput } & (
  | { mode?: 'insert'; after?: string; frame?: number }
  | { mode: 'overlay' | 'replace' | 'customize'; clip: string }
  | { mode: 'fit' }
)
export type TemplateStamp = { id: string; version: number; slot: number; instance?: string }

export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function onlyKeys(value: Record<string, unknown>, ...keys: string[]) {
  return Object.keys(value).every((k) => keys.includes(k))
}
export function templateInput(value: unknown): value is TemplateInput {
  if (
    !object(value) ||
    !onlyKeys(value, 'id', 'version', 'locale', 'palette', 'slots') ||
    typeof value.id !== 'string' ||
    value.id.length > 80
  )
    return false
  if (value.version !== undefined && value.version !== 1) return false
  if (value.locale !== undefined && value.locale !== 'zh-CN' && value.locale !== 'en') return false
  if (value.palette !== undefined && !SCENE_PALETTES.some((p) => p === value.palette)) return false
  if (value.slots === undefined) return true
  return (
    Array.isArray(value.slots) &&
    value.slots.length <= 16 &&
    value.slots.every((slot) => {
      if (!object(slot)) return false
      const { asset, seconds, prompt, narration, ...fields } = slot
      return (
        isScenePatch(fields) &&
        (asset === undefined ||
          (typeof asset === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(asset))) &&
        (seconds === undefined || (typeof seconds === 'number' && seconds > 0 && seconds <= 600)) &&
        [prompt, narration].every(
          (s) => s === undefined || (typeof s === 'string' && s.length <= 4000),
        )
      )
    })
  )
}
export function withSlotDefaults(scene: VideoScene, params: SlotInput) {
  const { asset, seconds, prompt, narration, ...fields } = params
  const result = { ...scene, ...fields }
  return isVideoScene(result) ? { asset, seconds, prompt, narration, scene: result } : null
}
