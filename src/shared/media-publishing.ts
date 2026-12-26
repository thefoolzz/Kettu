import type { ArticleChannelName } from './article'

export type MediaExecutor = 'local' | 'cloud'
export type MediaAction = 'save_draft' | 'fill_editor' | 'publish'
interface MediaPlatformCapabilities {
  format: 'article' | 'image_text'
  // The first choice is the default. Public posting must always be an explicit choice.
  actions: readonly [Exclude<MediaAction, 'publish'>, ...MediaAction[]]
}

export const MEDIA_PLATFORMS = {
  wechat: { format: 'article', actions: ['save_draft'] },
  xiaohongshu: { format: 'image_text', actions: ['fill_editor', 'publish'] },
  douyin: { format: 'image_text', actions: ['fill_editor'] },
} as const satisfies Record<ArticleChannelName, MediaPlatformCapabilities>

export function mediaActions(platform: ArticleChannelName): MediaPlatformCapabilities['actions'] {
  return MEDIA_PLATFORMS[platform].actions
}

export type MediaReceipt = { result: 'draft_saved'; draftId: string } | { result: 'submitted' }

export type MediaFailure = {
  result:
    'expired' | 'unavailable' | 'editor_failed' | 'invalid_content' | 'fill_failed' | 'cover_failed'
}

export interface MediaAccount {
  id: string
  platform: ArticleChannelName
  name: string
  /** A local PNG thumbnail. Remote URLs stay in the creator window. */
  avatar: string | null
  status: 'connected' | 'expired'
}

export type MediaLogin =
  { kind: 'add'; platform: ArticleChannelName } | { kind: 'reconnect'; accountId: string }
export type MediaLoginResult =
  | { state: 'connected' | 'existing'; account: MediaAccount }
  | { state: 'cancelled' | 'identity_mismatch' | 'unavailable' | 'busy' }

export interface MediaTarget {
  platform: ArticleChannelName
  accountId: string
  action: MediaAction
}

export interface MediaSelection {
  articleId: string
  version: number
  targets: MediaTarget[]
}

export type MediaStage = 'preparing' | 'opening' | 'filling' | 'cover' | 'submitting'

export type MediaOutcome =
  MediaReceipt | MediaFailure | { result: 'editor_ready' | 'editor_closed' | 'unknown' }

export interface MediaJob extends MediaTarget {
  id: string
  reviewId: string
  articleId: string
  version: number
  name: string
  createdAt: number
}

export type MediaDelivery = MediaJob & (MediaOutcome | { result: 'running'; stage: MediaStage })
export type MediaResult = MediaDelivery['result']

export function blocksDelivery(result: MediaResult): boolean {
  return ![
    'expired',
    'unavailable',
    'editor_failed',
    'invalid_content',
    'fill_failed',
    'cover_failed',
    'editor_closed',
  ].includes(result)
}

export type MediaReview = { state: 'ready'; id: string } | { state: 'changed' | 'blocked' | 'busy' }

export interface MediaPreview extends MediaTarget {
  name: string
  title: string
  imageCount: number
  cover: 'selected' | 'first_image' | 'manual'
}

export interface MediaProposal {
  id: string
  articleId: string
  version: number
  targets: MediaPreview[]
}

export type MediaDecision = MediaInvokes['publishing:confirm']['result'] | 'declined'

export interface MediaInvokes {
  'publishing:pending': { args: [sessionId: string]; result: MediaProposal | null }
  'publishing:decide': {
    args: [sessionId: string, id: string, accept: boolean]
    result: MediaDecision
  }
  'publishing:accounts': { args: []; result: MediaAccount[] }
  'publishing:login': { args: [request: MediaLogin]; result: MediaLoginResult }
  'publishing:remove': { args: [id: string]; result: void }
  'publishing:open-account': { args: [id: string]; result: void }
  'publishing:review': { args: [selection: MediaSelection]; result: MediaReview }
  'publishing:confirm': {
    args: [reviewId: string]
    result: 'accepted' | 'changed' | 'blocked' | 'busy'
  }
  'publishing:history': { args: [articleId: string]; result: MediaDelivery[] }
  'publishing:open-editor': { args: [deliveryId: string]; result: boolean }
  'publishing:verify': { args: [deliveryId: string]; result: void }
}

export interface MediaPublishingApi {
  pending(sessionId: string): Promise<MediaProposal | null>
  decide(sessionId: string, id: string, accept: boolean): Promise<MediaDecision>
  onProposal(listener: (sessionId: string) => void): () => void
  accounts(): Promise<MediaAccount[]>
  login(request: MediaLogin): Promise<MediaLoginResult>
  remove(id: string): Promise<void>
  openAccount(id: string): Promise<void>
  review(selection: MediaSelection): Promise<MediaReview>
  confirm(reviewId: string): Promise<MediaInvokes['publishing:confirm']['result']>
  history(articleId: string): Promise<MediaDelivery[]>
  openEditor(deliveryId: string): Promise<boolean>
  verify(deliveryId: string): Promise<void>
  onChanged(listener: () => void): () => void
}
