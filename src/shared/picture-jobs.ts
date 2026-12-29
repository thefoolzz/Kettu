import type { ImageModel } from './generated-image'

export type ReferenceRole = 'subject' | 'style' | 'composition' | 'palette'
export interface FrameSource {
  id: string
  frame: string
  version: number
  hash: string
}
export interface PictureInput {
  source: FrameSource
  role: 'target' | ReferenceRole
  mask?: ArrayBuffer
  padded?: ArrayBuffer
  guides?: ArrayBuffer[]
  hint?: string
}
export interface PictureOptions {
  prompt: string
  model: string
  modelVersion: number
  transparent?: boolean
  quality: string
  size: string
  count: 1 | 2 | 4
}
export type PictureCommand = { sessionId: string } & (
  | { op: 'list' }
  | ({ op: 'start'; request: string; inputs: PictureInput[]; combine: boolean } & PictureOptions)
  | ({ op: 'repeat'; request: string; job: string } & PictureOptions)
  | { op: 'stop' | 'receipt'; job: string }
  | { op: 'read'; job: string; part: 'image' | 'mask' | 'padded' }
  | { op: 'link'; job: string; source: FrameSource }
)
export interface PictureJob extends PictureOptions {
  job: string
  request: string
  group: string
  slot: number
  started: number
  state: 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'uncertain'
  inputs: { source: FrameSource; role: PictureInput['role']; hint?: string; guides: number }[]
  target?: FrameSource
  linked?: FrameSource
  masked: boolean
  padded: boolean
  receipt?: string
  charged?: number
  error?: string
  width?: number
  height?: number
}
export interface PictureStatus {
  models: ImageModel[]
  jobs: PictureJob[]
  data?: ArrayBuffer
}
export const pendingPicture = (job: PictureJob) => job.state === 'queued' || job.state === 'running'
