import type { IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CLOUD_PROTOCOL, CLOUD_TYPES } from '@shared/cloud-works'
import { DISK_FILE_BYTES } from '@shared/artifact-files'
import type { Principal } from '../access'
import { check, Fault, int, object, str, type Database } from '../database'
import { configuredStore, trustedOrigin } from './storage'
import { Works } from './works'
import { id } from './validation'

interface Writer {
  origin: string
  ca?: string
}
export type WorksEndpoint = Works | Writer
export const WORK_ROUTE =
  /^\/api\/v1\/(works|uploads|shares)(?:\/([a-z0-9]{10,32}))?(?:\/(open|files\/(?:0|[1-9]\d{0,2})))?$/
export async function worksEndpoint(db: Database, env: NodeJS.ProcessEnv, data = '.') {
  if (env.KETTU_WORKS_UPSTREAM) {
    const writer = trustedOrigin(env.KETTU_WORKS_UPSTREAM)
    check(!env.KETTU_WORKS_DIR && !env.KETTU_WORKS_BUCKET)
    check(
      env.KETTU_OPS_ENV === 'local' ||
        (env.KETTU_OPS_ENV === 'test' && writer.protocol === 'https:'),
    )
    const ca = env.KETTU_WORKS_CA_FILE
      ? await readFile(resolve(data, env.KETTU_WORKS_CA_FILE), 'utf8')
      : undefined
    return { origin: writer.origin, ca }
  }
  const store = await configuredStore(env)
  if (!store) return
  return new Works(db, {
    store,
    origin: str(env.KETTU_WORKS_ORIGIN, 512),
    limit: int(Number(env.KETTU_WORKS_BYTES ?? 1073741824), 1, Number.MAX_SAFE_INTEGER),
    sharing: env.KETTU_WORKS_SHARING === '1' || env.KETTU_WORKS_SHARING === 'code',
    codeOnly: env.KETTU_WORKS_SHARING === 'code',
    uploadsPaused: env.KETTU_WORKS_PAUSE_UPLOADS === '1',
    members:
      env.KETTU_WORKS_MEMBERS === '*'
        ? undefined
        : new Set(
            (env.KETTU_WORKS_MEMBERS ?? '')
              .split(',')
              .map((user) => user.trim())
              .filter(Boolean),
          ),
  })
}

async function forward(
  upstream: Writer,
  bearer: string,
  path: string,
  method: string,
  key?: string,
  body?: Buffer,
  signal?: AbortSignal,
) {
  check(WORK_ROUTE.test(path))
  const response = await fetch(upstream.origin + path, {
    // Bun scopes this private CA to the writer, including capability requests.
    ...(upstream.ca && { tls: { ca: upstream.ca } }),
    method,
    redirect: 'error',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(120000)])
      : AbortSignal.timeout(4000),
    headers: {
      Authorization: 'Bearer ' + bearer,
      'x-works-protocol': CLOUD_PROTOCOL,
      'content-type': path.includes('/files/') ? 'application/octet-stream' : 'application/json',
      ...(key ? { 'idempotency-key': key } : {}),
    },
    body: body ? new Uint8Array(body) : undefined,
  })
  const result = object(await response.json())
  check(
    response.ok,
    typeof result.error === 'string' ? result.error : 'unavailable',
    response.status,
  )
  return result
}

async function capability(works: Works, user: string) {
  check(works.enabled(user), 'disabled', 403)
  return {
    protocol: 2,
    types: CLOUD_TYPES,
    ...works.policy,
    usage: await works.usage(user),
  }
}
export async function profileWithStorage<
  T extends { usage: { storageBytes: number }; plan: { storageBytes: number } | null },
>(profile: T, endpoint: WorksEndpoint | undefined, user: string, bearer: string) {
  if (!endpoint) return { ...profile, works: null }
  try {
    const works =
      endpoint instanceof Works
        ? await capability(endpoint, user)
        : await forward(endpoint, bearer, '/api/v1/works/capabilities', 'GET')
    const usage = object(works.usage)
    const bytes = int(usage.bytes, 0, Number.MAX_SAFE_INTEGER)
    const limit = int(usage.limit, 1, Number.MAX_SAFE_INTEGER)
    return {
      ...profile,
      works,
      usage: { ...profile.usage, storageBytes: bytes },
      plan: profile.plan ? { ...profile.plan, storageBytes: limit } : null,
    }
  } catch {
    return { ...profile, works: null }
  }
}

export async function worksRequest(
  endpoint: WorksEndpoint | undefined,
  actor: Principal,
  bearer: string,
  path: string,
  req: IncomingMessage,
  readBytes: (req: IncomingMessage, type: string, max: number) => Promise<Buffer>,
  signal: AbortSignal,
) {
  check(endpoint, 'disabled', 404)
  check(req.headers['x-works-protocol'] === CLOUD_PROTOCOL, 'upgrade_required', 426)
  const route = WORK_ROUTE.exec(path)
  check(route, 'missing', 404)
  const [, group, ref, action] = route
  const user = actor.user
  const method = req.method!
  const key = req.headers['idempotency-key']
  check(key === undefined || (typeof key === 'string' && key.length <= 64))
  const file = action?.startsWith('files/')
  if (endpoint instanceof Works) {
    check(endpoint.enabled(user), 'disabled', 403)
    const writing =
      (group === 'uploads' || group === 'works') &&
      (method === 'POST' || method === 'PUT') &&
      action !== 'open'
    check(!writing || !endpoint.options.uploadsPaused, 'uploads_paused', 503)
  }
  const payload =
    method === 'GET'
      ? undefined
      : await readBytes(
          req,
          file ? 'application/octet-stream' : 'application/json',
          file ? DISK_FILE_BYTES : 128 * 1024,
        )
  if (!(endpoint instanceof Works))
    return forward(endpoint, bearer, path, method, key, payload, signal)
  let body: Record<string, unknown> = {}
  if (payload && !file && payload.length) {
    try {
      body = object(JSON.parse(payload.toString('utf8')))
    } catch {
      throw new Fault('invalid')
    }
  }
  if (group === 'uploads') {
    if (!ref && method === 'POST') return endpoint.begin(user, key, body)
    if (ref && file && method === 'PUT' && payload) {
      await endpoint.put(user, ref, Number(action!.slice(6)), payload)
      return { ok: true }
    }
    if (ref && !action && method === 'GET') return endpoint.progress(user, ref)
    if (ref && !action && method === 'DELETE') {
      await endpoint.cancel(user, ref)
      return { ok: true }
    }
  }
  if (group === 'works') {
    if (method === 'GET' && !ref) return endpoint.list(user)
    if (method === 'GET' && ref === 'capabilities' && !action) return capability(endpoint, user)
    if (!ref && method === 'POST') return endpoint.commit(user, id(body.upload), null)
    if (ref && action === 'open' && method === 'POST')
      return endpoint.open(user, actor.id, id(ref), undefined, id(body.revision))
    if (ref && !action && method === 'PUT') return endpoint.commit(user, id(body.upload), id(ref))
    if (ref && !action && method === 'DELETE') {
      await endpoint.remove(user, id(ref), id(body.revision))
      return { deleted: ref }
    }
  }
  if (group === 'shares') {
    if (!ref && method === 'GET') {
      const library = await endpoint.list(user)
      return { pages: library.works.flatMap((w) => (w.link ? [w.link] : [])), usage: library.usage }
    }
    if (!ref && method === 'POST') return endpoint.publish(user, key, body)
    if (ref && action === 'open' && method === 'POST') return endpoint.open(user, actor.id, '', ref)
    if (ref && !action && (method === 'PUT' || method === 'PATCH'))
      return endpoint.change(user, ref, body, method === 'PUT')
    if (ref && !action && method === 'DELETE') {
      await endpoint.stop(user, ref)
      return { revoked: ref }
    }
  }
  throw new Fault('missing', 404)
}
