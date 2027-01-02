import type { VideoClip, VideoProject } from '../video'
import { collageLayouts } from './collage-layouts'
import { dimensionLayouts } from './dimension-layouts'
import { object } from './fields'
import { interactionLayouts } from './interaction-layouts'
import { letterLayouts } from './letter-layouts'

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

// Layouts and stills are part of the trusted render bundle. A saved scene carries only their IDs.
export const SCENE_LAYOUTS = {
  ...interactionLayouts,
  ...dimensionLayouts,
  ...letterLayouts,
  ...collageLayouts,
  cover: { tone: 'night', seconds: 1.05 },
  cinema: { tone: 'night', seconds: 1.65 },
  viewfinder: { tone: 'night', seconds: 0.8 },
  split: { tone: 'paper', seconds: 1.1 },
  postcard: { tone: 'paper', seconds: 1.45 },
  disc: { tone: 'poster', seconds: 0.95 },
  strip: { tone: 'night', seconds: 0.7 },
  banner: { tone: 'night', seconds: 0.55 },
  speed: { tone: 'night', seconds: 0.38 },
  block: { tone: 'poster', seconds: 0.6 },
  paper: { tone: 'paper', seconds: 1.35 },
  solar: { tone: 'night', seconds: 1.7 },
  scope: { tone: 'night', seconds: 1.25 },
  waveform: { tone: 'night', seconds: 0.8 },
  timeline: { tone: 'night', seconds: 0.9 },
  windows: { tone: 'paper', seconds: 1.1 },
  notes: { tone: 'paper', seconds: 1.2 },
  keys: { tone: 'poster', seconds: 0.75 },
  columns: { tone: 'paper', seconds: 1.1 },
  funnel: { tone: 'night', seconds: 1.35 },
  dial: { tone: 'paper', seconds: 0.95 },
} as const
export type SceneLayout = keyof typeof SCENE_LAYOUTS

export function motionFamily(layout?: SceneLayout) {
  if (!layout) return
  if (Object.hasOwn(interactionLayouts, layout)) return 'interface'
  if (Object.hasOwn(dimensionLayouts, layout)) return 'dimension'
  if (Object.hasOwn(letterLayouts, layout)) return 'typography'
  if (Object.hasOwn(collageLayouts, layout)) return 'collage'
}

export const SCENE_PHOTOS = [
  'avenue',
  'books',
  'brunch',
  'canal',
  'ceramics',
  'circuit',
  'coffee',
  'confetti',
  'cups',
  'dawn',
  'dishes',
  'earth',
  'headphones',
  'lake',
  'lamp',
  'leaves',
  'lens',
  'linen',
  'mic',
  'neon',
  'office',
  'path',
  'pines',
  'ridge',
  'river',
  'road',
  'sea',
  'seats',
  'shirts',
  'sketch',
  'stars',
  'studio',
  'towers',
  'warehouse',
  'window',
] as const
export type ScenePhoto = (typeof SCENE_PHOTOS)[number]

interface SceneBase {
  title: string
  palette: ScenePalette
  layout?: SceneLayout
  photo?: ScenePhoto
  extraPhotos?: ScenePhoto[]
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
  extraPhotos: 2,
}

// These are content colors, independent of the editor's theme and the rendering device.
export const ORBIT_COLORS = { base: '#101b20', glow: '#173039', accent: '#d6f573', ink: '#f5f4e9' }
export const SCENE_COLORS = {
  ocean: { base: '#071e2d', glow: '#154659', accent: '#56e9cf', ink: '#f2fdff' },
  ember: { base: '#341b22', glow: '#702e21', accent: '#ffbf72', ink: '#fff8ed' },
  iris: { base: '#211e44', glow: '#493877', accent: '#c5b0ff', ink: '#faf7ff' },
} as const
const paper = {
  ocean: { base: '#e8f2f0', glow: '#a4d5cd', accent: '#006557', ink: '#10292a' },
  ember: { base: '#fff0d8', glow: '#efc69f', accent: '#a63717', ink: '#321d12' },
  iris: { base: '#eeebff', glow: '#bcb6f1', accent: '#5232c4', ink: '#1f1e34' },
}
const poster = {
  ocean: { base: '#034fb6', glow: '#3581e6', accent: '#d3ff43', ink: '#f4fbff' },
  ember: { base: '#ffcc3f', glow: '#ffad32', accent: '#962e0b', ink: '#221b13' },
  iris: { base: '#5326ba', glow: '#7757ee', accent: '#ffdb9d', ink: '#fff5ff' },
}
const tones = { night: SCENE_COLORS, paper, poster }
export function sceneColors(scene: VideoScene) {
  const solid = !scene.backdrop || scene.backdrop === 'solid'
  if (scene.layout && solid) return tones[SCENE_LAYOUTS[scene.layout].tone][scene.palette]
  return scene.kind === 'orbit' && scene.palette === 'ocean'
    ? ORBIT_COLORS
    : SCENE_COLORS[scene.palette]
}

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
export function sceneTiming(kind: SceneKind | undefined, layout?: SceneLayout) {
  if (kind === 'orbit') return orbitTiming
  if (!layout) return standardTiming
  const enterSeconds = SCENE_LAYOUTS[layout].seconds
  return { ...standardTiming, enterSeconds, reviewSeconds: [0, enterSeconds / 2, 2] }
}

/** A short new scene settles on its last frame. Cutting freezes the original entrance length. */
export function sceneEntrance(clip: Pick<VideoClip, 'scene' | 'duration'>, fps: number) {
  return (
    clip.scene?.enterFrames ??
    Math.min(
      clip.duration - 1,
      Math.round(fps * sceneTiming(clip.scene?.kind, clip.scene?.layout).enterSeconds),
    )
  )
}

export function sceneFrame(
  clip: Pick<VideoClip, 'scene' | 'duration' | 'trim'>,
  frame: number,
  fps: number,
) {
  const enter = sceneEntrance(clip, fps)
  const elapsed = frame + (clip.trim ?? 0)
  const seconds = clip.scene?.layout || clip.scene?.photo ? elapsed / fps : 0
  return { seconds, progress: enter ? Math.min(1, elapsed / enter) : 1 }
}

export function scenePosterFrame(clip: VideoClip, fps: number) {
  const poster = Math.round(fps * sceneTiming(clip.scene?.kind, clip.scene?.layout).posterSeconds)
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

function magnitude(value: unknown): boolean {
  return (
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= SCENE_LIMITS.value
  )
}

function isScenePhoto(photo: unknown): photo is ScenePhoto {
  return SCENE_PHOTOS.some((name) => name === photo)
}

export function isVideoScene(input: unknown): input is VideoScene {
  if (
    !object(input) ||
    typeof input.title !== 'string' ||
    input.title.length > SCENE_LIMITS.title ||
    (input.layout !== undefined &&
      (typeof input.layout !== 'string' || !Object.hasOwn(SCENE_LAYOUTS, input.layout))) ||
    (input.photo !== undefined && !isScenePhoto(input.photo)) ||
    (input.extraPhotos !== undefined &&
      (!Array.isArray(input.extraPhotos) ||
        input.extraPhotos.length > SCENE_LIMITS.extraPhotos ||
        !input.extraPhotos.every(isScenePhoto))) ||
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
      [
        'kind',
        'title',
        'palette',
        'layout',
        'photo',
        'extraPhotos',
        'enterFrames',
        'backdrop',
        ...fields,
      ].includes(key),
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
