import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import {
  DEFAULT_IMAGE_CAPABILITIES,
  defaultImageModel,
  IMAGE_BODY_LIMIT,
  IMAGE_EDIT_BODY_LIMIT,
  IMAGE_EDIT_ROUTE,
  IMAGE_GENERATIONS,
  IMAGE_MODEL,
  IMAGE_ROUTE,
  isImageCapabilities,
  type ImageModel,
} from '@shared/generated-image'
import type { AccountFetch } from '@shared/account-api'
import type { DictationResult } from '@shared/dictation'
import type { PlatformCatalog } from '@shared/host-control'
import { textProtocols, type ModelPreview, type Protocol } from '@shared/operations'
import { RECEIPT_HEADER, RECEIPT_ID, RECEIPTS_ROUTE, isTurnReceipts } from '@shared/turn-receipts'
import { raceAbort } from '../../agent-host/race-abort'
import { readBody } from '../read-body'
import { shortGreeting } from './short-greeting'
import { TurnReceiptIndex } from './turn-receipts'
import type { Account } from './index'

export interface PlatformOptions {
  base: string
  account: () => (Pick<Account, 'withAccessToken'> & Partial<Pick<Account, 'check'>>) | null
  fetch: AccountFetch
}

type Grant = { token: string; expires: number }
type Publish = (catalog: PlatformCatalog | null) => void
const routes = new Map<string, Protocol>([
  ['/v1/messages', 'messages'],
  ['/v1/messages?beta=true', 'messages'],
  ['/v1/chat/completions', 'chat'],
  ['/v1/responses', 'responses'],
])

const modelId = /^[a-zA-Z0-9_.:-]{1,160}$/
const ASR_LIMIT = 8 * 1024 * 1024

async function previewModels(base: string, fetch: AccountFetch): Promise<ModelPreview[]> {
  const response = await fetch(base + '/api/models', {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
  if (!response.ok) throw new Error('Catalog unavailable')
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error('Invalid catalog')
  const models: ModelPreview[] = []
  for (const item of data) {
    if (
      typeof item?.id !== 'string' ||
      !modelId.test(item.id) ||
      typeof item.name !== 'string' ||
      item.name.length > 160
    )
      continue
    const size = item.contextWindow
    models.push({
      id: item.id,
      name: item.name,
      contextWindow: Number.isSafeInteger(size) && size > 0 && size <= 100000000 ? size : null,
    })
  }
  return models
}

function readModels(data: unknown, token: string, imageToken: string) {
  if (!Array.isArray(data)) throw new Error('Invalid platform catalog')
  const models: PlatformCatalog['models'] = []
  const previews: ModelPreview[] = []
  const images: ImageModel[] = []
  const speech: NonNullable<PlatformCatalog['speech']> = { token }
  for (const entry of data) {
    if (
      entry?.ready === true &&
      entry.simulated === false &&
      Number.isSafeInteger(entry.version) &&
      entry.version > 0
    ) {
      if (entry.protocol === 'image' && typeof entry.id === 'string' && modelId.test(entry.id)) {
        const capabilities =
          entry.image_capabilities ??
          (entry.id === IMAGE_MODEL ? DEFAULT_IMAGE_CAPABILITIES : undefined)
        if (isImageCapabilities(capabilities))
          images.push({
            id: entry.id,
            version: entry.version,
            capabilities,
            ...(Number.isSafeInteger(entry.image_price_micro_cny) &&
              entry.image_price_micro_cny >= 0 && { priceMicroCny: entry.image_price_micro_cny }),
          })
      }
      if (entry.id === 'deepseek-tts' && entry.protocol === 'speech') speech.tts = entry.version
      if (entry.id === 'deepseek-asr' && entry.protocol === 'transcription')
        speech.asr = entry.version
    }
    if (!textProtocols.includes(entry?.protocol)) continue
    const { id, protocol, version, simulated, max_output_tokens: maxOutput } = entry
    if (
      typeof id !== 'string' ||
      !modelId.test(id) ||
      typeof simulated !== 'boolean' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      !Number.isSafeInteger(maxOutput) ||
      maxOutput < 1
    )
      continue
    const name =
      typeof entry.display_name === 'string' && entry.display_name.length <= 160
        ? entry.display_name
        : id
    const window = entry.context_window
    const contextWindow =
      Number.isSafeInteger(window) && window > 0 && window <= 100000000 ? window : undefined
    const preview = { id, name, contextWindow: contextWindow ?? null }
    if (entry.ready === true) {
      models.push({ id, name, protocol, version, simulated, maxOutput, contextWindow })
      previews.push(preview)
    } else if (entry.ready === false && entry.unavailable_reason === 'provider') {
      previews.push({ ...preview, unavailable: 'provider' })
    }
  }
  const image = images.length ? { token: imageToken, models: images } : undefined
  return { models, previews, image, speech: speech.tts || speech.asr ? speech : undefined }
}

class Refused extends Error {}

// A harness keeps its launch credentials until it exits. Only the short-lived loopback
// capability belongs there. Account and upstream credentials never cross this boundary.
class ModelSession {
  private readonly controller = new AbortController()
  private readonly receipts = new TurnReceiptIndex()
  private readonly receiptToken = randomBytes(32).toString('base64url')
  private readonly imageToken = randomBytes(32).toString('base64url')
  private readonly speechToken = randomBytes(32).toString('base64url')
  private readonly keys = {
    test: randomBytes(32).toString('base64url'),
    live: randomBytes(32).toString('base64url'),
  }
  private readonly server = createServer((req, res) => {
    void this.forward(req, res).catch(() => {
      if (res.headersSent) res.destroy()
      else res.writeHead(502).end()
    })
  })
  private grant?: Promise<Grant>
  private refreshing?: Promise<void>
  private timer?: NodeJS.Timeout
  private balanceTimer?: NodeJS.Timeout
  private dictation?: AbortController
  catalog: PlatformCatalog | null = null
  previews: ModelPreview[] = []

  constructor(
    readonly id: string,
    private readonly options: PlatformOptions,
    private readonly publish: Publish,
  ) {}

  close(): void {
    this.controller.abort()
    clearTimeout(this.timer)
    clearTimeout(this.balanceTimer)
    this.server.close()
    this.server.closeAllConnections()
    this.setCatalog(null)
  }

  private setCatalog(catalog: PlatformCatalog | null): void {
    if (this.catalog?.speech?.asr !== catalog?.speech?.asr) {
      this.dictation?.abort()
      this.dictation = undefined
    }
    this.catalog = catalog
    this.publish(catalog)
  }

  /** One recording, tied to the account and transcription rate in effect before capture. */
  dictationTranscriber() {
    const version = this.catalog?.speech?.asr
    if (!version) return null
    const access = (this.dictation ??= new AbortController()).signal
    let used = false
    return async (wav: Uint8Array, cancel: AbortSignal): Promise<DictationResult> => {
      if (used) return { error: 'busy' }
      used = true
      if (!wav.byteLength || wav.byteLength > ASR_LIMIT) return { error: 'failed' }
      const signal = AbortSignal.any([access, cancel, AbortSignal.timeout(60_000)])
      try {
        signal.throwIfAborted()
        const result = await raceAbort(this.transcribe(wav, version, signal), signal)
        signal.throwIfAborted()
        return result
      } catch {
        if (cancel.aborted) return { error: 'cancelled' }
        return { error: access.aborted ? 'unavailable' : 'failed' }
      }
    }
  }

  private async transcribe(
    wav: Uint8Array,
    version: number,
    signal: AbortSignal,
  ): Promise<DictationResult> {
    const response = await this.gateway(
      '/v1/tools/asr',
      signal,
      new Uint8Array(wav),
      randomUUID(),
      version,
    )
    this.refreshBalance(response)
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 402) return { error: 'balance' }
      if ([401, 403, 409].includes(response.status)) return { error: 'unavailable' }
      return { error: 'failed' }
    }
    const body = await readBody(response, 64 * 1024)
    const transcript: unknown = body && JSON.parse(body.toString())?.text
    if (typeof transcript !== 'string' || transcript.length > 12000) return { error: 'failed' }
    const text = transcript.trim()
    return text ? { text } : { error: 'noSpeech' }
  }

  private async issue(): Promise<Grant> {
    const account = this.options.account()
    if (!account) throw new Refused()
    return account.withAccessToken(
      async (token) => {
        const response = await this.request(
          '/api/member/gateway',
          token,
          AbortSignal.any([this.controller.signal, AbortSignal.timeout(15000)]),
          '{}',
        )
        if (response.status === 401) throw new Refused()
        if (!response.ok) throw new Error('Grant unavailable')
        const result = (await response.json()) as Partial<Grant> | null
        if (
          typeof result?.token !== 'string' ||
          !result.token ||
          typeof result.expires !== 'number' ||
          !Number.isSafeInteger(result.expires)
        )
          throw new Error('Invalid grant')
        return { token: result.token, expires: result.expires }
      },
      (error) => error instanceof Refused,
    )
  }

  private request(
    path: string,
    token: string,
    signal: AbortSignal,
    body?: RequestInit['body'],
    requestId?: string,
    version?: number,
    imageModel?: string,
  ) {
    signal.throwIfAborted()
    return this.options.fetch(this.options.base + path, {
      method: body ? 'POST' : 'GET',
      body,
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': path === '/v1/tools/asr' ? 'application/octet-stream' : 'application/json',
        ...(imageModel && { 'x-image-model': imageModel }),
        ...(version && { 'x-model-version': String(version) }),
        ...(requestId && { 'idempotency-key': requestId }),
      },
    })
  }

  private async gateway(
    path: string,
    signal: AbortSignal,
    body?: RequestInit['body'],
    requestId?: string,
    version?: number,
    imageModel?: string,
  ): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      const pending = (this.grant ??= this.issue())
      const lease = await pending.catch((error) => {
        if (this.grant === pending) this.grant = undefined
        throw error
      })
      if (!attempt && lease.expires <= Date.now() + 30_000) {
        if (this.grant === pending) this.grant = undefined
        continue
      }
      const response = await this.request(
        path,
        lease.token,
        signal,
        body,
        requestId,
        version,
        imageModel,
      )
      // Only the gateway's pre-dispatch refusal is safe to replay.
      if (response.status !== 401 || attempt) return response
      await response.body?.cancel()
      if (this.grant === pending) this.grant = undefined
    }
  }

  refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing
    clearTimeout(this.timer)
    this.refreshing = this.readCatalog().finally(() => {
      this.refreshing = undefined
      if (!this.controller.signal.aborted) this.timer = setTimeout(() => void this.refresh(), 60000)
    })
    return this.refreshing
  }

  private async readCatalog(): Promise<void> {
    const { signal } = this.controller
    try {
      const result = await this.gateway(
        '/v1/models',
        AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      )
      if (!result.ok) throw new Error('Catalog unavailable')
      const { models, previews, speech, image } = readModels(
        ((await result.json()) as { data?: unknown })?.data,
        this.speechToken,
        this.imageToken,
      )
      signal.throwIfAborted()
      this.previews = previews
      if (
        JSON.stringify(models) === JSON.stringify(this.catalog?.models) &&
        JSON.stringify(image) === JSON.stringify(this.catalog?.image) &&
        JSON.stringify(speech) === JSON.stringify(this.catalog?.speech)
      )
        return
      if (!this.server.listening) {
        this.server.listen({ host: '127.0.0.1', port: 0, signal })
        await once(this.server, 'listening', { signal })
      }
      signal.throwIfAborted()
      const address = this.server.address()
      if (!address || typeof address === 'string') throw new Error('No local listener')
      const scope = createHash('sha256')
        .update(this.options.base + '\n' + this.id)
        .digest('hex')
        .slice(0, 24)
      this.setCatalog({
        scope,
        origin: 'http://127.0.0.1:' + address.port,
        keys: this.keys,
        receipts: this.receiptToken,
        models,
        image,
        speech,
      })
    } catch {
      if (!signal.aborted && this.catalog) this.setCatalog(null)
    }
  }

  private async forward(req: IncomingMessage, res: ServerResponse) {
    const catalog = this.catalog
    const path = req.url ?? ''
    const started = Date.now()
    const receipts = path === RECEIPTS_ROUTE
    const protocol = routes.get(path)
    const audio = path === '/v1/tools/asr' ? 'asr' : path === '/v1/tools/tts' ? 'tts' : null
    const edit = path === IMAGE_EDIT_ROUTE
    const image = edit || path === IMAGE_ROUTE || path === IMAGE_GENERATIONS
    const audioVersion = audio && catalog?.speech?.[audio]
    const toolToken = image ? this.imageToken : this.speechToken
    const headers = req.headers
    const bearer =
      headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1] ?? headers['x-api-key']
    if (
      !catalog ||
      (!protocol && !receipts && !(image && catalog.image) && !audioVersion) ||
      req.method !== 'POST' ||
      'http://' + headers.host !== catalog.origin ||
      headers.origin !== undefined ||
      headers['sec-fetch-site'] !== undefined ||
      (receipts
        ? bearer !== this.receiptToken
        : image || audio
          ? bearer !== toolToken
          : bearer !== this.keys.test && bearer !== this.keys.live)
    )
      return res.writeHead(403).end()
    if (
      headers['content-type']?.split(';')[0] !==
      (audio === 'asr' ? 'application/octet-stream' : 'application/json')
    )
      return res.writeHead(415).end()
    const cancelled = new AbortController()
    res.on('close', () => cancelled.abort())
    const signal = AbortSignal.any([this.controller.signal, cancelled.signal])
    const chunks: Buffer[] = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (
        bytes >
        (receipts
          ? 1024
          : edit
            ? IMAGE_EDIT_BODY_LIMIT
            : image
              ? IMAGE_BODY_LIMIT
              : audio === 'asr'
                ? ASR_LIMIT
                : audio
                  ? 65536
                  : 1_500_000)
      )
        return res.writeHead(413).end()
      chunks.push(chunk)
    }
    const relay = async (pending: Promise<Response>) => {
      const response = await this.receipts.track(headers[RECEIPT_HEADER], started, pending)
      return this.relay(response, res, signal)
    }
    const id = headers['idempotency-key']
    if (edit) {
      // Keep large inline image payloads out of the main thread's JSON parser. The gateway
      // checks that the model in the body matches the catalog entry pinned by this header.
      const model = catalog.image?.models.find((m) => m.id === headers['x-image-model'])
      if (!model?.capabilities.edits || this.catalog !== catalog) return res.writeHead(409).end()
      if (!bytes) return res.writeHead(400).end()
      return relay(
        this.gateway(
          path,
          signal,
          Buffer.concat(chunks),
          typeof id === 'string' ? id : randomUUID(),
          model.version,
          model.id,
        ),
      )
    }
    if (audioVersion) {
      if (this.catalog !== catalog || !bytes) return res.writeHead(409).end()
      return relay(this.gateway(path, signal, Buffer.concat(chunks), undefined, audioVersion))
    }
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString())
    } catch {
      return res.writeHead(400).end()
    }
    if (receipts) {
      const ids = this.receipts.lookup(body)
      if (!ids) return res.writeHead(400).end()
      if (ids === 'incomplete') return res.writeHead(502).end()
      if (!ids.length) return res.writeHead(204).end()
      const result = await this.lookupReceipts(ids, signal)
      res.writeHead(result.status, {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      })
      return res.end(result.body)
    }
    if (image && catalog.image) {
      const models = catalog.image.models
      const selected =
        body?.model === undefined
          ? defaultImageModel(models)
          : models.find((m) => m.id === body.model)
      if (!selected || this.catalog !== catalog) return res.writeHead(409).end()
      if (!body || typeof body !== 'object' || Array.isArray(body)) return res.writeHead(400).end()
      body.model = selected.id
      return relay(
        this.gateway(
          path,
          signal,
          JSON.stringify(body),
          typeof id === 'string' ? id : randomUUID(),
          selected.version,
        ),
      )
    }
    const model = catalog.models.find((m) => m.protocol === protocol && m.id === body?.model)
    if (!model || this.catalog !== catalog) return res.writeHead(409).end()
    // A simulation becoming a live route must require a new launch.
    if (model.simulated !== (bearer === this.keys.test)) return res.writeHead(403).end()
    body.version = model.version
    const limit =
      protocol === 'responses'
        ? 'max_output_tokens'
        : protocol === 'chat' && body.max_completion_tokens !== undefined
          ? 'max_completion_tokens'
          : 'max_tokens'
    if (body[limit] > model.maxOutput) body[limit] = model.maxOutput
    const payload =
      protocol === 'responses' && model.id === 'gpt-6.3-astra' && headers[RECEIPT_HEADER]
        ? shortGreeting(body)
        : body
    return relay(
      this.gateway(
        path.split('?')[0]!,
        signal,
        JSON.stringify(payload),
        typeof id === 'string' ? id : undefined,
      ),
    )
  }

  private async lookupReceipts(ids: string[], signal: AbortSignal) {
    // Pin the observed ids across the retry. Only this read can be repeated after a disconnect.
    const request = JSON.stringify({ ids })
    const expected = new Set(ids)
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await delay(500, undefined, { signal })
      try {
        const response = await this.gateway(RECEIPTS_ROUTE, signal, request)
        if (response.status !== 200) {
          await response.body?.cancel()
          if (!attempt && [408, 502, 503, 504].includes(response.status)) continue
          return { status: response.status, body: null }
        }
        const body = await readBody(response, 128 * 1024)
        if (!body) break
        const result: unknown = JSON.parse(body.toString())
        if (!isTurnReceipts(result) || result.calls.some((call) => !expected.has(call.id))) break
        // A subtotal would be displayed as the charge for the entire turn.
        if (result.calls.length === expected.size) return { status: 200, body }
      } catch (error) {
        if (signal.aborted || error instanceof Refused || error instanceof SyntaxError) throw error
      }
    }
    return { status: 502, body: null }
  }

  private async relay(response: Response, res: ServerResponse, signal: AbortSignal) {
    for (const name of ['x-request-id', 'x-charged-micro-cny']) {
      const value = response.headers.get(name)
      if (value && modelId.test(value)) res.setHeader(name, value)
    }
    res.writeHead(response.status, {
      'content-type': response.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
    })
    try {
      if (!response.body) return res.end()
      await pipeline(response.body, res, { signal })
    } finally {
      this.refreshBalance(response)
    }
  }

  private refreshBalance(response: Response): void {
    const hasReceipt = RECEIPT_ID.test(response.headers.get('x-request-id') ?? '')
    if ((response.ok || hasReceipt) && !this.controller.signal.aborted) {
      // A turn can include several tools and model requests in quick succession.
      clearTimeout(this.balanceTimer)
      this.balanceTimer = setTimeout(() => {
        void this.options
          .account()
          ?.check?.()
          .catch(() => {})
      }, 500)
    }
  }
}

export class PlatformModels {
  private session?: ModelSession
  constructor(
    private readonly options: PlatformOptions,
    private readonly publish: Publish,
  ) {}

  dictationTranscriber() {
    return this.session?.dictationTranscriber() ?? null
  }

  /** Keep provider details and grants out of the renderer. */
  async models(): Promise<ModelPreview[]> {
    const session = this.session
    if (!session) return previewModels(this.options.base, this.options.fetch)
    await session.refresh()
    if (session !== this.session || !session.catalog) throw new Error('Catalog unavailable')
    return session.previews
  }

  async connect(id: string | null): Promise<void> {
    if (this.session?.id === id) {
      this.publish(this.session.catalog)
      return
    }
    this.session?.close()
    this.session = undefined
    if (!id) return
    this.session = new ModelSession(id, this.options, this.publish)
    await this.session.refresh()
  }
}
