import { createHash, randomUUID, webcrypto } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { avType, imageType } from '@shared/media-signatures'
import type { VideoLibrary } from '@shared/video-library'
import {
  isResourceFile,
  isResourceRef,
  isVideoCatalog,
  resourceExtension,
  resourceQuery,
  sameResource,
  type ResourceBlob,
  type ResourceFile,
  type VideoCatalog,
} from '@shared/video/catalog'
import type { ResourceCatalog } from '@shared/video-api'
import type { PlatformOptions } from '../account/platform-models'
import { readBody } from '../read-body'

const CATALOG_LIMIT = 8 * 1024 * 1024
const RELOAD_MS = 30000
class Refused extends Error {}
class Unavailable extends Error {}

async function atomic(file: string, bytes: Buffer) {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomUUID() + '.part'
  try {
    await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 })
    await rename(temp, file)
  } finally {
    await rm(temp, { force: true })
  }
}
async function cached(file: string, limit: number) {
  const info = await lstat(file)
  if (!info.isFile() || info.size > limit) throw new Unavailable()
  return readFile(file)
}
async function valid(bytes: Buffer, blob: ResourceBlob, file: string) {
  if (bytes.length !== blob.bytes) return false
  const head = bytes.subarray(0, 65536)
  const mime = imageType(head) ?? avType(head, file)?.mimeType
  if (mime !== blob.mime) return false
  const digest = await webcrypto.subtle.digest('SHA-256', bytes)
  return Buffer.from(digest).toString('hex') === blob.digest
}
function decode(bytes: Buffer) {
  const data: unknown = JSON.parse(bytes.toString('utf8'))
  if (!isVideoCatalog(data)) throw new Unavailable()
  return data
}
interface Session {
  owner: string | null
  directory: string
  until: number
  loaded?: Promise<{ data: VideoCatalog; source: ResourceCatalog['source'] }>
  requests: Map<string, Promise<string>>
  controller: AbortController
}

// Only the main process sees account credentials and decides which object a version can fetch.
export class VideoResources {
  private session?: Session
  constructor(
    private readonly root: string,
    private readonly platform: PlatformOptions | undefined,
    private readonly accountId: () => string | null,
    private readonly enabled: () => boolean,
  ) {}

  currentAccountChanged() {
    if (this.session && (!this.enabled() || this.session.owner !== this.accountId())) this.reset()
  }
  private reset() {
    this.session?.controller.abort()
    this.session = undefined
  }
  private current() {
    const owner = this.accountId()
    if (!this.enabled() || !this.platform) {
      this.reset()
      return
    }
    if (this.session?.owner === owner) return this.session
    this.reset()
    const scope = createHash('sha256')
      .update(JSON.stringify([this.platform.base, owner]))
      .digest('hex')
    this.session = {
      owner,
      directory: join(this.root, 'video-catalog', scope),
      until: 0,
      requests: new Map(),
      controller: new AbortController(),
    }
    return this.session
  }
  private ensure(session: Session) {
    if (session !== this.current()) throw new Error('Video account changed')
  }
  private async request(session: Session, query: string, limit: number, body?: object) {
    const platform = this.platform!
    const send = async (token?: string) => {
      this.ensure(session)
      const response = await platform.fetch(platform.base + '/api/video-assets' + query, {
        method: body ? 'POST' : 'GET',
        ...(body && { body: JSON.stringify(body) }),
        headers: {
          ...(token && { authorization: 'Bearer ' + token }),
          ...(body && { 'content-type': 'application/json' }),
        },
        signal: AbortSignal.any([
          session.controller.signal,
          AbortSignal.timeout(query ? 30000 : 6500),
        ]),
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
      if (!response.ok) {
        await response.body?.cancel()
        if (query && [401, 403, 404].includes(response.status)) session.until = Date.now()
        if (response.status === 401 || response.status === 403) throw new Refused()
        throw new Unavailable()
      }
      const bytes = await readBody(response, limit)
      this.ensure(session)
      if (!bytes) throw new Unavailable()
      return bytes
    }
    if (session.owner === null) return send()
    const account = platform.account()
    if (!account) throw new Refused()
    return account.withAccessToken(send, (error) => error instanceof Refused)
  }
  private async load(
    session: Session,
  ): Promise<{ data: VideoCatalog; source: ResourceCatalog['source'] }> {
    const file = join(session.directory, 'catalog.json')
    try {
      const bytes = await this.request(session, '', CATALOG_LIMIT)
      const data = decode(bytes)
      await atomic(file, bytes).catch(() => {})
      return { data, source: 'online' }
    } catch (err) {
      this.ensure(session)
      if (err instanceof Refused) {
        await rm(file, { force: true }).catch(() => {})
      } else {
        const data = await cached(file, CATALOG_LIMIT)
          .then(decode)
          .catch(() => undefined)
        if (data) return { data, source: 'cached' }
      }
      return { data: { resources: [], memberUntil: 0 }, source: 'unavailable' }
    } finally {
      session.until = Date.now() + RELOAD_MS
    }
  }
  async catalog(refresh: unknown): Promise<ResourceCatalog> {
    if (typeof refresh !== 'boolean') throw new Error('Invalid video catalog request')
    const session = this.current()
    if (!session) {
      const { bundledResources } = await import('@shared/video/catalog-defaults')
      return { source: 'bundled', resources: bundledResources() }
    }
    if (!session.loaded || (session.until && (refresh || Date.now() >= session.until))) {
      session.until = 0
      session.loaded = this.load(session)
    }
    const { data, source } = await session.loaded
    this.ensure(session)
    const member = session.owner !== null && data.memberUntil > Date.now()
    return {
      source,
      ...(member && { memberUntil: data.memberUntil }),
      resources: data.resources.filter((item) => !item.premium || member),
    }
  }
  private async resolve(ref: unknown) {
    if (!isResourceRef(ref)) throw new Error('Invalid resource reference')
    const session = this.current()
    if (!session) throw new Unavailable()
    const catalog = await this.catalog(false)
    const item = catalog.resources.find((entry) => sameResource(entry, ref))
    if (!item) throw new Unavailable()
    return { session, item }
  }
  private async download(session: Session, blob: ResourceBlob, slot: ResourceFile, query: string) {
    const file = join(session.directory, blob.digest + '.' + resourceExtension(blob.mime))
    const existing = await cached(file, blob.bytes).catch(() => null)
    if (!existing || !(await valid(existing, blob, file))) {
      const bytes = await this.request(session, '?' + query, blob.bytes)
      if (!(await valid(bytes, blob, file))) throw new Unavailable('Invalid video ' + slot)
      await atomic(file, bytes)
    }
    this.ensure(session)
    return realpath(file)
  }
  async file(ref: unknown, slot: unknown) {
    if (!isResourceFile(slot)) throw new Error('Invalid resource file')
    const { session, item } = await this.resolve(ref)
    const blob = item.files[slot]
    if (!blob) throw new Unavailable()
    const query = resourceQuery(item, slot)
    let request = session.requests.get(query)
    if (!request) {
      request = this.download(session, blob, slot, query).finally(() =>
        session.requests.delete(query),
      )
      session.requests.set(query, request)
    }
    const file = await request
    this.ensure(session)
    return { file, mime: blob.mime, digest: blob.digest, name: item.name }
  }
  async attach(id: string, library: VideoLibrary, ref: unknown) {
    const session = this.current()
    if (!session) throw new Unavailable()
    const file = await this.file(ref, 'audio')
    const media = await library.importAudio(id, file.file, file.digest, file.name)
    this.ensure(session)
    return media
  }
  async usage(ref: unknown, event: unknown) {
    if (event !== 'use' && event !== 'favorite') throw new Error('Invalid video resource event')
    const { session } = await this.resolve(ref)
    await this.request(session, '', 1024, { event, ref })
  }
}
