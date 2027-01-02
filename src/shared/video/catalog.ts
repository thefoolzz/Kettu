import { validVideoField } from '../video'
import { findSound } from './audio-catalog'
import { findTemplate, slotScene, type TemplateLocale } from './template-catalog'
import {
  object,
  onlyKeys,
  templateFrames,
  templateInput,
  withSlotDefaults,
  type TemplateInput,
  type TemplateOperation,
} from './template-input'
import {
  isTransition,
  TRANSITION_KEYS,
  type TransitionFields,
  type TransitionKind,
} from './transition-catalog'
import {
  isAnimation,
  isEffect,
  isGrade,
  PHASES,
  type Animation,
  type Grade,
  type Phase,
  type VideoEffect,
} from './visual-catalog'

export const RESOURCE_KINDS = [
  'film',
  'scene',
  'effect',
  'animation',
  'filter',
  'transition',
  'music',
  'sfx',
] as const
export const COLLECTIONS = ['standard', 'featured', 'popular', 'new', 'seasonal'] as const
export const RESOURCE_FILES = ['cover', 'preview', 'audio'] as const
export const RESOURCE_MIME = {
  cover: ['image/jpeg', 'image/png', 'image/webp'],
  preview: ['video/mp4', 'video/webm'],
  audio: ['audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'audio/flac'],
} as const
export const RESOURCE_LIMIT = {
  cover: 4 * 1024 * 1024,
  preview: 32 * 1024 * 1024,
  audio: 32 * 1024 * 1024,
}
export type ResourceKind = (typeof RESOURCE_KINDS)[number]
export type ResourceFile = (typeof RESOURCE_FILES)[number]
export type ResourceEvent = 'use' | 'favorite'
export interface ResourceRef {
  kind: ResourceKind
  id: string
  version: number
}
export interface ResourceBlob {
  id: string
  digest: string
  bytes: number
  mime: (typeof RESOURCE_MIME)[ResourceFile][number]
  bundled?: true
}
export function resourceExtension(mime: ResourceBlob['mime']) {
  if (mime === 'audio/mpeg') return 'mp3'
  if (mime === 'audio/mp4') return 'm4a'
  return mime.split('/')[1]
}
interface ResourceInfo extends ResourceRef {
  name: string
  nameZh: string
  category: string
  collection: (typeof COLLECTIONS)[number]
  tags: string[]
  rank: number
  premium: boolean
  rights: string
  files: Partial<Record<ResourceFile, ResourceBlob>>
}
export type TemplateResource = ResourceInfo & {
  kind: 'film' | 'scene'
  params: TemplateInput
}
export type SoundResource = ResourceInfo & {
  kind: 'music' | 'sfx'
  params: { seconds: number; bpm?: number; mood?: string }
}
export type TransitionResource = ResourceInfo & {
  kind: 'transition'
  params: TransitionFields & { transition: TransitionKind }
}
export type VideoResource =
  | TemplateResource
  | SoundResource
  | TransitionResource
  | (ResourceInfo & { kind: 'filter'; params: Grade })
  | (ResourceInfo & { kind: 'effect'; params: VideoEffect })
  | (ResourceInfo & { kind: 'animation'; params: { phase: Phase; animation: Animation } })

export interface VideoListing {
  item: VideoResource
  revision: number
  published: number | null
  uses: number
  favorites: number
  downloads: number
  actor: string
  created: number
}
export type VideoCatalog = { resources: VideoResource[]; memberUntil: number }
export const resourceRef = ({ kind, id, version }: ResourceRef): ResourceRef => ({
  kind,
  id,
  version,
})
export const sameResource = (a: ResourceRef, b: ResourceRef) =>
  a.kind === b.kind && a.id === b.id && a.version === b.version
export const resourceName = (item: Pick<VideoResource, 'name' | 'nameZh'>, locale: string) =>
  locale.startsWith('zh') && item.nameZh ? item.nameZh : item.name
export function isTemplateResource(item: VideoResource): item is TemplateResource {
  return item.kind === 'film' || item.kind === 'scene'
}
export function isSoundResource(item: VideoResource): item is SoundResource {
  return item.kind === 'music' || item.kind === 'sfx'
}
export function bundledSound(item: SoundResource) {
  if (item.files.audio && !item.files.audio.bundled) return
  const sound = findSound(item.id)
  if (sound?.track === item.kind) return sound
}
export function catalogSound(catalog: VideoResource[], id: unknown, version?: number) {
  return catalog.find(
    (item): item is SoundResource =>
      isSoundResource(item) &&
      item.id === id &&
      (version === undefined || item.version === version),
  )
}
export function catalogTemplate(catalog: VideoResource[], id: unknown, version?: number) {
  return catalog.find(
    (item): item is TemplateResource =>
      isTemplateResource(item) &&
      item.id === id &&
      (version === undefined || item.version === version),
  )
}
export function templateLayout(resource: TemplateResource, fps: number) {
  const item = findTemplate(resource.params.id)!
  const frames = templateFrames(item, resource.params, fps)
  const slots = item.slots.map((slot, i) => ({
    ...slot,
    seconds: frames ? frames[i] / fps : slot.seconds,
  }))
  return { ...item, slots, fps, resource }
}
export function resourceScene(resource: TemplateResource, index: number, locale: TemplateLocale) {
  const base = slotScene(findTemplate(resource.params.id)!, index, locale)
  const scene = { ...base, palette: resource.params.palette ?? base.palette }
  return withSlotDefaults(scene, resource.params.slots?.[index] ?? {})!.scene
}
export function templateMusic(resource: TemplateResource, catalog: VideoResource[]) {
  const base = findTemplate(resource.params.id)
  if (base?.kind !== 'film' || resource.params.music === null) return
  const id = resource.params.music ?? base.music
  const song = catalogSound(catalog, id)
  if (song && bundledSound(song)) return id
}

/** Only new material inherits defaults. Customizing an instance always starts with its saved fields. */
export function templatePreset(
  resource: TemplateResource,
  input: TemplateInput,
  mode: TemplateOperation['mode'] = 'insert',
): TemplateInput {
  const defaults = resource.params
  const item = findTemplate(defaults.id)!
  const target = { ...input, id: item.id, version: item.version }
  if (mode === 'customize') return target
  if (mode === 'fit') return { palette: defaults.palette, ...target }
  const count = Math.max(defaults.slots?.length ?? 0, input.slots?.length ?? 0)
  const slots = Array.from({ length: count }, (_, index) => {
    const base = { ...defaults.slots?.[index] }
    if (mode === 'overlay' || mode === 'replace') {
      delete base.seconds
      delete base.narration
      delete base.prompt
    }
    const override = input.slots?.[index]
    return {
      ...base,
      ...override,
      ...(override?.visual && { visual: { ...base.visual, ...override.visual } }),
    }
  })
  return { ...defaults, ...target, slots }
}
export function isResourceFile(value: unknown): value is ResourceFile {
  return RESOURCE_FILES.some((slot) => slot === value)
}
export function resourceQuery(ref: ResourceRef, slot?: ResourceFile) {
  return (
    'kind=' + ref.kind + '&id=' + ref.id + '&version=' + ref.version + (slot ? '&file=' + slot : '')
  )
}
const integer = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const text = (value: unknown, max: number) =>
  typeof value === 'string' && value.length <= max && !value.includes('\0')
function identity(value: Record<string, unknown>) {
  return (
    RESOURCE_KINDS.some((kind) => kind === value.kind) &&
    typeof value.id === 'string' &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(value.id) &&
    integer(value.version, 1, 65535)
  )
}
export function isResourceRef(value: unknown): value is ResourceRef {
  return object(value) && onlyKeys(value, 'kind', 'id', 'version') && identity(value)
}
export function isResourceBlob(slot: ResourceFile, blob: unknown): blob is ResourceBlob {
  return (
    object(blob) &&
    onlyKeys(blob, 'id', 'digest', 'mime', 'bytes', 'bundled') &&
    typeof blob.id === 'string' &&
    /^[a-f0-9]{32}$/.test(blob.id) &&
    typeof blob.digest === 'string' &&
    /^[a-f0-9]{64}$/.test(blob.digest) &&
    (blob.bundled === undefined || (slot === 'audio' && blob.bundled === true)) &&
    integer(blob.bytes, 1, RESOURCE_LIMIT[slot]) &&
    RESOURCE_MIME[slot].some((type) => type === blob.mime)
  )
}

// Only data for the desktop's known renderers can cross the catalog boundary.
export function validResourceParams(kind: unknown, params: unknown) {
  if (!object(params)) return false
  switch (kind) {
    case 'music':
    case 'sfx':
      return (
        onlyKeys(params, 'seconds', 'bpm', 'mood') &&
        typeof params.seconds === 'number' &&
        params.seconds > 0 &&
        params.seconds <= 3600 &&
        (params.bpm === undefined || (kind === 'music' && integer(params.bpm, 30, 300))) &&
        (params.mood === undefined || text(params.mood, 60))
      )
    case 'effect':
      return isEffect(params)
    case 'animation':
      return (
        onlyKeys(params, 'phase', 'animation') &&
        PHASES.some((p) => p === params.phase && isAnimation(p, params.animation))
      )
    case 'filter':
      return isGrade(params) && Object.keys(params).length > 0
    case 'transition':
      return (
        onlyKeys(params, ...TRANSITION_KEYS) &&
        isTransition(params.transition) &&
        params.transition !== 'none' &&
        Object.entries(params).every(([k, v]) => validVideoField(k, v))
      )
    case 'film':
    case 'scene': {
      if (!templateInput(params) || params.slots?.some((slot) => slot.asset !== undefined))
        return false
      const base = findTemplate(params.id)
      if (base?.kind !== kind || (params.version !== undefined && params.version !== base.version))
        return false
      if (
        kind === 'scene' &&
        [params.music, params.soundCuts, params.captions, params.totalSeconds].some(
          (v) => v !== undefined,
        )
      )
        return false
      if ((params.slots?.length ?? 0) > base.slots.length || !templateFrames(base, params, 24))
        return false
      return base.slots.every(
        (_, i) =>
          !!withSlotDefaults(slotScene(base, i, params.locale ?? 'en'), params.slots?.[i] ?? {}),
      )
    }
    default:
      return false
  }
}
export function isVideoResource(value: unknown): value is VideoResource {
  if (
    !object(value) ||
    !identity(value) ||
    !onlyKeys(
      value,
      'kind',
      'id',
      'version',
      'name',
      'nameZh',
      'category',
      'collection',
      'tags',
      'rank',
      'premium',
      'rights',
      'files',
      'params',
    )
  )
    return false
  if (
    !text(value.name, 100) ||
    !(value.name as string).trim() ||
    !text(value.nameZh, 100) ||
    !text(value.category, 60) ||
    !(value.category as string).trim() ||
    !text(value.rights, 500) ||
    !COLLECTIONS.some((c) => c === value.collection) ||
    typeof value.premium !== 'boolean' ||
    !integer(value.rank, -99999, 99999) ||
    !Array.isArray(value.tags) ||
    value.tags.length > 32 ||
    !value.tags.every((tag) => text(tag, 80)) ||
    !validResourceParams(value.kind, value.params)
  )
    return false
  const audio = value.kind === 'music' || value.kind === 'sfx'
  return (
    object(value.files) &&
    (audio ? !!value.files.audio && !!(value.rights as string).trim() : !value.files.audio) &&
    (!object(value.files.audio) ||
      !value.files.audio.bundled ||
      findSound(value.id)?.track === value.kind) &&
    Object.entries(value.files).every(
      ([slot, blob]) => isResourceFile(slot) && isResourceBlob(slot, blob),
    )
  )
}
export function isVideoCatalog(value: unknown): value is VideoCatalog {
  if (
    !object(value) ||
    !onlyKeys(value, 'resources', 'memberUntil') ||
    !integer(value.memberUntil, 0, Number.MAX_SAFE_INTEGER)
  )
    return false
  const list = value.resources
  if (!Array.isArray(list) || !list.every(isVideoResource)) return false
  return new Set(list.map((item) => item.kind + ':' + item.id)).size === list.length
}
