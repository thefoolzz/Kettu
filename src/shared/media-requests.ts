import { isArticleChannel } from './article'
import { ARTIFACT_ID } from './artifacts'
import { mediaActions, type MediaSelection, type MediaTarget } from './media-publishing'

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

export type MediaCall =
  | { name: 'list_media_accounts' | 'get_media_capabilities'; input: Record<string, never> }
  | { name: 'prepare_media_publish' | 'request_media_publish'; input: MediaSelection }
  | { name: 'get_media_publish_status'; input: { articleId: string; requestId: string } }
  | { name: 'list_media_publish_history'; input: { articleId: string; offset?: number } }

export function mediaCall(name: string, value: unknown): MediaCall {
  if (!record(value)) throw new Error('Expected an object')
  const keys = Object.keys(value)
  switch (name) {
    case 'list_media_accounts':
    case 'get_media_capabilities':
      if (!keys.length) return { name, input: {} }
      break
    case 'prepare_media_publish':
    case 'request_media_publish':
      return { name, input: selection(value) }
    case 'get_media_publish_status':
      if (keys.length === 2)
        return {
          name,
          input: { articleId: localArticle(value.articleId), requestId: mediaId(value.requestId) },
        }
      break
    case 'list_media_publish_history': {
      const offset = value.offset === undefined ? 0 : value.offset
      if (
        keys.every((k) => k === 'articleId' || k === 'offset') &&
        typeof offset === 'number' &&
        Number.isSafeInteger(offset) &&
        offset >= 0
      )
        return { name, input: { articleId: localArticle(value.articleId), offset } }
    }
  }
  throw new Error('Invalid media request')
}

export type MediaControl =
  | {
      type: 'host:publishing-call'
      callId: string
      sessionId: string
      windowId: number
      call: MediaCall
    }
  | { type: 'host:publishing-ended'; sessionId: string }

export type MediaAnswer = {
  type: 'publishing-result'
  callId: string
  result: Record<string, unknown> | null
}
