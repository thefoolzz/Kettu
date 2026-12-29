import type { MEDIA_PLATFORMS, MediaReceipt, PublishingPlatform } from '@shared/media-publishing'
import type { MediaPost } from '../source'
import type { CreatorSite } from '../validation'

/** Adapters get no Electron session, filesystem, or arbitrary script execution. */
export interface EditorPage {
  readonly url: string
  load(url: string): Promise<void>
  openNewEditor(): Promise<void>
  edit(operation: 'cover' | 'receipt' | 'manualSave', data?: number): Promise<unknown>
}

interface Submission<R extends MediaReceipt> {
  // 'pending' keeps watching the same editor; null means it can no longer prove this write.
  reconcile(page: EditorPage): Promise<R | 'pending' | null>
}

interface Draft extends Submission<Extract<MediaReceipt, { result: 'draft_saved' }>> {
  setCover(page: EditorPage, post: MediaPost): Promise<boolean>
  observeManualSave(page: EditorPage): Promise<boolean>
}

export interface AccountAdapter extends CreatorSite {
  history?: string
  getIdentity: string
}

export interface MediaPlatformAdapter extends AccountAdapter {
  editor: string
  isEditor(url: string): boolean
  prepare(page: EditorPage): Promise<void>
  validate(post: MediaPost): boolean
  saveDraft?: Draft
  publish?: Submission<Extract<MediaReceipt, { result: 'submitted' }>>
}

type Actions<P extends PublishingPlatform> = (typeof MEDIA_PLATFORMS)[P]['actions'][number]

// Adding a public action to the catalog requires a matching implementation, and vice versa.
export type AdapterFor<P extends PublishingPlatform> = MediaPlatformAdapter & {
  platform: P
} & ('save_draft' extends Actions<P> ? { saveDraft: Draft } : { saveDraft?: never }) &
  ('publish' extends Actions<P>
    ? { publish: NonNullable<MediaPlatformAdapter['publish']> }
    : { publish?: never })
