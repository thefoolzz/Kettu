import type { ArtifactTypeName } from './artifact-types'
import type { ShareAccess } from './sharing'

export const CLOUD_TYPES = [
  'article',
  'document',
  'slides',
] as const satisfies readonly ArtifactTypeName[]
export type CloudType = (typeof CLOUD_TYPES)[number]
export type LinkAccess = Exclude<ShareAccess, 'private'>
export const SNAPSHOT_ENTRY = 'snapshot.json'
export const SNAPSHOT_VIEWER = 1
export const CLOUD_PROTOCOL = '2'
export const CLOUD_ASSET = /^images\/[1-9]\d{0,2}\.(png|jpg|webp|gif)$/
export const CLOUD_ID = /^[0-9a-f]{32}$/
export const CLOUD_LINK = /^[a-z2-7]{10}$/
export const CLOUD_DIGEST = /^[0-9a-f]{64}$/

export interface CloudFile {
  path: string
  bytes: number
  digest: string
}
export interface CloudManifest {
  source: string
  version: number
  type: CloudType
  viewer: number
  files: CloudFile[]
  work?: string
  expected?: string
}
export interface CloudLink {
  title: string
  id: string
  url: string
  access: LinkAccess
  revision: string
  version: number
  generation: number
  publishId: string
  createdAt: number
  bytes: number
}
export interface CloudWork {
  id: string
  source: string
  title: string
  type: CloudType
  revision: string
  version: number
  bytes: number
  updated: number
  link: CloudLink | null
}
export interface WorkLibrary {
  works: CloudWork[]
  usage: { bytes: number; limit: number }
  sharing: boolean
  codeOnly: boolean
  uploadsPaused: boolean
  origin: string
}
export const BLOCK_KINDS = [
  'p',
  'heading',
  'quote',
  'code',
  'item',
  'divider',
  'image',
  'slide',
] as const
export type SnapshotBlock =
  | { kind: 'image'; path: string; text: string }
  | { kind: Exclude<(typeof BLOCK_KINDS)[number], 'image'>; text: string }
export interface WorkSnapshot {
  title: string
  blocks: SnapshotBlock[]
}

export interface WorkSource {
  id: string
  version: number
  source: string
  work: string | null
  expected: string | null
}
export type WorkRequest =
  | { action: 'list'; id?: string }
  | ({ action: 'save' } & WorkSource)
  | ({
      action: 'share'
      target: { code: string } | { link: string; generation: number }
    } & WorkSource)
  | { action: 'open' | 'delete'; work: string; revision: string }
  | { action: 'publish'; work: string; revision: string; access: LinkAccess; code?: string }
  | { action: 'update'; link: string; revision: string; generation: number }
  | { action: 'access'; link: string; generation: number; access: LinkAccess; code?: string }
  | { action: 'stop'; link: string }
export type WorkResult =
  { library: WorkLibrary; source?: string } | { url: string } | { error: string }
