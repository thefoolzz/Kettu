import type { VideoClip, VideoProject } from '../video'

export const SCENE_KINDS = [
  'bars',
  'counter',
  'kinetic',
  'line',
  'chapter',
  'lowerThird',
  'typewriter',
  'wordStack',
  'comparison',
  'endCard',
  'orbit',
  'quoteCard',
] as const
export const SCENE_PALETTES = ['ocean', 'ember', 'iris'] as const
export type SceneKind = (typeof SCENE_KINDS)[number]
export type ScenePalette = (typeof SCENE_PALETTES)[number]

interface SceneBase {
  title: string
  palette: ScenePalette
  enterFrames?: number
  backdrop?: 'solid' | 'shade' | 'clear'
}
export type VideoScene = {
  [K in SceneKind]: SceneBase & { kind: K } & (K extends 'bars' | 'line'
      ? { rows: { label: string; value: number }[] }
      : K extends 'counter'
        ? { value: number; unit: string }
        : { subtitle: string })
}[SceneKind]

export interface ScenePatch extends Partial<SceneBase> {
  subtitle?: string
  unit?: string
  value?: number
  rows?: { label: string; value: number }[]
}

export const SCENE_LIMITS = {
  title: 80,
  subtitle: 120,
  unit: 12,
  rows: 8,
  label: 24,
  value: 1_000_000_000,
  enterFrames: 600,
}

// These are content colors, independent of the editor's theme and the rendering device.
export const ORBIT_COLORS = { base: '#101b20', glow: '#173039', accent: '#d6f573', ink: '#f5f4e9' }
export const SCENE_COLORS = {
  ocean: { base: '#071e2d', glow: '#154659', accent: '#56e9cf', ink: '#f2fdff' },
  ember: { base: '#341b22', glow: '#702e21', accent: '#ffbf72', ink: '#fff8ed' },
  iris: { base: '#211e44', glow: '#493877', accent: '#c5b0ff', ink: '#faf7ff' },
} as const

// Timings in the original six-second OpenMotion guide, before scaling to an edited entrance.
// https://github.com/nexu-io/openmotion/tree/main/library/templates/catalog/motion-orbit-launch
export const ORBIT_PHASES = {
  rings: [0, 0.85],
  signal: [0.2, 1.8],
  headline: [1.15, 1.9],
  secondLine: [1.3, 2.05],
  support: [2, 2.6],
} as const
const orbitTiming = {
  enterSeconds: ORBIT_PHASES.support[1],
  posterSeconds: 3.5,
  reviewSeconds: [0, 1.5, 3.5],
  phases: ORBIT_PHASES,
}
const standardTiming = { enterSeconds: 1.2, posterSeconds: 2, reviewSeconds: [0, 0.6, 2] }
export function sceneTiming(kind: SceneKind | undefined) {
  return kind === 'orbit' ? orbitTiming : standardTiming
}

/** A short new scene settles on its last frame. Cutting freezes the original entrance length. */
export function sceneEntrance(clip: VideoClip, fps: number) {
  return (
    clip.scene?.enterFrames ??
    Math.min(clip.duration - 1, Math.round(fps * sceneTiming(clip.scene?.kind).enterSeconds))
  )
}

export function scenePosterFrame(clip: VideoClip, fps: number) {
  const poster = Math.round(fps * sceneTiming(clip.scene?.kind).posterSeconds)
  const settled = Math.max(sceneEntrance(clip, fps), poster) - (clip.trim ?? 0)
  return clip.start + Math.max(0, Math.min(clip.duration - 1, settled))
}

/** The first visible picture, preferring an animated title over its simultaneous backdrop. */
export function openingVisual(project: VideoProject) {
  let first: VideoClip | undefined
  for (const clip of project.clips) {
    if (
      (clip.track !== 'main' && clip.track !== 'overlay') ||
      (!clip.scene && !clip.asset) ||
      project.hidden?.includes(clip.track)
    )
      continue
    if (!first || clip.start < first.start || (clip.start === first.start && clip.scene))
      first = clip
  }
  return first
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function magnitude(value: unknown): boolean {
  return (
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= SCENE_LIMITS.value
  )
}

export function isVideoScene(input: unknown): input is VideoScene {
  if (
    !object(input) ||
    typeof input.title !== 'string' ||
    input.title.length > SCENE_LIMITS.title ||
    (input.backdrop !== undefined &&
      !['solid', 'shade', 'clear'].some((v) => v === input.backdrop)) ||
    !SCENE_PALETTES.some((name) => name === input.palette) ||
    (input.enterFrames !== undefined &&
      (typeof input.enterFrames !== 'number' ||
        !Number.isInteger(input.enterFrames) ||
        input.enterFrames < 1 ||
        input.enterFrames > SCENE_LIMITS.enterFrames))
  )
    return false
  const only = (...fields: string[]) =>
    Object.keys(input).every((key) =>
      ['kind', 'title', 'palette', 'enterFrames', 'backdrop', ...fields].includes(key),
    )
  switch (input.kind) {
    case 'line':
    case 'bars':
      return (
        only('rows') &&
        Array.isArray(input.rows) &&
        input.rows.length > 0 &&
        input.rows.length <= SCENE_LIMITS.rows &&
        input.rows.every(
          (row) =>
            object(row) &&
            Object.keys(row).every((k) => k === 'label' || k === 'value') &&
            typeof row.label === 'string' &&
            row.label.length <= SCENE_LIMITS.label &&
            magnitude(row.value) &&
            Number(row.value) >= 0,
        )
      )
    case 'counter':
      return (
        only('value', 'unit') &&
        magnitude(input.value) &&
        typeof input.unit === 'string' &&
        input.unit.length <= SCENE_LIMITS.unit
      )
    default:
      return (
        SCENE_KINDS.some((kind) => kind === input.kind) &&
        only('subtitle') &&
        typeof input.subtitle === 'string' &&
        input.subtitle.length <= SCENE_LIMITS.subtitle
      )
  }
}

/** Check partial input before looking up a clip. The merged scene must also match its actual kind. */
export function isScenePatch(value: unknown): value is ScenePatch {
  if (!object(value) || 'kind' in value) return false
  const base = { palette: 'ocean', title: '' }
  if ('rows' in value) return isVideoScene({ ...base, kind: 'line', ...value })
  if ('value' in value || 'unit' in value)
    return isVideoScene({ ...base, kind: 'counter', unit: '', value: 0, ...value })
  return isVideoScene({ ...base, kind: 'kinetic', subtitle: '', ...value })
}
