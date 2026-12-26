import { isArticleChannel } from '@shared/article'
import { ARTIFACT_ID } from '@shared/artifacts'
import {
  mediaActions,
  type MediaAction,
  type MediaLogin,
  type MediaReceipt,
  type MediaSelection,
  type MediaTarget,
} from '@shared/media-publishing'

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function mediaId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value))
    throw new Error('Invalid media id')
  return value
}

export function localArticle(value: unknown): string {
  if (typeof value !== 'string' || !ARTIFACT_ID.test(value))
    throw new Error('Invalid local article')
  return value
}

export function loginRequest(value: unknown): MediaLogin {
  if (record(value) && Object.keys(value).length === 2) {
    if (value.kind === 'add' && isArticleChannel(value.platform))
      return { kind: 'add', platform: value.platform }
    if (value.kind === 'reconnect')
      return { kind: 'reconnect', accountId: mediaId(value.accountId) }
  }
  throw new Error('Invalid login request')
}

export function target(value: unknown): MediaTarget {
  if (!record(value) || !isArticleChannel(value.platform)) throw new Error('Invalid platform')
  const action = mediaActions(value.platform).find((choice) => value.action === choice)
  if (!action) throw new Error('Unsupported media action')
  return { platform: value.platform, action, accountId: mediaId(value.accountId) }
}

export function selection(value: unknown): MediaSelection {
  if (
    !record(value) ||
    Object.keys(value).length !== 3 ||
    typeof value.version !== 'number' ||
    !Number.isSafeInteger(value.version) ||
    value.version < 1 ||
    !Array.isArray(value.targets) ||
    !value.targets.length ||
    value.targets.length > 100
  )
    throw new Error('Invalid media review')
  const seen = new Set<string>()
  const targets = Array.from(value.targets, (item: unknown) => {
    const checked = target(item)
    if (!record(item) || Object.keys(item).length !== 3 || seen.has(checked.accountId))
      throw new Error('Invalid destination')
    seen.add(checked.accountId)
    return checked
  })
  return { articleId: localArticle(value.articleId), version: value.version, targets }
}

export interface CreatorSite {
  home: string
  loginHosts: readonly string[]
  avatarDomains: readonly string[]
  allowPath?(path: string): boolean
}

export function avatarUrl(site: CreatorSite, value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null
  const url = URL.parse(value, site.home)
  if (!url || url.username || url.password || url.port) return null
  // Some creator profiles still give an HTTP link. Only request the CDN over HTTPS.
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:') return null
  const allowed = site.avatarDomains.some(
    (domain) => url.hostname === domain || url.hostname.endsWith('.' + domain),
  )
  return allowed ? url.href : null
}

export function creatorUrl(site: CreatorSite, url: string, login = false): boolean {
  const parsed = URL.parse(url)
  if (!parsed || parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password)
    return false
  if (parsed.origin === new URL(site.home).origin) return site.allowPath?.(parsed.pathname) ?? true
  return login && site.loginHosts.includes(parsed.hostname)
}

export function isDraftId(id: unknown): id is string {
  return typeof id === 'string' && /^[1-9]\d{0,31}$/.test(id)
}

export function receiptFor(action: MediaAction, value: unknown): MediaReceipt | null {
  if (!record(value)) return null
  if (action === 'save_draft' && value.result === 'draft_saved' && isDraftId(value.draftId))
    return { result: 'draft_saved', draftId: value.draftId }
  if (action === 'publish' && value.result === 'submitted') return { result: 'submitted' }
  return null
}
