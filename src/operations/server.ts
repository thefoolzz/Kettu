import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { once } from 'node:events'
import { WORK_ROUTE, worksRequest, profileWithStorage, type WorksEndpoint } from './sharing/api'
import { Works } from './sharing/works'
import { Access, type Principal } from './access'
import { DesktopAccount } from './desktop-account'
import { ProviderConnections, type ProviderTransport } from './provider-connections'
import { charge } from '@shared/operations-routing'
import { memberCatalog, memberModels } from './catalog'
import { mediaTool } from './media-tool'
import { multipartEdit } from './image'
import {
  DEFAULT_IMAGE_CAPABILITIES,
  IMAGE_BODY_LIMIT,
  IMAGE_EDITS,
  IMAGE_EDIT_ROUTE,
  IMAGE_EDIT_BODY_LIMIT,
  IMAGE_MODEL,
  IMAGE_ROUTE,
  IMAGE_GENERATIONS,
} from '@shared/generated-image'
import { responseText } from './responses'
import { check, Database, Fault, int, key, object, str, uid } from './database'
import type { ManagedRoutes } from './managed'
import { Gateway, RequestFault, type Channels, type GatewayInput } from './gateway'
import { RECEIPT_ID, RECEIPTS_ROUTE, RECEIPT_LIMIT } from '@shared/turn-receipts'
import { Ledger, latestRates } from './ledger'
import { dailyReport } from './reports'
import { Operations } from './staff'
import {
  isTextModel,
  textProtocols,
  type ModelPreview,
  type Protocol,
  type Rate,
} from '@shared/operations'

const protocolPaths: Record<Protocol, string> = {
  messages: '/v1/messages',
  chat: '/v1/chat/completions',
  responses: '/v1/responses',
}
const protocols = new Map<string, Protocol>(textProtocols.map((p) => [protocolPaths[p], p]))

// A local proxy and its gateway share a ledger but may run different catalog versions.
async function quoteImages(db: Database, catalog: { data?: unknown }) {
  if (!Array.isArray(catalog?.data)) return
  const missing = catalog.data.filter(
    (item) =>
      item?.protocol === 'image' &&
      item.ready === true &&
      item.simulated === false &&
      item.image_price_micro_cny === undefined,
  )
  if (!missing.length) return
  const rates = await memberModels(db)
  for (const item of missing) {
    const rate = rates.find(
      (r) =>
        r.protocol === 'image' &&
        r.model === item.id &&
        r.version === item.version &&
        r.ready &&
        r.enabled &&
        !r.simulated,
    )
    if (rate)
      item.image_price_micro_cny = charge(rate, { input: 0, output: 1, cached: 0, writes: 0 })
  }
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
async function bytesOf(req: IncomingMessage, type: string, limit: number) {
  check(req.headers['content-type']?.split(';')[0] === type, 'invalid', 415)
  const buffer: Buffer[] = []
  let len = 0
  for await (const chunk of req) {
    len += chunk.length
    check(len <= limit, 'invalid', 413)
    buffer.push(chunk)
  }
  return Buffer.concat(buffer)
}
async function readBody(req: IncomingMessage, type: string, limit: number) {
  return (await bytesOf(req, type, limit)).toString('utf8')
}
async function read(req: IncomingMessage, limit = 1_500_000) {
  const text = await readBody(req, 'application/json', limit)
  try {
    return object(JSON.parse(text))
  } catch {
    throw new Fault('invalid')
  }
}
async function readEdit(req: IncomingMessage) {
  const type = req.headers['content-type'] ?? ''
  if (type.split(';')[0] !== 'multipart/form-data') return read(req, IMAGE_EDIT_BODY_LIMIT)
  const bytes = await bytesOf(req, 'multipart/form-data', IMAGE_EDIT_BODY_LIMIT)
  try {
    const form = await new Response(bytes, { headers: { 'content-type': type } }).formData()
    return await multipartEdit(form)
  } catch {
    throw new Fault('invalid')
  }
}

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}
const memberPage = /^\/(?:zh-CN\/)?(?:signin\/app|account(?:\/(?:points|devices))?)\/$/
async function site(res: ServerResponse, root: string, path: string) {
  const file =
    path === '/' || path === '/admin' || memberPage.test(path) ? 'index.html' : path.slice(1)
  check(file === 'index.html' || /^assets\/[a-zA-Z0-9_.-]+$/.test(file), 'missing', 404)
  const type = mime[extname(file)]
  check(type, 'missing', 404)
  const data = await readFile(join(root, file)).catch(() => null)
  check(data, 'missing', 404)
  res.writeHead(200, { 'Content-Type': type })
  res.end(data)
}
function authorization(req: IncomingMessage) {
  return req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1] ?? ''
}

export async function operationsServer(
  db: Database,
  root: string,
  options: {
    saveInitialPassword: (password: string) => Promise<void>
    providerKey?: Buffer
    providerTransport?: ProviderTransport
    channels?: Channels
    managed?: ManagedRoutes
    works?: WorksEndpoint
    worksOnly?: boolean
    siteOrigin?: string
    gatewayOrigin?: string
    transport?: typeof fetch
    publicHost?: string
    publishRoutes?: boolean
  },
) {
  const {
    channels = {},
    transport = fetch,
    publicHost = '127.0.0.1',
    publishRoutes = true,
    worksOnly = false,
  } = options
  const ledger = new Ledger(db)
  const access = new Access(db)
  const desktop = new DesktopAccount(access, ledger)
  const providers = new ProviderConnections(db, options.providerKey, options.providerTransport)
  const admin = new Operations(ledger, access, publicHost === '127.0.0.1' ? providers : undefined)
  const gateway = new Gateway(ledger, channels, transport, options.managed, providers)
  async function generate(actor: Principal, input: GatewayInput & { task: string }) {
    if (!options.gatewayOrigin) return gateway.run(input)
    const url = options.gatewayOrigin + protocolPaths[input.protocol]
    const response = await access.withGateway(actor, (token) =>
      transport(url, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          'idempotency-key': input.requestKey,
          'x-task-id': input.task,
        },
        body: JSON.stringify(input.body),
        redirect: 'error',
        signal: AbortSignal.any([input.signal, AbortSignal.timeout(185_000)]),
      }),
    )
    const id = response.headers.get('x-request-id')
    const result = await response
      .json()
      .then(object)
      .catch(() => null)
    if (!response.ok || !result) {
      if (response.status === 402) throw new Fault('balance', 402)
      const error = typeof result?.error === 'string' ? result.error : 'upstream'
      if (id && RECEIPT_ID.test(id)) throw new RequestFault(error, id)
      throw new Fault(error, response.ok ? 502 : response.status)
    }
    check(id && RECEIPT_ID.test(id), 'upstream', 502)
    return { id, result }
  }
  if (worksOnly) {
    check(options.works instanceof Works, 'writer_store_required')
  } else {
    await access.initialize(options.saveInitialPassword)
    if (publishRoutes) await gateway.initialize()
    await ledger.maintain()
  }
  const limiter = new Map<string, number>()
  let windowStart = db.now()
  const limit = (bucket: string, max: number) => {
    if (db.now() - windowStart >= 60_000) {
      limiter.clear()
      windowStart = db.now()
    }
    const count = limiter.get(bucket) ?? 0
    check(count < max, 'rateLimit', 429)
    limiter.set(bucket, count + 1)
  }
  async function route(req: IncomingMessage, res: ServerResponse) {
    const host = publicHost + ':' + req.socket.localPort
    const probe =
      req.url === '/health' &&
      req.method === 'GET' &&
      req.headers.host === '127.0.0.1:' + req.socket.localPort
    const origin = probe ? 'http://' + host : (options.siteOrigin ?? 'http://' + host)
    check(
      (req.headers.host === new URL(origin).host || probe) &&
        (!req.headers.origin || req.headers.origin === origin),
      'forbidden',
      403,
    )
    const url = new URL(req.url ?? '/', origin)
    check(url.origin === origin, 'forbidden', 403)
    const path = url.pathname
    check(
      !req.headers['sec-fetch-site'] ||
        ['same-origin', 'none'].includes(req.headers['sec-fetch-site']) ||
        (req.method === 'GET' &&
          (req.url === '/admin' || memberPage.test(path)) &&
          req.headers['sec-fetch-mode'] === 'navigate'),
      'forbidden',
      403,
    )
    const get = req.method === 'GET'
    const post = req.method === 'POST'
    const bearer = authorization(req)
    const cancel = new AbortController()
    res.once('close', () => {
      if (!res.writableFinished) cancel.abort()
    })
    const signal = cancel.signal
    if (get && path === '/health') {
      if (worksOnly) await db.one('SELECT id FROM cloud_works LIMIT 1')
      else await db.get('SELECT 1')
      return json(res, {
        ok: true,
        testPayments: ledger.checkout.test,
        environment: process.env.KETTU_OPS_ENV,
        works: options.works instanceof Works ? 'writer' : options.works ? 'proxy' : null,
      })
    }
    if (WORK_ROUTE.test(path)) {
      const actor = await access.actor(bearer, 'member', 'invalid_token')
      check(publicHost === '127.0.0.1' || origin.startsWith('https://'), 'https_required', 403)
      limit('works:' + actor.user, 600)
      return json(res, await worksRequest(options.works, actor, bearer, path, req, bytesOf, signal))
    }
    check(!worksOnly, 'missing', 404)
    if (get && path === '/api/models') {
      const models = await memberModels(db)
      const preview: ModelPreview[] = models
        .filter((m) => isTextModel(m.protocol) && m.ready)
        .map((m) => ({
          id: m.model,
          name: m.name ?? m.model,
          contextWindow: m.contextWindow ?? null,
        }))
      return json(res, preview)
    }
    if (post && path === '/api/staff/login') {
      limit('staff', 20)
      return json(res, await access.signInStaff(await read(req)))
    }
    if (path.startsWith('/api/staff/')) {
      const body = post ? await read(req) : {}
      const actor = await access.staff(bearer)
      if (get && path === '/api/staff/data')
        return json(res, await admin.read(actor, url.searchParams))
      if (post && path === '/api/staff/provider-models') {
        check(actor.role === 'owner' || actor.role === 'operator', 'forbidden', 403)
        limit('providerModels:' + actor.user, 30)
        return json(res, await providers.models(body, signal))
      }
      if (post && path === '/api/staff/password') {
        limit('password:' + actor.user, 10)
        await access.changePassword(bearer, body)
        return json(res, { ok: true })
      }
      if (post && path === '/api/staff/logout') {
        await access.revoke(actor.id, actor.user, 'staff')
        return json(res, { ok: true })
      }
      if (post && (path === '/api/staff/command' || path === '/api/staff/report')) {
        try {
          if (path === '/api/staff/report') {
            limit('report:' + actor.user, 10)
            return json(res, await dailyReport(db, actor, body))
          }
          if (
            body.action === 'staff' ||
            body.action === 'newStaff' ||
            body.action === 'resetPassword'
          ) {
            limit('manageStaff:' + actor.user, 30)
            await access.manageStaff(bearer, body)
            return json(res, { ok: true })
          }
          const reviewId = await db.transaction(async () =>
            admin.command(await access.staff(bearer), body),
          )
          return json(res, { ok: true, reviewId })
        } catch (error) {
          if (error instanceof Fault) await db.audit(actor.user, 'denied', actor.id, error.message)
          throw error
        }
      }
    }
    if (post && path === '/api/oauth/authorize') {
      limit('login', 30)
      return json(res, await desktop.authorize(await read(req, 16_384)))
    }
    if (post && (path === '/api/oauth/token' || path === '/api/oauth/revoke')) {
      limit('oauth', 120)
      const form = new URLSearchParams(
        await readBody(req, 'application/x-www-form-urlencoded', 4096),
      )
      for (const field of form.keys()) check(form.getAll(field).length === 1, 'invalid_request')
      if (path === '/api/oauth/token') return json(res, await desktop.token(form))
      await desktop.revoke(form)
      return json(res, { ok: true })
    }
    if (path === '/api/v1/me' || path.startsWith('/api/v1/me/')) {
      const actor = await access.actor(bearer, 'member', 'invalid_token')
      if (get && path === '/api/v1/me')
        return json(
          res,
          await profileWithStorage(
            await desktop.profile(actor.user),
            options.works,
            actor.user,
            bearer,
          ),
        )
      if (get && path === '/api/v1/me/clients')
        return json(res, { clients: await desktop.clients(actor) })
      if (req.method === 'PATCH' && path === '/api/v1/me/clients/current') {
        await desktop.updateClient(actor, await read(req, 4096))
        return json(res, { ok: true })
      }
    }
    if (post && path === '/api/member/login') {
      limit('login', 30)
      const body = await read(req)
      const action = key(body.kind)
      check(action === 'signIn' || action === 'signUp')
      const token = await access.signIn(
        action,
        body.email,
        body.password,
        body.device === 'desktop' ? 'desktop' : 'browser',
      )
      return json(res, { token })
    }
    if (path.startsWith('/api/member/')) {
      const body = post ? await read(req) : {}
      const actor = await access.actor(bearer, 'member')
      const user = actor.user
      if (get && path === '/api/member/me') return json(res, await admin.snapshot(user))
      if (post && path === '/api/member/logout') {
        await access.revoke(actor.id, user)
        return json(res, { ok: true })
      }
      if (post && path === '/api/member/gateway') {
        limit('token:' + user, 10)
        return json(res, { token: await access.gateway(actor), expires: db.now() + 1800000 })
      }
      if (post && path === '/api/member/action') {
        limit('member:' + user, 90)
        const kind = key(body.kind)
        let output: string | undefined
        let requestId: string | undefined
        switch (kind) {
          case 'spendPack':
            check(typeof body.enabled === 'boolean')
            await db.transaction(async () => {
              await db.set('spendPack:' + user, body.enabled ? 'yes' : '')
              await db.audit(user, 'spendPack', user, body.enabled ? 'enabled' : 'disabled')
            })
            break
          case 'order':
            await ledger.order(user, key(body.sku), int(body.version, 1), key(body.key))
            break
          case 'pay':
            await ledger.payLocal(user, key(body.id))
            break
          case 'cancel':
            check(
              (
                await db.run(
                  `UPDATE orders SET state='cancelled' WHERE id=? AND "user"=? AND state='pending'`,
                  key(body.id),
                  user,
                )
              ).changes,
              'stale',
              409,
            )
            break
          case 'revoke': {
            const id = key(body.id)
            await access.revoke(id, user)
            if (id === actor.id) throw new Fault('unauthorized', 401)
            break
          }
          case 'media':
            requestId = await ledger.media(user, body)
            break
          case 'cancelMedia':
            await ledger.cancelMedia(user, key(body.id))
            break
          case 'generate': {
            const model = key(body.model)
            const rate = await db.get<Rate>(latestRates + ' AND model=?', model)
            check(isTextModel(rate.protocol), 'protocol')
            check(rate.version === body.version, 'estimateChanged', 409)
            const prompt = str(body.prompt, 32000)
            const limit = int(body.maxOutput, 1, rate.maxOutput)
            const run = await generate(actor, {
              user,
              protocol: rate.protocol,
              signal,
              task: key(body.task),
              requestKey: key(body.key),
              body:
                rate.protocol === 'responses'
                  ? { model, version: rate.version, input: prompt, max_output_tokens: limit }
                  : {
                      model,
                      version: rate.version,
                      messages: [{ role: 'user', content: prompt }],
                      max_tokens: limit,
                    },
            })
            requestId = run.id
            const result = run.result
            const content =
              rate.protocol === 'responses'
                ? responseText(result)
                : rate.protocol === 'messages'
                  ? (result?.content as { text?: string }[])?.map((c) => c.text ?? '').join('')
                  : (result?.choices as { message: { content: string } }[])?.[0]?.message?.content
            output = typeof content === 'string' ? content : ''
            break
          }
          default:
            throw new Fault('invalid')
        }
        return json(res, { profile: await admin.snapshot(user), output, requestId })
      }
    }
    if (path.startsWith('/v1/')) {
      const token = bearer || String(req.headers['x-api-key'] ?? '')
      const actor = await access.actor(token, 'gateway')
      const user = actor.user
      limit('gateway:' + user, 90)
      if (post && path === RECEIPTS_ROUTE) {
        const { ids } = await read(req, 16384)
        check(
          Array.isArray(ids) &&
            ids.length > 0 &&
            ids.length <= RECEIPT_LIMIT &&
            ids.every((id) => typeof id === 'string' && RECEIPT_ID.test(id)),
        )
        const calls = await db.all(
          'SELECT id,model,state,reserved AS "reservedMicroCny", charged AS "chargedMicroCny" FROM requests WHERE "user"=? AND id IN (' +
            ids.map(() => '?').join(',') +
            ') ORDER BY at,id',
          user,
          ...ids,
        )
        return json(res, { calls })
      }
      const edit = post && (path === IMAGE_EDITS || path === IMAGE_EDIT_ROUTE)
      const image = edit
        ? await readEdit(req)
        : post && (path === IMAGE_ROUTE || path === IMAGE_GENERATIONS)
          ? await read(req, IMAGE_BODY_LIMIT)
          : undefined
      const imageModel = image
        ? key(image.model === undefined ? IMAGE_MODEL : image.model)
        : undefined
      if (edit && path === IMAGE_EDIT_ROUTE) check(imageModel === req.headers['x-image-model'])
      if (imageModel && options.gatewayOrigin && !gateway.managed.has(imageModel)) {
        const rate = await db.one<Rate>(latestRates + ' AND model=?', imageModel)
        check(rate?.protocol === 'image' && !rate.simulated, 'invalid')
      }
      const media = !!image || path === '/v1/tools/asr' || path === '/v1/tools/tts'
      // A local image route can use its own network and credential, but shares the test ledger.
      if (
        options.gatewayOrigin &&
        !(imageModel && gateway.managed.get(imageModel)?.image) &&
        ((get && path === '/v1/models') || (post && (protocols.has(path) || media)))
      ) {
        const asr = path === '/v1/tools/asr'
        const type = asr ? 'application/octet-stream' : 'application/json'
        const headers = new Headers({ authorization: 'Bearer ' + token, 'content-type': type })
        if (edit && path === IMAGE_EDIT_ROUTE && imageModel)
          headers.set('x-image-model', imageModel)
        for (const name of ['idempotency-key', 'x-task-id', 'x-model-version']) {
          if (req.headers[name]) headers.set(name, key(req.headers[name]))
        }
        const upstream = await transport(options.gatewayOrigin + path, {
          method: req.method,
          headers,
          redirect: 'error',
          signal,
          body: image
            ? JSON.stringify(image)
            : post
              ? await bytesOf(req, type, asr ? 8 * 1024 * 1024 : 1500000)
              : undefined,
        })
        if (get && path === '/v1/models' && upstream.ok) {
          const catalog = (await upstream.json()) as { data?: unknown }
          // A missing quote should leave the gateway catalog usable.
          await quoteImages(db, catalog).catch(() => {})
          return json(res, catalog)
        }
        for (const name of ['content-type', 'x-request-id', 'x-charged-micro-cny']) {
          const value = upstream.headers.get(name)
          if (value) res.setHeader(name, value)
        }
        res.statusCode = upstream.status
        if (!upstream.body) return res.end()
        return pipeline(upstream.body, res, { signal })
      }
      if (post && media) {
        const input =
          image ??
          (path.endsWith('/asr')
            ? await bytesOf(req, 'application/octet-stream', 8 * 1024 * 1024)
            : await read(req, 65536))
        const { id, result, mime, charged } = await mediaTool(
          gateway,
          transport,
          user,
          key(req.headers['idempotency-key'] ?? uid('K')),
          signal,
          input,
          imageModel,
          String(req.headers['x-model-version'] ?? ''),
          edit,
        )
        res.setHeader('X-Request-Id', id)
        res.setHeader('X-Charged-Micro-Cny', String(charged))
        if (!Buffer.isBuffer(result)) return json(res, result)
        if (path === IMAGE_GENERATIONS || path === IMAGE_EDITS)
          return json(res, {
            created: Math.floor(db.now() / 1000),
            data: [{ b64_json: result.toString('base64') }],
          })
        res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-store' })
        return res.end(result)
      }
      const body = post ? await read(req) : {}
      if (get && path === '/v1/models') {
        const [{ models, connected: custom }, member] = await Promise.all([
          memberCatalog(db),
          ledger.member(user),
        ])
        return json(res, {
          object: 'list',
          has_more: false,
          data: await Promise.all(
            models.map(async (m) => {
              const connected = providers.available && custom.has(m.model)
              return {
                id: m.model,
                type: 'model',
                display_name: m.name ?? m.model,
                image_price_micro_cny:
                  m.protocol === 'image'
                    ? charge(m, { input: 0, output: 1, cached: 0, writes: 0 })
                    : undefined,
                image_capabilities:
                  connected && m.protocol === 'image'
                    ? DEFAULT_IMAGE_CAPABILITIES
                    : gateway.managed.get(m.model)?.image?.capabilities,
                version: m.version,
                ready:
                  m.ready &&
                  !member.locked &&
                  (!m.premium || member.memberUntil > db.now()) &&
                  (!!m.simulated ||
                    connected ||
                    (isTextModel(m.protocol)
                      ? !!(await gateway.liveProvider(m.model, m.protocol))
                      : gateway.managed.get(m.model)?.rate.protocol === m.protocol)),
                max_output_tokens: m.maxOutput,
                context_window: m.contextWindow ?? null,
                simulated: !!m.simulated,
                object: 'model',
                owned_by: 'platform',
                protocol: m.protocol,
              }
            }),
          ),
        })
      }
      if (post && path === '/v1/media/jobs') {
        const id = await ledger.media(user, {
          ...body,
          key: key(req.headers['idempotency-key'] ?? uid('K')),
          task: key(req.headers['x-task-id'] ?? uid('T')),
        })
        res.setHeader('X-Request-Id', id)
        const job = await ledger.mediaReceipt(user, id)
        return json(res, job, job.state === 'reserved' ? 202 : 200)
      }
      const jobPath = /^\/v1\/media\/jobs\/(R-[a-f0-9]{20})(\/cancel)?$/.exec(path)
      if (jobPath && ((get && !jobPath[2]) || (post && jobPath[2]))) {
        const id = jobPath[1]!
        await ledger.finishMedia()
        if (post) await ledger.cancelMedia(user, id)
        return json(res, await ledger.mediaReceipt(user, id))
      }
      const protocol = protocols.get(path)
      if (post && protocol) {
        const requestKey = key(req.headers['idempotency-key'] ?? uid('K'))
        const task = key(req.headers['x-task-id'] ?? uid('T'))
        const run = await gateway.run({
          user,
          body,
          protocol,
          signal,
          task,
          requestKey,
          send: async (event, id) => {
            if (!res.headersSent)
              res.writeHead(200, {
                'Content-Type': 'text/event-stream; charset=utf-8',
                'X-Request-Id': id,
              })
            const chunk =
              (event.event ? 'event: ' + event.event + '\n' : '') + 'data: ' + event.data + '\n\n'
            if (!res.write(chunk)) await once(res, 'drain', { signal })
          },
        })
        if (body.stream) return res.end()
        res.setHeader('X-Request-Id', run.id)
        return json(res, run.result)
      }
    }
    if (get) return site(res, root, path)
    throw new Fault('missing', 404)
  }
  const server = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    )
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.destroy()
        return
      }
      const fault = error instanceof Fault ? error : new Fault('internal', 500)
      if (fault instanceof RequestFault) res.setHeader('X-Request-Id', fault.requestId)
      if (fault.status === 500)
        console.error('Operations request failed', error instanceof Error ? error.name : 'Error')
      // The protocol bridge forwards the message to the desktop's out-of-credit handler.
      if (fault.message === 'balance' && protocols.has(req.url?.split('?')[0] ?? '')) {
        return json(
          res,
          {
            error: {
              type: 'insufficient_balance_error',
              code: 'balance',
              message: 'Insufficient balance',
            },
          },
          fault.status,
        )
      }
      json(res, { error: fault.message }, fault.status)
    })
  })
  server.requestTimeout = 30_000
  server.headersTimeout = 15_000
  const timer = setInterval(async () => {
    try {
      if (!worksOnly) await ledger.maintain()
      if (options.works instanceof Works) await options.works.clean()
    } catch {
      console.error('Operations reconciliation failed')
    }
  }, 60_000)
  timer.unref()
  server.once('close', () => clearInterval(timer))
  if (!worksOnly) {
    const mediaTimer = setInterval(async () => {
      try {
        await ledger.finishMedia()
      } catch {
        console.error('Operations video settlement failed')
      }
    }, 1000)
    mediaTimer.unref()
    server.once('close', () => clearInterval(mediaTimer))
  }
  return { server, access, ledger, admin, gateway }
}
