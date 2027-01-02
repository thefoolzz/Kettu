import type { VideoClip } from '../video'
import { object, onlyKeys } from './fields'

export const PHASES = ['enter', 'exit', 'cycle'] as const
export const ANIMATIONS = {
  enter: ['fade', 'rise', 'pop', 'zoom', 'slide', 'focus'],
  exit: ['fade', 'sink', 'shrink', 'expand', 'slide', 'focus'],
  cycle: ['breathe', 'float', 'sway', 'pulse', 'turn', 'vibrate'],
} as const
export type Phase = (typeof PHASES)[number]
export interface Animation<K extends Phase = Phase> {
  kind: (typeof ANIMATIONS)[K][number]
  frames?: number
  strength?: number
}
export type Motions = { [K in Phase]?: Animation<K> }
export const VISUAL_KEYS = ['effects', 'grade', ...PHASES] as const

export const EFFECT_GROUPS = {
  blur: ['soften', 'tiltShift', 'trail'],
  light: ['glow', 'flare', 'leak', 'sweep'],
  vintage: ['grain', 'tube', 'tape'],
  digital: ['scanlines', 'glitch', 'rgb'],
  atmosphere: ['dust', 'bokeh', 'rain', 'snow'],
  camera: ['shake', 'breathing', 'zoom'],
  mask: ['circle', 'rectangle', 'gradient', 'feather', 'cinemascope'],
} as const
export const EFFECTS = Object.values(EFFECT_GROUPS).flat()
export type EffectId = (typeof EFFECTS)[number]
export const MAX_EFFECTS = 12
export interface VideoEffect {
  kind: EffectId
  strength?: number
  from?: number
  duration?: number
  disabled?: boolean
  points?: { frame: number; strength: number }[]
}
export const GRADE_KEYS = [
  'brightness',
  'contrast',
  'saturation',
  'exposure',
  'highlights',
  'shadows',
  'temperature',
  'tint',
  'sharpness',
  'vignette',
  'grain',
] as const
export type GradeKey = (typeof GRADE_KEYS)[number]
export type Grade = Partial<Record<GradeKey, number>>
export const FILTERS = {
  cinema: { contrast: 18, saturation: -18, shadows: 11, temperature: -12, vignette: 28 },
  sunrise: { temperature: 32, tint: 6, exposure: 8, shadows: 16, contrast: 5 },
  forest: { temperature: -12, saturation: 24, tint: -12, shadows: 6, sharpness: 18 },
  nordic: { temperature: -26, saturation: -27, brightness: 11, highlights: -18 },
  noir: { saturation: -100, contrast: 32, grain: 14, vignette: 36 },
  chrome: { temperature: -14, contrast: 26, sharpness: 34, shadows: -14, saturation: 8 },
  rose: { temperature: 14, tint: 22, shadows: 18, highlights: -10, saturation: -7 },
  print: { temperature: 20, contrast: -11, shadows: 24, saturation: -20, grain: 38 },
  neon: { saturation: 52, contrast: 18, tint: 10, exposure: -4, vignette: 21 },
  matte: { contrast: -18, saturation: -9, temperature: 5, shadows: 10, grain: 7 },
} as const satisfies Record<string, Grade>
export type FilterId = keyof typeof FILTERS
export const FILTER_IDS = Object.keys(FILTERS) as FilterId[]
export function gradeMinimum(key: GradeKey) {
  return key === 'sharpness' || key === 'grain' || key === 'vignette' ? 0 : -100
}
export const REVEALS = ['none', 'type', 'words', 'karaoke', 'punch', 'count'] as const
export type Reveal = (typeof REVEALS)[number]
export const TEXT_FIELDS = [
  'text',
  'translation',
  'accent',
  'highlight',
  'reveal',
  'size',
  'face',
  'ink',
  'stroke',
  'align',
  'background',
  'badge',
] as const

export type VisualOperation =
  | ({ op: 'effect'; clip: string } & (
      { set: VideoEffect; index?: number } | { index: number; remove: true }
    ))
  | { op: 'animate'; clip: string; set: Motions }
  | { op: 'filter'; clip: string; preset: FilterId }

const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const strength = (v: unknown) => integer(v, 0, 100)
export function isGrade(v: unknown): v is Grade {
  return (
    object(v) &&
    onlyKeys(v, ...GRADE_KEYS) &&
    Object.entries(v).every(([key, x]) => integer(x, gradeMinimum(key as GradeKey), 100))
  )
}
export function isAnimation(key: Phase, v: unknown) {
  return (
    object(v) &&
    onlyKeys(v, 'kind', 'frames', 'strength') &&
    ANIMATIONS[key].some((kind) => kind === v.kind) &&
    (v.frames === undefined || integer(v.frames, 1, 3600)) &&
    (v.strength === undefined || strength(v.strength))
  )
}
export function isEffect(v: unknown): v is VideoEffect {
  if (
    !object(v) ||
    !onlyKeys(v, 'kind', 'strength', 'from', 'duration', 'disabled', 'points') ||
    !EFFECTS.some((kind) => kind === v.kind) ||
    (v.from !== undefined && !integer(v.from, -5184000, 5184000)) ||
    (v.duration !== undefined && !integer(v.duration, 1, 5184000)) ||
    (v.disabled !== undefined && typeof v.disabled !== 'boolean') ||
    (v.strength !== undefined && !strength(v.strength))
  )
    return false
  if (v.points === undefined) return true
  if (!Array.isArray(v.points) || v.points.length > 128) return false
  let last = -1
  for (const point of v.points) {
    if (
      !object(point) ||
      !onlyKeys(point, 'frame', 'strength') ||
      !integer(point.frame, last + 1, 5184000) ||
      !strength(point.strength)
    )
      return false
    last = point.frame
  }
  return true
}
export function validVisualField(key: string, value: unknown) {
  if (key === 'grade') return isGrade(value)
  if (key === 'effects')
    return Array.isArray(value) && value.length <= MAX_EFFECTS && value.every(isEffect)
  return PHASES.some((phase) => phase === key && isAnimation(phase, value))
}
export function isVisualOperation(v: Record<string, unknown>) {
  if (v.op === 'filter')
    return onlyKeys(v, 'op', 'clip', 'preset') && FILTER_IDS.some((id) => id === v.preset)
  if (v.op === 'animate') {
    const fields = v.set
    return (
      onlyKeys(v, 'op', 'clip', 'set') &&
      object(fields) &&
      Object.keys(fields).length > 0 &&
      onlyKeys(fields, ...PHASES) &&
      Object.entries(fields).every(([k, x]) => isAnimation(k as Phase, x))
    )
  }
  if (!onlyKeys(v, 'op', 'clip', 'index', 'remove', 'set')) return false
  if (v.index !== undefined && !integer(v.index, 0, MAX_EFFECTS - 1)) return false
  return v.remove === undefined
    ? isEffect(v.set)
    : v.remove === true && v.index !== undefined && v.set === undefined
}

export function effectFrame(clip: VideoClip, effect: VideoEffect) {
  const origin = effect.from ?? 0
  const from = Math.max(0, origin)
  const end =
    effect.duration === undefined
      ? clip.duration
      : Math.min(clip.duration, origin + effect.duration)
  if (end <= from || effect.disabled) return
  let strongest = 0
  let frame: number | undefined
  for (const point of effect.points ?? []) {
    const at = origin + point.frame
    if (at >= from && at < end && point.strength > strongest) {
      strongest = point.strength
      frame = at
    }
  }
  if (frame !== undefined) return clip.start + frame
  return clip.start + Math.floor((from + end - 1) / 2)
}

export function changedEffectFrames(clip: VideoClip, prior?: VideoClip) {
  if (!clip.effects || clip.effects === prior?.effects) return []
  return clip.effects.flatMap((effect, index) => {
    if (JSON.stringify(prior?.effects?.[index]) === JSON.stringify(effect)) return []
    const frame = effectFrame(clip, effect)
    return frame === undefined ? [] : [frame]
  })
}

export function visualFields(clip: VideoClip, op: VisualOperation): Partial<VideoClip> | string {
  if (op.op === 'filter') return { grade: FILTERS[op.preset] }
  if (op.op === 'animate') return op.set
  const effects = [...(clip.effects ?? [])]
  if (op.index !== undefined && !effects[op.index]) return 'Unknown effect index.'
  if ('remove' in op) effects.splice(op.index, 1)
  else effects[op.index ?? effects.length] = op.set
  return effects.length > MAX_EFFECTS
    ? 'This clip already has the maximum number of effects.'
    : { effects }
}
