import {
  VISUAL_KEYS,
  validVisualField,
  isVisualOperation,
  REVEALS,
  type Motions,
  type VisualOperation,
  type Grade,
  type VideoEffect,
  type Reveal,
} from './video/visual-catalog'
import { object as record } from './video/fields'
import { templateInput, type TemplateOperation, type TemplateStamp } from './video/template-input'
import { findSound, soundFrames, type SoundId } from './video/audio-catalog'
import { artifactPathProblem } from './artifact-files'
import { ARTIFACT_ID } from './artifacts'
import { isScenePatch, isVideoScene, type ScenePatch, type VideoScene } from './video/scenes'
import {
  DIRECTIONS,
  TRANSITIONS,
  TRANSITION_EASES,
  TRANSITION_KEYS,
  isTransition,
  type TransitionFields,
} from './video/transition-catalog'

export const VIDEO_FPS = [24, 25, 30, 50, 60, 90, 120] as const
export const VIDEO_RATIOS = ['16:9', '9:16', '1:1', '3:4'] as const
export const TRACKS = ['main', 'overlay', 'title', 'subtitle', 'voice', 'sfx', 'music'] as const
export const VIDEO_MOTIONS = ['none', 'push', 'pull', 'pan', 'rise', 'fade'] as const
export const VIDEO_FACES = ['sans', 'serif', 'mono'] as const
// Colors in rendered media are project constants, independent of the editor theme.
export const VIDEO_PALETTE = {
  light: '#ffffff',
  dark: '#101014',
  gold: '#ffda79',
  orange: '#ff9248',
  mint: '#68f5ca',
  blue: '#78bfff',
  rose: '#ff8fba',
  violet: '#ba9cff',
  shade: 'rgba(0,0,0,0.58)',
}
export const VIDEO_INKS = [
  'light',
  'dark',
  'gold',
  'orange',
  'mint',
  'blue',
  'rose',
  'violet',
] as const
export type VideoTrack = (typeof TRACKS)[number]
export type VideoRatio = (typeof VIDEO_RATIOS)[number]
export type VideoMedia = 'image' | 'video' | 'audio'
export type VideoMotion = (typeof VIDEO_MOTIONS)[number]
export const CURVES = ['linear', 'smooth', 'easeIn', 'easeOut', 'hold'] as const
export { TRANSITIONS }
export const TRANSFORM_KEYS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const
export const MAX_KEYFRAMES = 128
export type TransformKey = (typeof TRANSFORM_KEYS)[number]
export type Bezier = [number, number, number, number]
export type VideoPoint = { frame: number; ease?: (typeof CURVES)[number] | Bezier } & Partial<
  Record<TransformKey, number>
>
export interface VideoAsset {
  id: string
  name: string
  kind: VideoMedia
  /** Managed media has an opaque library key. Embedded files have a version-relative path. */
  key?: string
  path?: string
  frames?: number
  receipt?: string
}
export interface VideoClip extends Partial<TransitionFields>, Motions {
  id: string
  track: VideoTrack
  start: number
  duration: number
  /** Main pieces share a shot id after a cut. Other tracks may follow a shot or stay absolute. */
  shot?: string
  group?: string
  asset?: string
  trim?: number
  /** Source frames consumed during duration. Absent means native speed. */
  sourceDuration?: number
  followEnd?: boolean
  sound?: SoundId
  loop?: boolean
  duck?: number
  recovery?: number
  gain?: number
  volumeOrigin?: number
  volumePoints?: { frame: number; volume: number }[]
  bpm?: number
  beatOffset?: number
  beats?: boolean
  scene?: VideoScene
  template?: TemplateStamp
  keyframes?: VideoPoint[]
  /** Local origin of the implicit linear segment before a property's first point. */
  keyframeOrigin?: number
  effects?: VideoEffect[]
  grade?: Grade
  text?: string
  highlight?: string
  translation?: string
  reveal?: Reveal
  accent?: (typeof VIDEO_INKS)[number]
  badge?: boolean
  prompt?: string
  narration?: string
  x?: number
  y?: number
  scale?: number
  rotation?: number
  flipX?: boolean
  opacity?: number
  crop?: number
  fit?: 'cover' | 'contain'
  motion?: VideoMotion
  /** A split can start partway through a preset or a fade. */
  motionWindow?: { offset: number; duration: number }
  fadeInOffset?: number
  fadeOutOffset?: number
  strength?: number
  fadeIn?: number
  fadeOut?: number
  volume?: number
  muted?: boolean
  size?: number
  face?: (typeof VIDEO_FACES)[number]
  ink?: (typeof VIDEO_INKS)[number]
  stroke?: number
  align?: 'left' | 'center' | 'right'
  background?: boolean
}
export interface VideoProject {
  schemaVersion: 1
  ratio: VideoRatio
  fps: (typeof VIDEO_FPS)[number]
  assets: VideoAsset[]
  clips: VideoClip[]
  locked: VideoTrack[]
  /** Hidden visual tracks and muted audio tracks are omitted from both playback and export. */
  hidden?: VideoTrack[]
  lockedShots?: string[]
  markers?: number[]
}

export function emptyVideo(): VideoProject {
  return { schemaVersion: 1, ratio: '16:9', fps: 30, assets: [], clips: [], locked: [] }
}
export function videoSize(ratio: VideoRatio): { width: number; height: number } {
  const [width, height] = {
    '16:9': [1920, 1080],
    '9:16': [1080, 1920],
    '1:1': [1080, 1080],
    '3:4': [1080, 1440],
  }[ratio]
  return { width, height }
}
export function videoLength(project: VideoProject): number {
  return project.clips.reduce((n, c) => Math.max(n, c.start + c.duration), 0)
}
export function isSound(track: VideoTrack): boolean {
  return track === 'music' || track === 'voice' || track === 'sfx'
}
export function isText(track: VideoTrack): boolean {
  return track === 'title' || track === 'subtitle'
}
export function textDefaults(track: VideoTrack) {
  return track === 'subtitle' ? { size: 52, y: 36 } : { size: 92, y: 0 }
}
export function videoTime(frame: number, fps: number, withFrames = true): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = [Math.floor(frame / fps / 60), Math.floor(frame / fps) % 60].map(pad).join(':')
  return withFrames ? time + ':' + String(frame % fps).padStart(fps > 100 ? 3 : 2, '0') : time
}
export const VIDEO_KEY = /^[a-f0-9]{32}$/
export function embeddedVideoKind(path: string): VideoMedia | null {
  if (artifactPathProblem(path)) return null
  if (/^images\/[a-zA-Z0-9_.-]+\.(png|jpe?g|gif)$/i.test(path)) return 'image'
  if (/^media\/[a-zA-Z0-9_.-]+\.(wav|mp3|m4a|ogg)$/i.test(path)) return 'audio'
  if (/^media\/[a-zA-Z0-9_.-]+\.(mp4|webm)$/i.test(path)) return 'video'
  return null
}
const ID = /^[A-Za-z0-9_-]{1,80}$/
const validId = (x: unknown): x is string =>
  typeof x === 'string' && ID.test(x) && !Object.hasOwn(Object.prototype, x)
const int = (x: unknown, min: number, max: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max
const only = (x: Record<string, unknown>, keys: string[]) =>
  Object.keys(x).every((k) => keys.includes(k))
const ranges = {
  x: [-150, 150],
  y: [-150, 150],
  scale: [1, 500],
  rotation: [-360, 360],
  opacity: [0, 100],
  crop: [0, 49],
  strength: [0, 100],
  transitionFrames: [1, 600],
  transitionIntensity: [0, 100],
  fadeIn: [0, 3600],
  fadeOut: [0, 3600],
  volume: [0, 100],
  gain: [-24, 12],
  duck: [0, 100],
  recovery: [1, 600],
  bpm: [30, 300],
  beatOffset: [0, 5184000],
  size: [8, 300],
  stroke: [0, 16],
  trim: [0, 5184000],
  sourceDuration: [1, 5184000],
  start: [0, 5184000],
  duration: [1, 5184000],
} as const
const options: Record<string, readonly string[]> = {
  fit: ['contain', 'cover'],
  motion: VIDEO_MOTIONS,
  transition: TRANSITIONS,
  transitionEase: TRANSITION_EASES,
  transitionDirection: DIRECTIONS,
  face: VIDEO_FACES,
  ink: VIDEO_INKS,
  accent: VIDEO_INKS,
  reveal: REVEALS,
  align: ['left', 'center', 'right'],
}
function validPointFields(point: Record<string, unknown>) {
  return (
    (point.ease === undefined ||
      CURVES.some((e) => e === point.ease) ||
      (Array.isArray(point.ease) &&
        point.ease.length === 4 &&
        point.ease.every((x) => typeof x === 'number' && x >= 0 && x <= 1))) &&
    TRANSFORM_KEYS.every((k) => point[k] === undefined || validVideoField(k, point[k]))
  )
}

export function validVideoField(key: string, v: unknown): boolean {
  if (VISUAL_KEYS.some((field) => field === key)) return validVisualField(key, v)
  if (key === 'highlight') return typeof v === 'string' && v.length <= 160
  if (key === 'badge') return typeof v === 'boolean'
  if (key === 'volumePoints') {
    if (!Array.isArray(v) || v.length > MAX_KEYFRAMES) return false
    let last = -5184001
    for (const point of v) {
      if (
        !record(point) ||
        !only(point, ['frame', 'volume']) ||
        !int(point.frame, last + 1, 5184000) ||
        !int(point.volume, 0, 100)
      )
        return false
      last = point.frame
    }
    return true
  }
  if (key === 'keyframes') {
    if (!Array.isArray(v) || v.length > MAX_KEYFRAMES) return false
    let last = -5184001
    for (const point of v) {
      if (
        !record(point) ||
        !int(point.frame, last + 1, 5184000) ||
        !only(point, ['frame', 'ease', ...TRANSFORM_KEYS]) ||
        !TRANSFORM_KEYS.some((k) => point[k] !== undefined) ||
        !validPointFields(point)
      )
        return false
      last = point.frame
    }
    return true
  }
  if (key === 'scene') return isVideoScene(v)
  if (Object.hasOwn(ranges, key)) {
    const [min, max] = ranges[key as keyof typeof ranges]
    return int(v, min, max)
  }
  if (Object.hasOwn(options, key)) return typeof v === 'string' && options[key].includes(v)
  if (['muted', 'background', 'flipX', 'followEnd', 'loop', 'beats'].includes(key))
    return typeof v === 'boolean'
  return (
    ['text', 'translation', 'prompt', 'narration'].includes(key) &&
    typeof v === 'string' &&
    v.length <= 4000
  )
}
export interface ShotDraft {
  prompt: string
  narration: string
  seconds: number
  title?: string
}
export const MAX_VIDEO_OPERATIONS = 50
export type KeyframeOperation = { op: 'keyframe'; clip: string; frame: number } & (
  { set: Omit<VideoPoint, 'frame'> } | { moveTo: number } | { remove: true }
)
export type VideoOperation =
  | VisualOperation
  | { op: 'captions'; clip?: string; preset?: string; align?: boolean }
  | TemplateOperation
  | { op: 'preset'; preset: string; clip?: string }
  | { op: 'transition'; clip?: string; set: TransitionFields }
  | {
      op: 'sound'
      sound: string
      version?: number
      frame?: number
      clip?: string
      newId?: string
      volume?: number
    }
  | { op: 'soundCuts' }
  | { op: 'alignBeats'; clip: string }
  | KeyframeOperation
  | { op: 'scene'; clip: string; set: ScenePatch }
  | { op: 'set'; clip: string; set: Partial<VideoClip> }
  | { op: 'trim'; clip: string; edge: 'left' | 'right'; frame: number; ripple?: boolean }
  | { op: 'split'; clip: string; frame: number; newId?: string }
  | { op: 'delete'; clip: string; ripple?: boolean }
  | { op: 'duplicate'; clip: string; newId?: string }
  | { op: 'moveShot'; shot: string; index: number }
  | { op: 'replace'; clip: string; asset: string }
  | { op: 'insert'; clip: VideoClip }

export type VideoEdit = { id: string; version: number } & (
  | { clip: string; set: Partial<VideoClip> }
  | { shots: ShotDraft[] }
  | { operations: VideoOperation[] }
)
function validSet(value: unknown) {
  return (
    record(value) &&
    Object.keys(value).length > 0 &&
    Object.entries(value).every(([key, v]) => validVideoField(key, v))
  )
}
function validOperation(value: unknown): value is VideoOperation {
  if (!record(value)) return false
  if (value.op === 'effect' || value.op === 'filter' || value.op === 'animate')
    return validId(value.clip) && isVisualOperation(value)
  if (value.op === 'captions')
    return (
      only(value, ['op', 'clip', 'preset', 'align']) &&
      (value.clip === undefined || validId(value.clip)) &&
      (value.preset === undefined || validId(value.preset)) &&
      (value.align === undefined || typeof value.align === 'boolean')
    )
  if (value.op === 'sound')
    return (
      only(value, ['op', 'sound', 'version', 'frame', 'newId', 'volume', 'clip']) &&
      (!!findSound(value.sound) ||
        (typeof value.sound === 'string' && /^asset-[a-f0-9]{20}$/.test(value.sound))) &&
      (value.version === undefined || int(value.version, 1, 65535)) &&
      (value.clip === undefined ||
        (validId(value.clip) && value.frame === undefined && value.newId === undefined)) &&
      (value.newId === undefined || validId(value.newId)) &&
      (value.frame === undefined || int(value.frame, 0, 5184000)) &&
      (value.volume === undefined || int(value.volume, 0, 100))
    )
  if (value.op === 'soundCuts') return only(value, ['op'])
  if (value.op === 'alignBeats') return only(value, ['op', 'clip']) && validId(value.clip)
  if (value.op === 'transition')
    return (
      only(value, ['op', 'clip', 'set']) &&
      (value.clip === undefined || validId(value.clip)) &&
      record(value.set) &&
      only(value.set, [...TRANSITION_KEYS]) &&
      isTransition(value.set.transition) &&
      Object.entries(value.set).every(([key, v]) => validVideoField(key, v))
    )
  if (value.op === 'preset')
    return (
      only(value, ['op', 'clip', 'preset']) &&
      typeof value.preset === 'string' &&
      value.preset.length <= 80 &&
      (value.clip === undefined || validId(value.clip))
    )
  if (value.op === 'template') {
    if (!templateInput(value.template)) return false
    const fields = (...keys: string[]) => only(value, ['op', 'mode', 'template', ...keys])
    if (value.mode === 'fit') return fields() && value.template.slots === undefined
    if (value.mode === 'replace' || value.mode === 'overlay' || value.mode === 'customize')
      return fields('clip') && validId(value.clip)
    return (
      (value.mode === undefined || value.mode === 'insert') &&
      fields('frame', 'after') &&
      (value.frame === undefined
        ? value.after === undefined || validId(value.after)
        : value.after === undefined && int(value.frame, 0, 5184000))
    )
  }
  if (value.op === 'moveShot')
    return (
      only(value, ['op', 'shot', 'index']) &&
      validId(value.shot) &&
      int(value.index, 0, MAX_CLIPS - 1)
    )
  const clip = value.clip
  if (value.op === 'insert') {
    return (
      only(value, ['op', 'clip']) &&
      record(clip) &&
      validId(clip.id) &&
      TRACKS.some((t) => t === clip.track) &&
      int(clip.start, 0, 5184000) &&
      int(clip.duration, 1, 5184000) &&
      (clip.shot === undefined ? clip.track !== 'main' : validId(clip.shot)) &&
      (clip.asset === undefined || validId(clip.asset)) &&
      Object.entries(clip).every(
        ([key, v]) => ['id', 'track', 'shot', 'asset'].includes(key) || validVideoField(key, v),
      )
    )
  }
  if (!validId(clip)) return false
  const fields = (...keys: string[]) => only(value, ['op', 'clip', ...keys])
  const ripple = value.ripple === undefined || typeof value.ripple === 'boolean'
  const newId = value.newId === undefined || validId(value.newId)
  switch (value.op) {
    case 'keyframe': {
      if (!int(value.frame, 0, 5184000)) return false
      if ('moveTo' in value) return fields('frame', 'moveTo') && int(value.moveTo, 0, 5184000)
      if ('remove' in value) return fields('frame', 'remove') && value.remove === true
      const set = value.set
      return (
        fields('frame', 'set') &&
        record(set) &&
        only(set, ['ease', ...TRANSFORM_KEYS]) &&
        (set.ease !== undefined || TRANSFORM_KEYS.some((key) => set[key] !== undefined)) &&
        validPointFields(set)
      )
    }
    case 'set':
      return fields('set') && validSet(value.set)
    case 'scene':
      return fields('set') && isScenePatch(value.set) && Object.keys(value.set).length > 0
    case 'trim':
      return (
        fields('frame', 'edge', 'ripple') &&
        ripple &&
        (value.edge === 'left' || value.edge === 'right') &&
        int(value.frame, 0, 5184000)
      )
    case 'split':
      return fields('frame', 'newId') && newId && int(value.frame, 1, 5184000)
    case 'duplicate':
      return fields('newId') && newId
    case 'delete':
      return fields('ripple') && ripple
    case 'replace':
      return fields('asset') && validId(value.asset)
    default:
      return false
  }
}
export function isVideoEdit(value: unknown): value is VideoEdit {
  if (
    !record(value) ||
    typeof value.id !== 'string' ||
    !ARTIFACT_ID.test(value.id) ||
    !int(value.version, 1, Number.MAX_SAFE_INTEGER)
  )
    return false
  if (Array.isArray(value.operations)) {
    return (
      only(value, ['id', 'version', 'operations']) &&
      value.operations.length > 0 &&
      value.operations.length <= MAX_VIDEO_OPERATIONS &&
      value.operations.every(validOperation)
    )
  }
  if (Array.isArray(value.shots)) {
    return (
      only(value, ['id', 'version', 'shots']) &&
      value.shots.length > 0 &&
      value.shots.length <= 100 &&
      value.shots.every(
        (shot) =>
          record(shot) &&
          only(shot, ['prompt', 'narration', 'seconds', 'title']) &&
          typeof shot.prompt === 'string' &&
          shot.prompt.length <= 4000 &&
          typeof shot.narration === 'string' &&
          shot.narration.length <= 4000 &&
          (shot.title === undefined ||
            (typeof shot.title === 'string' && shot.title.length <= 4000)) &&
          typeof shot.seconds === 'number' &&
          shot.seconds >= 0.1 &&
          shot.seconds <= 600,
      )
    )
  }
  return only(value, ['id', 'version', 'clip', 'set']) && validId(value.clip) && validSet(value.set)
}

const MAX_CLIPS = 3000
function trackList(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= TRACKS.length &&
    new Set(value).size === value.length &&
    value.every((track) => TRACKS.includes(track))
  )
}
export function isTemplateStamp(value: unknown): value is TemplateStamp {
  return (
    record(value) &&
    only(value, ['id', 'version', 'slot', 'instance', 'resource']) &&
    (value.resource === undefined ||
      (record(value.resource) &&
        only(value.resource, ['id', 'version']) &&
        validId(value.resource.id) &&
        int(value.resource.version, 1, 65535))) &&
    validId(value.id) &&
    (value.instance === undefined || validId(value.instance)) &&
    int(value.version, 1, 65535) &&
    int(value.slot, 0, 15)
  )
}
// Timing retained by cuts is stored in the document and derived by editing operations.
function validStoredField(key: string, value: unknown, track: VideoTrack) {
  if (key === 'sound') return findSound(value)?.track === track
  if (key === 'group') return validId(value)
  if (key === 'template')
    return isTemplateStamp(value) && (!isSound(track) || (track === 'music' && !!value.instance))
  if (key === 'volumeOrigin') return int(value, -5184000, 5184000)
  if (key === 'keyframeOrigin') return !isSound(track) && int(value, -5184000, 5184000)
  if (key === 'motionWindow')
    return (
      !isSound(track) &&
      record(value) &&
      only(value, ['offset', 'duration']) &&
      int(value.offset, 0, 5184000) &&
      int(value.duration, 1, 5184000)
    )
  if (key === 'fadeInOffset' || key === 'fadeOutOffset') return int(value, 0, 3600)
  return validVideoField(key, value)
}
export function videoProblem(input: unknown): string | null {
  if (
    !record(input) ||
    input.schemaVersion !== 1 ||
    !only(input, [
      'schemaVersion',
      'fps',
      'ratio',
      'assets',
      'locked',
      'hidden',
      'lockedShots',
      'markers',
      'clips',
    ]) ||
    !VIDEO_RATIOS.some((x) => x === input.ratio) ||
    !VIDEO_FPS.some((x) => x === input.fps) ||
    !Array.isArray(input.clips) ||
    input.clips.length > MAX_CLIPS ||
    !Array.isArray(input.assets) ||
    input.assets.length > 1000 ||
    !trackList(input.locked) ||
    (input.hidden !== undefined && !trackList(input.hidden))
  )
    return 'Invalid video settings, assets, clips or track locks.'
  const assets = new Map<string, VideoAsset>()
  for (const a of input.assets) {
    if (
      !record(a) ||
      !only(a, ['id', 'name', 'kind', 'key', 'path', 'frames', 'receipt']) ||
      !validId(a.id) ||
      assets.has(a.id) ||
      typeof a.name !== 'string' ||
      !a.name.trim() ||
      a.name.length > 256 ||
      !['video', 'audio', 'image'].some((x) => x === a.kind) ||
      (a.key !== undefined
        ? typeof a.key !== 'string' || !VIDEO_KEY.test(a.key) || a.path !== undefined
        : typeof a.path !== 'string' || embeddedVideoKind(a.path) !== a.kind) ||
      (a.frames !== undefined && !int(a.frames, 1, 5184000)) ||
      (a.kind !== 'image' && a.frames === undefined) ||
      (a.receipt !== undefined && (typeof a.receipt !== 'string' || a.receipt.length > 180))
    )
      return 'Invalid media reference. Supply images under images/ or audio and video with frames under media/.'
    assets.set(a.id, a as unknown as VideoAsset)
  }
  const ids = new Set<string>()
  const shots = new Set<string>()
  const limit = 24 * 3600 * Number(input.fps)
  if (input.markers !== undefined) {
    if (
      !Array.isArray(input.markers) ||
      input.markers.length > MAX_CLIPS ||
      input.markers.some(
        (n, index, items) => !int(n, 0, limit - 1) || (index > 0 && n <= items[index - 1]),
      )
    )
      return 'Use unique, increasing timeline marker frames.'
  }
  for (const c of input.clips) {
    if (
      !record(c) ||
      !validId(c.id) ||
      ids.has(c.id) ||
      !TRACKS.some((t) => t === c.track) ||
      !int(c.start, 0, limit) ||
      !int(c.duration, 1, limit - c.start) ||
      (c.shot !== undefined && !validId(c.shot)) ||
      (c.track === 'main' && !validId(c.shot))
    )
      return 'Invalid clip identity, track, shot or frame interval.'
    ids.add(c.id)
    if (c.track === 'main') shots.add(String(c.shot))
    const track = c.track as VideoTrack
    const asset = validId(c.asset) ? assets.get(c.asset) : undefined
    if (isSound(track) && VISUAL_KEYS.some((key) => c[key] !== undefined))
      return 'Animation, effects and grading need a visual clip.'
    if (
      !isText(track) &&
      ['translation', 'reveal', 'accent', 'highlight', 'badge'].some((key) => c[key] !== undefined)
    )
      return 'Text styling needs a title or subtitle.'
    if (c.keyframes !== undefined && isSound(track)) return 'Keyframes require a visual clip.'
    if (track !== 'main' && TRANSITION_KEYS.some((key) => c[key] !== undefined))
      return 'Transitions require a main clip.'
    if (
      track !== 'music' &&
      ['followEnd', 'duck', 'recovery', 'beats', 'bpm', 'beatOffset'].some(
        (k) => c[k] !== undefined,
      )
    )
      return 'Only music supports beat, ducking and follow-end settings.'
    const sound = findSound(c.sound)
    const soundLength = sound ? soundFrames(sound, Number(input.fps)) : undefined
    if (
      c.sound !== undefined &&
      (!sound || sound.track !== track || c.asset !== undefined || c.sourceDuration !== undefined)
    )
      return 'Use a built-in sound on its matching track without another source.'
    if (c.loop !== undefined && !isSound(track)) return 'Only audio clips can loop.'
    if (
      (c.volumePoints !== undefined || c.gain !== undefined || c.volumeOrigin !== undefined) &&
      !isSound(track) &&
      asset?.kind !== 'video'
    )
      return 'Volume automation needs audio.'
    if (c.scene !== undefined && (asset || isText(track) || isSound(track)))
      return 'A scene needs a main or overlay clip without a media asset.'
    if (c.flipX === true && (isText(track) || isSound(track)))
      return 'Only visual media clips can be mirrored.'
    if (
      (c.asset !== undefined && !asset) ||
      (isText(track) && asset) ||
      (isSound(track) && !sound && (!asset || asset.kind === 'image')) ||
      (!isSound(track) && asset?.kind === 'audio')
    )
      return 'Media does not match the track.'
    for (const [k, v] of Object.entries(c)) {
      if (
        v !== undefined &&
        !['id', 'shot', 'track', 'asset'].includes(k) &&
        !validStoredField(k, v, track)
      )
        return 'Invalid video clip property: ' + k
    }
    const sourceDuration = Number(c.sourceDuration ?? c.duration)
    if (
      c.sourceDuration !== undefined &&
      (!asset?.frames ||
        asset.kind === 'image' ||
        sourceDuration < c.duration / 4 ||
        sourceDuration > c.duration * 4)
    )
      return 'Source duration requires audio or video at a speed between 0.25x and 4x.'
    const frames = soundLength ?? asset?.frames
    if (frames !== undefined && !c.loop && Number(c.trim ?? 0) + sourceDuration > frames)
      return 'Clip extends beyond its source.'
  }
  if (input.clips.some((c) => c.shot && !shots.has(c.shot)))
    return 'Clip refers to an unknown shot.'
  const locked = input.lockedShots
  if (
    locked !== undefined &&
    (!Array.isArray(locked) ||
      locked.length > shots.size ||
      new Set(locked).size !== locked.length ||
      locked.some((id) => !shots.has(id)))
  )
    return 'Unknown or duplicate shot lock.'
  return null
}
export function parseVideo(source: string): VideoProject {
  if (source.length > 5 * 1024 * 1024) throw new Error('Video document is too large.')
  const value: unknown = JSON.parse(source)
  const problem = videoProblem(value)
  if (problem) throw new Error(problem)
  return value as VideoProject
}

/** Unlocking is a separate edit. A stale or combined write cannot bypass a lock. */
export function changesLockedTrack(before: VideoProject, after: VideoProject): boolean {
  if (!before.locked.length && !before.lockedShots?.length) return false
  const shots = new Set(before.lockedShots)
  const protectedTracks = new Set(before.locked)
  for (const clip of before.clips) {
    if (clip.shot && shots.has(clip.shot)) protectedTracks.add(clip.track)
  }
  for (const track of protectedTracks) {
    if (!!before.hidden?.includes(track) !== !!after.hidden?.includes(track)) return true
  }
  const content = (p: VideoProject) => {
    const clips = p.clips.filter(
      (c) => before.locked.includes(c.track) || (c.shot && shots.has(c.shot)),
    )
    const used = new Set(clips.map((c) => c.asset))
    return JSON.stringify([p.fps, clips, p.assets.filter((a) => used.has(a.id))])
  }
  return content(before) !== content(after)
}

export function clipLocked(p: VideoProject, clip: VideoClip) {
  return p.locked.includes(clip.track) || !!(clip.shot && p.lockedShots?.includes(clip.shot))
}
