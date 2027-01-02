import { create } from 'zustand'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'

export type PictureMode = 'select' | 'draw' | 'crop' | 'history' | 'relight' | 'keyOut' | 'upscale'

/** What the media viewer opens on, and whose items it steps through. */
export interface ViewerRequest {
  /** The session whose thread's items it holds; null in New session. */
  sessionId: string | null
  /** The session's folder, which grants its files and holds those Show in Files opens. */
  projectPath: string | null
  /** The composer draft whose images follow the thread's. */
  draft: string | null
  item: ViewerItem
  /** A standalone gallery in display order, including the item to open. */
  items?: readonly ViewerItem[]
  multiple?: boolean
  reference?: ViewerItem
  references?: (ViewerItem & { role: import('@shared/picture-jobs').ReferenceRole })[]
  edit?: PictureMode
  /** The item's place, which the item grows from; focus returns to what had it before. */
  from: HTMLElement | null
  /** 'media' uses the dark lightbox scrim; 'canvas' uses a frameless theme-matched vector canvas. */
  surface?: 'media' | 'canvas'
  /** Soft paper backdrop behind dark-stroke SVGs when opened in dark-mode canvas surface. */
  paper?: boolean
}

interface ViewerStore {
  request: ViewerRequest | null
  /** Asked to close: the item goes back to its place before the viewer goes. */
  closing: boolean
  startedEditing: boolean
  editing: PictureMode | null
}

export const useViewerStore = create<ViewerStore>()(() => ({
  request: null,
  closing: false,
  startedEditing: false,
  editing: null,
}))

export function editPicture(editing: PictureMode | null): void {
  useViewerStore.setState({ editing, startedEditing: true })
}

export function openViewer(request: ViewerRequest): void {
  useViewerStore.setState({
    request,
    closing: false,
    startedEditing: !!request.edit,
    editing: request.edit ?? null,
  })
}

export function closeViewer(): void {
  if (useViewerStore.getState().request) useViewerStore.setState({ closing: true })
}

/** Once the closing motion has ended. */
export function closedViewer(): void {
  useViewerStore.setState({ request: null, closing: false, startedEditing: false, editing: null })
}
