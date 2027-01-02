import type { ExportQuality, VideoExport } from './video/export'
import type { VideoMedia } from './video'
import type { VideoResource, ResourceEvent, ResourceRef, ResourceFile } from './video/catalog'

export type ResourceCatalog = {
  resources: VideoResource[]
  source: 'online' | 'cached' | 'bundled' | 'unavailable'
  memberUntil?: number
}
export type VideoCatalogRequest =
  | { action: 'list' }
  | { action: 'attach'; id: string; ref: ResourceRef }
  | { action: 'use'; ref: ResourceRef }
export type VideoCatalogResult = ResourceCatalog | { key: string } | null

export interface LibraryItem {
  key: string
  name: string
  kind: VideoMedia
  receipt?: string
}
export interface VideoSource extends LibraryItem {
  url: string
}
export interface VideoJob {
  status: 'running' | 'done' | 'failed' | 'cancelled'
  progress: number
  remainingSeconds?: number
  version: number
  message?: string
}
export interface MediaPreview {
  poster?: string
  proxy?: string
  suggestProxy?: boolean
  peaks: number[]
  stills?: string[]
}
export type ProxyAction = 'half' | 'quarter' | 'clear'
interface PreviewTarget {
  version: number
  asset: string
  proxy?: ProxyAction
}
export function isPreviewTarget(value: unknown): value is PreviewTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { version, asset, proxy } = value as Partial<PreviewTarget>
  return (
    Object.keys(value).every((k) => ['asset', 'version', 'proxy'].includes(k)) &&
    typeof version === 'number' &&
    Number.isSafeInteger(version) &&
    version > 0 &&
    typeof asset === 'string' &&
    /^[a-zA-Z0-9_-]{1,80}$/.test(asset) &&
    (proxy === undefined || proxy === 'half' || proxy === 'quarter' || proxy === 'clear')
  )
}
export interface VideoInvokes {
  'video:catalog': { args: [refresh: boolean]; result: ResourceCatalog }
  'video:resource': { args: [ref: ResourceRef, slot: ResourceFile]; result: string }
  'video:attach': { args: [id: string, ref: ResourceRef]; result: VideoSource }
  'video:usage': { args: [ref: ResourceRef, event: ResourceEvent]; result: void }
  'video:drop': { args: [id: string, paths: string[]]; result: VideoSource[] }
  'video:relink': { args: [id: string, key: string]; result: VideoSource | null }
  'video:preview': {
    args: [id: string, target: string | PreviewTarget]
    result: MediaPreview
  }
  'video:cover': { args: [id: string, version: number]; result: string | null }
  'video:poster': { args: [id: string, key: string]; result: string | null }
  'video:pick': { args: [id: string]; result: VideoSource[] }
  'video:library': { args: [id: string]; result: LibraryItem[] }
  'video:levels': {
    args: [id: string, version: number, clip: string]
    result: { lufs: number; peak: number } | null
  }
  'video:sound': { args: [sound: string]; result: string }
  'video:reuse': { args: [id: string, key: string]; result: VideoSource }
  'video:sources': { args: [id: string, version: number]; result: Record<string, string> }
  'video:render': {
    args: [id: string, version: number, options: ExportQuality | VideoExport]
    result: VideoJob | null
  }
  'video:job': { args: [id: string, cancel: boolean]; result: VideoJob | null }
}
export type VideoApi = {
  [
    K in Exclude<keyof VideoInvokes, 'video:drop'> as K extends `video:${infer Name}` ? Name : never
  ]: (...args: VideoInvokes[K]['args']) => Promise<VideoInvokes[K]['result']>
}
export type GenerateVideoMedia = { id: string; version: number; clip: string } & (
  | { kind: 'image'; model: string; price: number | null; provider?: undefined }
  | { kind: 'image' | 'voice'; model: string; provider: string; updatedAt: number; voice?: string }
  | { kind: 'voice'; voice: 'stella' | 'tide'; provider?: undefined }
)
export interface VideoProvider {
  id: string
  name: string
  origin: string
  updatedAt: number
  local: boolean
}
export type VideoModels = {
  transcription: boolean
  providers: VideoProvider[]
  images: { id: string; price: number | null }[]
  speech: boolean
}
