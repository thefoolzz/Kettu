import {
  isMediaPlatform,
  type MediaAction,
  type MediaLogin,
  type MediaReceipt,
} from '@shared/media-publishing'
import { mediaId, record } from '@shared/media-requests'

export { localArticle, mediaId, record, selection, target } from '@shared/media-requests'

export function loginRequest(value: unknown): MediaLogin {
  if (record(value) && Object.keys(value).length === 2) {
    if (value.kind === 'add' && isMediaPlatform(value.platform))
      return { kind: 'add', platform: value.platform }
    if (value.kind === 'reconnect')
      return { kind: 'reconnect', accountId: mediaId(value.accountId) }
  }
  throw new Error('Invalid login request')
}

export interface CreatorSite {
  home: string
  loginUrl?: string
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

export function isLoginPage(site: CreatorSite, url: string): boolean {
  if (!site.loginUrl || !creatorUrl(site, url, true)) return false
  const { origin, pathname } = new URL(url)
  return origin + pathname === site.loginUrl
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
