import type { VideoMedia } from './video'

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
  version: number
  message?: string
}
export interface MediaPreview {
  poster?: string
  proxy?: string
  peaks: number[]
  stills?: string[]
}
export interface VideoInvokes {
  'video:drop': { args: [id: string, paths: string[]]; result: VideoSource[] }
  'video:relink': { args: [id: string, key: string]; result: VideoSource | null }
  'video:preview': {
    args: [id: string, target: string | { version: number; asset: string }]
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
    args: [id: string, version: number, quality: 'high' | 'standard']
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
  providers: VideoProvider[]
  images: { id: string; price: number | null }[]
  speech: boolean
}
