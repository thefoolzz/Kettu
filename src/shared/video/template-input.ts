import {
  isScenePatch,
  isVideoScene,
  SCENE_PALETTES,
  type ScenePalette,
  type ScenePatch,
  type VideoScene,
} from './scenes'
import type { VideoAsset, VideoClip } from '../video'
import { availableDuration } from './timing'
import type { TemplateLocale, VideoTemplate } from './template-catalog'
import { findSound, type MusicId } from './audio-catalog'
import { object, onlyKeys } from './fields'
import { validVisualField, type VISUAL_KEYS } from './visual-catalog'

export { object, onlyKeys } from './fields'

export interface SlotInput extends ScenePatch {
  visual?: Pick<VideoClip, (typeof VISUAL_KEYS)[number]>
  asset?: string
  seconds?: number
  prompt?: string
  narration?: string
}
export interface FilmSettings {
  totalSeconds?: number
  music?: MusicId | null
  soundCuts?: boolean
  captions?: boolean
}
export interface TemplateInput extends FilmSettings {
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
export type TemplateStamp = {
  id: string
  version: number
  slot: number
  instance?: string
  resource?: { id: string; version: number }
}

export function templateInput(value: unknown): value is TemplateInput {
  if (
    !object(value) ||
    !onlyKeys(
      value,
      'id',
      'version',
      'locale',
      'palette',
      'slots',
      'music',
      'soundCuts',
      'totalSeconds',
      'captions',
    ) ||
    typeof value.id !== 'string' ||
    value.id.length > 80
  )
    return false
  if (
    value.version !== undefined &&
    (typeof value.version !== 'number' ||
      !Number.isInteger(value.version) ||
      value.version < 1 ||
      value.version > 65535)
  )
    return false
  if (value.locale !== undefined && value.locale !== 'zh-CN' && value.locale !== 'en') return false
  if (value.palette !== undefined && !SCENE_PALETTES.some((p) => p === value.palette)) return false
  if (
    value.music !== undefined &&
    value.music !== null &&
    findSound(value.music)?.track !== 'music'
  )
    return false
  if (
    value.totalSeconds !== undefined &&
    (typeof value.totalSeconds !== 'number' ||
      !(value.totalSeconds > 0 && value.totalSeconds <= 600))
  )
    return false
  if (
    [value.captions, value.soundCuts].some(
      (flag) => flag !== undefined && typeof flag !== 'boolean',
    )
  )
    return false
  if (value.slots === undefined) return true
  return (
    Array.isArray(value.slots) &&
    value.slots.length <= 16 &&
    value.slots.every((slot) => {
      if (!object(slot)) return false
      const { asset, seconds, prompt, narration, visual, ...fields } = slot
      return (
        isScenePatch(fields) &&
        (visual === undefined ||
          (object(visual) &&
            Object.entries(visual).every(([key, value]) => validVisualField(key, value)))) &&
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
/** Round shared boundaries so the duration in frames is exact. Explicit shot lengths stay fixed. */
export function templateFrames(
  item: VideoTemplate,
  input: TemplateInput,
  fps: number,
  current?: VideoClip[],
  assets: VideoAsset[] = [],
) {
  const fixed = item.slots.map((_, i) => input.slots?.[i]?.seconds)
  const weights = item.slots.map(
    (slot, i) => current?.[i].duration ?? Math.round(slot.seconds * fps),
  )
  const limits = item.slots.map((_, i) => {
    const existing = current?.[i]
    const id = input.slots?.[i]?.asset ?? existing?.asset
    const length = id && assets.find((a) => a.id === id)?.frames
    if (!length) return Infinity
    return existing && existing.asset === id ? availableDuration(existing, length) : length
  })
  const frames = fixed.map((seconds, i) =>
    seconds === undefined ? Math.min(weights[i], limits[i]) : Math.round(seconds * fps),
  )
  if (frames.some((n, i) => n < 1 || n > limits[i])) return null
  if (input.totalSeconds === undefined) return frames
  let available = Math.round(input.totalSeconds * fps)
  let open: number[] = []
  for (const [i, n] of frames.entries()) {
    if (fixed[i] === undefined) open.push(i)
    else available -= n
  }
  // Cap short takes first, then distribute their unused time among the remaining shots.
  while (open.length) {
    if (available < open.length) return null
    const weight = open.reduce((sum, i) => sum + weights[i], 0)
    let accumulated = 0
    let cursor = 0
    for (const [index, i] of open.entries()) {
      accumulated += weights[i]
      const at = Math.min(
        available - (open.length - index - 1),
        Math.max(cursor + 1, Math.round((available * accumulated) / weight)),
      )
      frames[i] = at - cursor
      cursor = at
    }
    const limited = open.filter((i) => frames[i] > limits[i])
    if (!limited.length) return frames
    for (const i of limited) {
      frames[i] = limits[i]
      available -= limits[i]
    }
    open = open.filter((i) => !limited.includes(i))
  }
  return available === 0 ? frames : null
}

export function withSlotDefaults(scene: VideoScene, params: SlotInput) {
  const { asset, seconds, prompt, narration, visual, ...fields } = params
  const result = { ...scene, ...fields }
  return isVideoScene(result) ? { asset, seconds, prompt, narration, visual, scene: result } : null
}
