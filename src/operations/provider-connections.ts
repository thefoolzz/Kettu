import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { request } from 'node:https'
import { Readable } from 'node:stream'
import { classifyHost, isPublicIpAddress } from '@shared/network-host'
import { isTextModel, type ModelProtocol, type Upstream } from '@shared/operations'
import { check, Database, Fault, key, object, str } from './database'

const endpoints = {
  chat: '/chat/completions',
  messages: '/messages',
  responses: '/responses',
  image: '/images/generations',
}
function supported(protocol: ModelProtocol) {
  return isTextModel(protocol) || protocol === 'image'
}

function baseAddress(value: unknown) {
  const raw = str(value, 512)
  const url = URL.parse(raw)
  check(
    url &&
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !/[?#\\]/.test(raw) &&
      /^\/[a-zA-Z0-9_./-]*$/.test(url.pathname) &&
      classifyHost(url.hostname).kind === 'hostname',
    'providerAddress',
  )
  return url.href.replace(/\/+$/, '')
}

// Connect to the checked address directly. TLS and the Host header still use the supplier name.
export async function providerRequest(endpoint: string, init: RequestInit) {
  const url = new URL(endpoint)
  const addresses = await lookup(url.hostname, { all: true }).catch(() => {
    throw new Fault('providerAddress')
  })
  check(
    addresses.length && addresses.every(({ address }) => isPublicIpAddress(address)),
    'providerAddress',
  )
  const address = addresses[0]!
  const headers = new Headers(init.headers)
  headers.set('host', url.hostname)
  headers.set('accept-encoding', 'identity')
  check(!init.body || typeof init.body === 'string')
  const body = init.body
  if (body) headers.set('content-length', String(Buffer.byteLength(body)))
  init.signal?.throwIfAborted()
  return new Promise<Response>((resolve, reject) => {
    const req = request(
      {
        hostname: address.address,
        servername: url.hostname,
        path: url.pathname,
        method: init.method,
        headers: Object.fromEntries(headers),
        agent: false,
        signal: init.signal ?? undefined,
      },
      (res) => {
        if (
          !res.statusCode ||
          res.statusCode < 200 ||
          res.statusCode >= 300 ||
          res.statusCode === 204
        ) {
          res.destroy()
          resolve(new Response(null, { status: res.statusCode || 502 }))
          return
        }
        resolve(
          new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, {
            status: res.statusCode,
          }),
        )
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

export type ProviderTransport = typeof providerRequest
type Connection = { baseUrl: string; sealed: string }
export class ProviderConnections {
  constructor(
    private readonly db: Database,
    private readonly master: Buffer | undefined,
    readonly send: ProviderTransport = providerRequest,
  ) {
    check(!master || master.length === 32, 'configuration')
  }

  get available() {
    return !!this.master
  }

  async save(channel: Upstream, input: unknown, rotate = false) {
    check(this.master, 'configuration', 503)
    check(channel.protocols.every(supported), 'incompatible')
    const value = object(input)
    const apiKey = str(value.apiKey, 4096)
    check(/^[!-~]+$/.test(apiKey))
    const id = channel.id
    const baseUrl = rotate ? (await this.read(id)).baseUrl : baseAddress(value.baseUrl)
    check(!rotate || value.baseUrl === undefined)
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.master, nonce)
    cipher.setAAD(Buffer.from(JSON.stringify([id, baseUrl])))
    check(!baseUrl.includes(apiKey), 'providerAddress')
    const sealed = Buffer.concat([
      nonce,
      cipher.update(apiKey, 'utf8'),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64')
    await this.db.set('provider:' + id, JSON.stringify({ baseUrl, sealed }))
  }
  private async read(id: string) {
    check(this.master, 'configuration', 503)
    const raw = await this.db.config('provider:' + id)
    check(raw, 'configuration', 503)
    try {
      const { baseUrl, sealed } = JSON.parse(raw) as Connection
      check(baseAddress(baseUrl) === baseUrl)
      const bytes = Buffer.from(sealed, 'base64')
      const cipher = createDecipheriv('aes-256-gcm', this.master, bytes.subarray(0, 12))
      cipher.setAAD(Buffer.from(JSON.stringify([id, baseUrl])))
      cipher.setAuthTag(bytes.subarray(-16))
      const secret = Buffer.concat([
        cipher.update(bytes.subarray(12, -16)),
        cipher.final(),
      ]).toString()
      return { baseUrl, secret }
    } catch {
      throw new Fault('configuration', 503)
    }
  }

  async resolve(protocol: ModelProtocol, dispatch?: { channel: string; upstream: string }) {
    check(dispatch && supported(protocol), 'configuration', 503)
    const { baseUrl, secret } = await this.read(dispatch.channel)
    return { endpoint: baseUrl + endpoints[protocol], secret, model: dispatch.upstream }
  }

  async models(body: Record<string, unknown>, signal: AbortSignal) {
    const channel = key(body.channel)
    const protocol = key(body.protocol) as ModelProtocol
    const row = await this.db.get<{ protocols: string }>(
      'SELECT protocols FROM channels WHERE id=?',
      channel,
    )
    check(supported(protocol) && JSON.parse(row.protocols).includes(protocol), 'protocol')
    const { baseUrl, secret } = await this.read(channel)
    try {
      const headers = new Headers({ accept: 'application/json' })
      if (protocol === 'messages') {
        headers.set('x-api-key', secret)
        headers.set('anthropic-version', '2023-06-01')
      } else headers.set('authorization', 'Bearer ' + secret)
      const res = await this.send(baseUrl + '/models', {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      check(res.ok && res.body)
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of res.body) {
        size += chunk.length
        check(size <= 2_000_000)
        chunks.push(chunk)
      }
      const { data } = object(JSON.parse(Buffer.concat(chunks).toString()))
      check(Array.isArray(data))
      const models = new Set<string>()
      for (const row of data) {
        const id: unknown = row?.id
        if (typeof id === 'string' && validUpstream(id) && !id.includes(secret)) models.add(id)
        if (models.size >= 2000) break
      }
      return { models: [...models].sort() }
    } catch {
      throw new Fault('providerDiscovery', 502)
    }
  }
}

export function validUpstream(id: string) {
  return /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,127}$/.test(id) && !id.includes('://')
}
