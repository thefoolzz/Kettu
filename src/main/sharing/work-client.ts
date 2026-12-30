import { createHash, randomUUID } from 'node:crypto'
import { readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ARTIFACT_ID } from '@shared/artifacts'
import { DISK_FILE_BYTES, VERSION_BYTES, VERSION_FILES } from '@shared/artifact-files'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { parseAccessCode } from '@shared/sharing'
import {
  CLOUD_LINK,
  CLOUD_ID,
  CLOUD_PROTOCOL,
  CLOUD_TYPES,
  SNAPSHOT_ENTRY,
  SNAPSHOT_VIEWER,
  type CloudManifest,
  type CloudType,
  type WorkLibrary,
  type WorkRequest,
  type WorkResult,
  type WorkSource,
} from '@shared/cloud-works'
import { isInside } from '../artifacts/protocol'
import { preparePublishedDiagrams } from './bake-diagrams'
import { KettuUnauthorized } from './kettu'
import type { SharingDeps } from './index'
import { projectWork, requireWork, WorkError } from './work-snapshot'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const validId = (id: unknown): id is string => typeof id === 'string' && CLOUD_ID.test(id)
const validLink = (id: unknown) => typeof id === 'string' && CLOUD_LINK.test(id)
const positive = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const size = (value: unknown) => value === 0 || positive(value)
function fields(value: unknown): Record<string, unknown> {
  requireWork(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
function trusted(url: string, reader = false) {
  const parsed = new URL(url)
  requireWork(
    parsed.protocol === 'https:' ||
      (parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || (!reader && parsed.hostname === '127.0.0.1'))),
    'unavailable',
  )
  requireWork(parsed.origin === url, 'unavailable')
  return parsed
}
function host(origin: string, name: string) {
  const url = trusted(origin, true)
  url.hostname = name + '.' + url.hostname
  requireWork(url.hostname.startsWith(name + '.'), 'unavailable')
  return url.origin
}

function parseList(body: Record<string, unknown>, origin: string): WorkLibrary {
  const { works, usage, sharing, codeOnly, uploadsPaused } = body
  requireWork(
    body.origin === origin &&
      Array.isArray(works) &&
      works.length <= 100 &&
      typeof sharing === 'boolean' &&
      typeof codeOnly === 'boolean' &&
      typeof uploadsPaused === 'boolean',
    'unavailable',
  )
  const { bytes, limit } = fields(usage)
  requireWork(size(bytes) && positive(limit), 'unavailable')
  for (const row of works) {
    const work = fields(row)
    requireWork(
      validId(work.id) &&
        typeof work.source === 'string' &&
        /^[a-f0-9]{64}$/.test(work.source) &&
        validId(work.revision) &&
        typeof work.title === 'string' &&
        work.title.length <= 512 &&
        CLOUD_TYPES.some((type) => type === work.type) &&
        positive(work.version) &&
        positive(work.bytes) &&
        size(work.updated),
      'unavailable',
    )
    if (work.link !== null) {
      const link = fields(work.link)
      requireWork(
        validLink(link.id) &&
          typeof link.title === 'string' &&
          link.title.length > 0 &&
          link.title.length <= 512 &&
          link.url === host(origin, String(link.id)) + '/' &&
          (link.access === 'code' || link.access === 'public') &&
          positive(link.generation) &&
          positive(link.version) &&
          validId(link.revision) &&
          positive(link.bytes) &&
          typeof link.publishId === 'string' &&
          size(link.createdAt),
        'unavailable',
      )
    }
  }
  return {
    origin,
    sharing,
    codeOnly,
    uploadsPaused,
    usage: { bytes: Number(bytes), limit: Number(limit) },
    works: works.map(({ id, source, title, type, revision, version, bytes, updated, link }) => ({
      id,
      source,
      title,
      type,
      revision,
      version,
      bytes,
      updated,
      link: link && {
        id: link.id,
        title: link.title,
        url: link.url,
        access: link.access,
        generation: link.generation,
        revision: link.revision,
        version: link.version,
        bytes: link.bytes,
        publishId: link.publishId,
        createdAt: link.createdAt,
      },
    })),
  }
}

export function sourceFor(owner: string, id: string) {
  requireWork(typeof id === 'string' && ARTIFACT_ID.test(id))
  return hash(JSON.stringify([owner, id]))
}

async function prepare(deps: SharingDeps, owner: string, input: WorkSource) {
  const { id, version, source } = input
  requireWork(positive(version))
  // A legacy request for one edition must never expand to the whole canvas.
  requireWork(!('channel' in input) || input.channel === undefined)
  requireWork(source === sourceFor(owner, id), 'conflict')
  const content = await deps.host.content(id, version)
  requireWork(content.kind === 'found' && content.version === version, 'missing')
  requireWork(!content.ownerAccountId || owner === content.ownerAccountId, 'other_account')
  const type = content.type?.name as CloudType
  requireWork(CLOUD_TYPES.includes(type) && content.type?.format === 1, 'unsupported')
  const root = await realpath(deps.contentDir)
  const paths = new Map(content.files.map((file) => [file.path, file]))
  const safe = async (path: string) => {
    const file = paths.get(path)
    requireWork(file && isInside(deps.contentDir, file.file), 'incomplete')
    const resolved = await realpath(file.file)
    requireWork(isInside(root, resolved), 'incomplete')
    const info = await stat(resolved)
    requireWork(info.isFile() && info.size <= DISK_FILE_BYTES, 'page_too_large')
    return resolved
  }
  const entry = await safe(CONTENT_ENTRIES[type])
  const locale = deps.locale?.()
  const baked = await preparePublishedDiagrams({
    id,
    version,
    type: content.type,
    files: content.files,
    embeddedDiagrams: deps.host.embeddedDiagrams,
    rasterize: deps.rasterizeDiagram,
    locale,
  })
  const text = Buffer.from(baked?.entryBytes ?? (await readFile(entry))).toString('utf8')
  const { snapshot, images } = projectWork(type, text, content.title, locale)
  const files = [{ path: SNAPSHOT_ENTRY, bytes: Buffer.from(JSON.stringify(snapshot)) }]
  let bytes = files[0]!.bytes.length
  requireWork(bytes <= 4 * 1024 * 1024 && images.length + 1 <= VERSION_FILES, 'page_too_large')
  const assets = [
    ...new Set(snapshot.blocks.flatMap((block) => (block.kind === 'image' ? [block.path] : []))),
  ]
  for (const [index, path] of images.entries()) {
    const extra = baked?.extraFiles.find((file) => file.path === path)
    const data = extra ? Buffer.from(extra.bytes) : await readFile(await safe(path))
    bytes += data.length
    requireWork(bytes <= VERSION_BYTES && data.length <= DISK_FILE_BYTES, 'page_too_large')
    files.push({ path: assets[index]!, bytes: data })
  }
  const manifest: CloudManifest = { source, type, version, viewer: SNAPSHOT_VIEWER, files: [] }
  for (const file of files) {
    const digest = Buffer.from(await crypto.subtle.digest('SHA-256', file.bytes)).toString('hex')
    manifest.files.push({ path: file.path, bytes: file.bytes.length, digest })
  }
  return { files, manifest }
}

class Client {
  constructor(
    private deps: SharingDeps,
    private owner: string,
    private origin: string,
  ) {}
  private sameAccount() {
    requireWork(
      this.deps.kettu.account()?.id === this.owner &&
        this.deps.kettu.workOrigin?.() === this.origin,
      'signed_out',
    )
  }
  private async send(path: string, method = 'GET', body?: object, key?: string) {
    this.sameAccount()
    const data = body instanceof Buffer ? new Uint8Array(body) : JSON.stringify(body)
    const result = await this.deps.kettu.withToken(async (token) => {
      this.sameAccount()
      const writer = this.deps.kettu.workWriter
      const send = writer?.fetch ?? this.deps.fetch
      const response = await send((writer?.base ?? this.deps.kettu.base) + '/api/v1/' + path, {
        method,
        body: data,
        signal: AbortSignal.timeout(120000),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          authorization: 'Bearer ' + token,
          'x-works-protocol': CLOUD_PROTOCOL,
          'content-type': body instanceof Buffer ? 'application/octet-stream' : 'application/json',
          ...(key ? { 'idempotency-key': key } : {}),
        },
      })
      if (response.status === 401) throw new KettuUnauthorized('Sign in again.')
      const parsed = fields(await response.json())
      if (!response.ok) {
        const error = parsed.error
        throw new WorkError(
          typeof error === 'string' && /^[a-z_]{1,40}$/.test(error) ? error : 'unavailable',
        )
      }
      return parsed
    })
    this.sameAccount()
    return result
  }
  private async list() {
    return parseList(await this.send('works'), this.origin)
  }
  private async save(input: WorkSource) {
    const { work, expected } = input
    requireWork((work === null && expected === null) || (validId(work) && validId(expected)))
    const { manifest, files } = await prepare(this.deps, this.owner, input)
    this.sameAccount()
    if (work && expected) {
      manifest.work = work
      manifest.expected = expected
    }
    const checkpoint = join(this.deps.userDataPath, 'work-upload-' + hash(JSON.stringify(manifest)))
    let request = randomUUID() as string
    try {
      await writeFile(checkpoint, request, { mode: 0o600, flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      request = await readFile(checkpoint, 'utf8')
      requireWork(/^[0-9a-f-]{36}$/.test(request))
    }
    const clear = () => rm(checkpoint, { force: true }).catch(() => {})
    try {
      const job = await this.send('uploads', 'POST', manifest, request)
      requireWork(validId(job.id) && Array.isArray(job.missing), 'unavailable')
      const path = 'uploads/' + job.id + '/files/'
      if (!job.result) {
        for (const position of job.missing) {
          requireWork(Number.isInteger(position) && position >= 0 && position < files.length)
          const reply = await this.send(path + position, 'PUT', files[position]!.bytes)
          requireWork(reply.ok === true, 'unavailable')
        }
      }
      const saved = job.result
        ? fields(job.result)
        : await this.send(work ? 'works/' + work : 'works', work ? 'PUT' : 'POST', {
            upload: job.id,
          })
      requireWork(
        validId(saved.id) && saved.revision === job.id && (!work || saved.id === work),
        'unavailable',
      )
      this.deps.host.claimOwner?.(input.id, this.owner)
      await clear()
      return { work: saved.id, revision: job.id }
    } catch (error) {
      if (
        error instanceof WorkError &&
        ['conflict', 'invalid_file', 'missing', 'invalid'].includes(error.message)
      )
        await clear()
      throw error
    }
  }
  async run(request: WorkRequest): Promise<WorkResult> {
    switch (request.action) {
      case 'list': {
        const source = request.id === undefined ? undefined : sourceFor(this.owner, request.id)
        return { library: await this.list(), source }
      }
      case 'save':
        await this.save(request)
        break
      case 'share': {
        const { target } = request
        fields(target)
        // Bind the link to this upload even if another device saves in between.
        if ('link' in target) {
          requireWork(request.work && validLink(target.link) && positive(target.generation))
          const { revision } = await this.save(request)
          return this.run({
            action: 'update',
            link: target.link,
            generation: target.generation,
            revision,
          })
        }
        const code = parseAccessCode(target.code)
        requireWork(code, 'invalid_code')
        const saved = await this.save(request)
        return this.run({ action: 'publish', ...saved, access: 'code', code })
      }
      case 'open': {
        requireWork(validId(request.work) && validId(request.revision))
        const { url } = await this.send('works/' + request.work + '/open', 'POST', {
          revision: request.revision,
        })
        const prefix = host(this.origin, 'w-' + request.work) + '/open#'
        requireWork(
          typeof url === 'string' &&
            url.startsWith(prefix) &&
            /^[A-Za-z0-9_-]{43}$/.test(url.slice(prefix.length)),
          'unavailable',
        )
        return { url }
      }
      case 'delete': {
        requireWork(validId(request.work) && validId(request.revision))
        const result = await this.send('works/' + request.work, 'DELETE', {
          revision: request.revision,
        })
        requireWork(result.deleted === request.work, 'unavailable')
        break
      }
      case 'publish':
      case 'access': {
        const { access } = request
        requireWork(access === 'code' || access === 'public')
        const code = parseAccessCode(request.code)
        requireWork(access === 'public' ? request.code === undefined : code, 'invalid_code')
        const payload = { access, ...(code ? { code } : {}) }
        let changed: Record<string, unknown>
        if (request.action === 'publish') {
          requireWork(validId(request.work) && validId(request.revision))
          const key = randomUUID()
          changed = await this.send(
            'shares',
            'POST',
            { ...payload, work: request.work, revision: request.revision },
            key,
          )
          requireWork(
            changed.publishId === key && changed.revision === request.revision,
            'unavailable',
          )
        } else {
          requireWork(validLink(request.link) && positive(request.generation))
          changed = await this.send('shares/' + request.link, 'PATCH', {
            ...payload,
            generation: request.generation,
          })
          requireWork(
            changed.id === request.link && changed.generation === request.generation + 1,
            'unavailable',
          )
        }
        requireWork(changed.access === access && validLink(changed.id), 'unavailable')
        const library = await this.list()
        const link = library.works.find((work) => work.link?.id === changed.id)?.link
        requireWork(
          link &&
            link.generation === changed.generation &&
            link.access === access &&
            (request.action !== 'publish' ||
              (link.revision === request.revision && link.publishId === changed.publishId)),
          'conflict',
        )
        return { library }
      }
      case 'update': {
        requireWork(
          validLink(request.link) && validId(request.revision) && positive(request.generation),
        )
        const result = await this.send('shares/' + request.link, 'PUT', {
          revision: request.revision,
          generation: request.generation,
        })
        requireWork(
          result.id === request.link &&
            result.revision === request.revision &&
            result.generation === request.generation + 1,
          'unavailable',
        )
        const library = await this.list()
        const link = library.works.find((work) => work.link?.id === request.link)?.link
        requireWork(
          link?.revision === request.revision && link.generation === result.generation,
          'conflict',
        )
        return { library }
      }
      case 'stop': {
        requireWork(validLink(request.link))
        const result = await this.send('shares/' + request.link, 'DELETE', {})
        requireWork(result.revoked === request.link, 'unavailable')
        break
      }
      default:
        throw new WorkError('invalid')
    }
    return { library: await this.list() }
  }
}

export async function workRequest(deps: SharingDeps, raw: unknown): Promise<WorkResult> {
  try {
    const account = deps.kettu.account()
    const origin = deps.kettu.workOrigin?.()
    requireWork(account, 'signed_out')
    requireWork(origin, 'disabled')
    const writer = deps.kettu.workWriter
    if (writer) {
      const target = trusted(writer.base)
      const issuer = new URL(deps.kettu.base)
      requireWork(
        target.protocol === 'https:' &&
          issuer.protocol === 'http:' &&
          issuer.origin === deps.kettu.base &&
          target.hostname === issuer.hostname,
        'unavailable',
      )
    } else trusted(deps.kettu.base)
    trusted(origin, true)
    fields(raw)
    return await new Client(deps, account.id, origin).run(raw as WorkRequest)
  } catch (error) {
    return { error: error instanceof WorkError ? error.message : 'unavailable' }
  }
}
