import { createContext, useContext } from 'react'
import type { VideoAsset, VideoClip, VideoProject } from '@shared/video'
import type { Transport } from './state/transport'
import type { ClipSet } from './state/clip-selection'
import type { TemplateAction } from './reference'
export interface Workspace {
  id: string
  doc: VideoProject
  selected?: VideoClip
  clips: ClipSet
  sources: Record<string, string>
  posters: Record<string, string>
  stills: Record<string, string[]>
  peaks: Record<string, number[]>
  play: Transport
  apply: (doc: VideoProject, select?: string, group?: string) => boolean
  select: (clip?: VideoClip, keepFrame?: boolean) => void
  change: (fields: Partial<VideoClip>, group?: string) => void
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
