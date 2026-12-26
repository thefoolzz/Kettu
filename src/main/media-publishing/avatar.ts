import type { WebContents } from 'electron'
import { imageType, pixelSize } from '../../agent-host/media'
import { MAX_AVATAR_BYTES } from '../avatars'
import { readBody } from '../read-body'
import { avatarUrl, type CreatorSite } from './validation'
import thumbnail from './avatar-thumbnail.js?raw'

const AVATAR_WORLD = 1002
const EDGE = 64
const MAX_SOURCE_EDGE = 4096
const PNG_PREFIX = 'data:image/png;base64,'
const MAX_CACHED_CHARS = 32 * 1024

/** Invalid or missing artwork must never make the account or its history unreadable. */
export function cachedAvatar(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_CACHED_CHARS || !value.startsWith(PNG_PREFIX))
    return null
  const encoded = value.slice(PNG_PREFIX.length)
  const bytes = Buffer.from(encoded, 'base64')
  if (imageType(bytes) !== 'image/png' || bytes.toString('base64') !== encoded) return null
  const size = pixelSize('image/png', bytes)
  return size && size.width === size.height && size.width <= EDGE ? value : null
}

export async function loadAvatar(
  contents: WebContents,
  site: CreatorSite,
  source: unknown,
): Promise<string | null> {
  const url = avatarUrl(site, source)
  if (!url) return null
  const response = await contents.session.fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(3000),
  })
  if (!response.ok) {
    void response.body?.cancel()
    return null
  }
  const bytes = await readBody(response, MAX_AVATAR_BYTES)
  if (!bytes) return null
  const type = imageType(bytes)
  if (!type || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) return null
  const size = pixelSize(type, bytes)
  if (!size || Math.max(size.width, size.height) > MAX_SOURCE_EDGE) return null

  // Decode in the sandboxed view. Only the small re-encoded image crosses into storage.
  const args = [bytes.toString('base64'), type, EDGE].map((v) => JSON.stringify(v)).join(',')
  const picture = await contents.executeJavaScriptInIsolatedWorld(AVATAR_WORLD, [
    { code: `(${thumbnail})(${args})` },
  ])
  return cachedAvatar(picture)
}
