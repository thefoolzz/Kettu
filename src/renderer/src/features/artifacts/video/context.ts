import { createContext, useContext } from 'react'
import type { VideoAsset, VideoClip, VideoProject } from '@shared/video'
import { clamp } from '@shared/video/timing'
import type { Transport, createTimelineView } from './state/transport'
import type { ClipSet } from './state/clip-selection'
import type { TemplateAction } from './reference'
import type { useVideoCatalog } from './state/use-video-catalog'
export function filmstripFrame(asset: VideoAsset, samples: string[] | undefined, frame: number) {
  if (!asset.frames || !samples?.length) return undefined
  const index = Math.floor((frame / asset.frames) * samples.length)
  return samples[clamp(index, 0, samples.length - 1)]
}

export interface Workspace extends ReturnType<typeof useVideoCatalog> {
  id: string
  version: number
  timelineView: ReturnType<typeof createTimelineView>
  doc: VideoProject
  selected?: VideoClip
  clips: ClipSet
  sources: Record<string, string>
  rememberSources: (map: Record<string, string>) => void
  posters: Record<string, string>
  stills: Record<string, string[]>
  peaks: Record<string, number[]>
  play: Transport
  apply: (doc: VideoProject, select?: string, group?: string) => boolean
  select: (clip?: VideoClip, keepFrame?: boolean) => void
  change: (fields: Partial<VideoClip>, group?: string) => void
  transcribe?: (clip: VideoClip) => Promise<void>
  normalize?: (clip: VideoClip) => Promise<void>
  importMedia: () => void
  media: () => void
  reference: (frame?: number, clip?: VideoClip) => void
  referenceTemplate: (
    operation: TemplateAction,
    intent?: 'browse' | 'sync' | 'chat',
    focusedSlot?: number,
  ) => void
  clearTemplate: () => void
  inspectVisual: (clip: string, tab: 'content' | 'motion' | 'effects' | 'grade') => void
  compare: (clip?: string) => void
  inspectTransition: (clip: string) => void
  generate: (clip: VideoClip, kind: 'image' | 'voice') => void
  placeAsset: (
    a: VideoAsset,
    track: 'main' | 'overlay' | 'music' | 'voice' | 'sfx' | 'replace',
    frame?: number,
  ) => void
}
export const WorkspaceContext = createContext<Workspace | null>(null)
export const useWorkspace = () => useContext(WorkspaceContext)!
