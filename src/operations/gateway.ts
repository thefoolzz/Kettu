import { createHash } from 'node:crypto'
import { isTextModel, textProtocols, type Protocol, type Rate } from '@shared/operations'
import {
  completedUsage,
  responseExample,
  responseInputEstimate,
  responsePayload,
} from './responses'
import { installRoutes, type ManagedRoutes } from './managed'
import type { ProviderConnections } from './provider-connections'
import { isChatDemo, plan } from './catalog'
import { check, Fault, int, key, object, uid } from './database'
import { latestRates, Ledger, type Meter } from './ledger'

// The client can look up the hold even when no stream event reached it.
export class RequestFault extends Fault {
  constructor(
    code: string,
    readonly requestId: string,
  ) {
    super(code, 502)
  }
}

export interface Provider {
  endpoint: string
  secret: string
  streamOnly?: boolean
  model: string
}
export type Channels = Partial<Record<Protocol, Provider>>
export function channelsFromEnvironment(env: NodeJS.ProcessEnv): Channels {
  const channels: Channels = {}
  const prefixes = {
    messages: 'KETTU_OPS_CLAUDE_',
    chat: 'KETTU_OPS_OPENAI_',
    responses: 'KETTU_OPS_RESPONSES_',
  }
  for (const protocol of textProtocols) {
    const prefix = prefixes[protocol]
    const endpoint = env[prefix + 'URL']
    const secret = env[prefix + 'KEY']
    const model = env[prefix + 'MODEL']
    if (!endpoint && !secret && !model) continue
    check(endpoint && secret && model, 'configuration')
    const url = new URL(endpoint)
    check(
      url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash,
      'configuration',
    )
    channels[protocol] = { endpoint: url.href, secret, model }
  }
  return channels
}

function readTokens(n: unknown) {
  return int(n, 0, 10_000_000)
}
export function tokens(protocol: Protocol, usage: unknown): Meter {
  const u = object(usage)
  if (protocol !== 'messages') {
    const details = protocol === 'chat' ? u.prompt_tokens_details : u.input_tokens_details
    const cached = readTokens(object(details ?? {}).cached_tokens ?? 0)
    const total = readTokens(protocol === 'chat' ? u.prompt_tokens : u.input_tokens)
    const writes = readTokens(object(details ?? {}).cache_write_tokens ?? 0)
    check(cached + writes <= total, 'usage')
    const output = readTokens(protocol === 'chat' ? u.completion_tokens : u.output_tokens)
    return { input: total - cached - writes, cached, output, writes }
  }
  return {
    input: readTokens(u.input_tokens),
    output: readTokens(u.output_tokens),
    cached: readTokens(u.cache_read_input_tokens ?? 0),
    writes: readTokens(u.cache_creation_input_tokens ?? 0),
  }
}

type Payload = Record<string, unknown>
export type ChannelEvent = { event?: string; data: string }
export interface GatewayInput {
  user: string
  protocol: Protocol
  body: Payload
  requestKey: string
  task?: string
  signal: AbortSignal
  send?: (event: ChannelEvent, id: string) => Promise<void>
}

function example(protocol: Protocol, id: string, model: string, limit: number, bytes: number) {
  const text = 'Kettu · Local model preview'.slice(0, limit)
  const input = Math.ceil(bytes / 3)
  const output = Math.min(limit, 8)
  if (protocol === 'responses') return responseExample(id, model, text, input, output)
  const usage =
    protocol === 'messages'
      ? { input_tokens: input, output_tokens: output }
      : { prompt_tokens: input, completion_tokens: output, total_tokens: input + output }
  const base = {
    id,
    model,
    role: 'assistant',
    type: 'message',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage,
  }
  const chunk = {
    id,
    model,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
  }
  if (protocol === 'chat') {
    return {
      result: {
        ...chunk,
        object: 'chat.completion',
        choices: [
          { index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' },
        ],
        usage,
      },
      events: [
        {
          data: JSON.stringify({
            ...chunk,
            choices: [
              { index: 0, delta: { role: 'assistant', content: text }, finish_reason: null },
            ],
          }),
        },
        {
          data: JSON.stringify({
            ...chunk,
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          }),
        },
        { data: JSON.stringify({ ...chunk, choices: [], usage }) },
        { data: '[DONE]' },
      ],
    }
  }
  const events = [
    {
      type: 'message_start',
      message: {
        ...base,
        content: [],
        stop_reason: null,
        usage: { input_tokens: input, output_tokens: 0 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: output },
    },
    { type: 'message_stop' },
  ].map((e) => ({ event: e.type, data: JSON.stringify(e) }))
  return { result: base, events }
}

// Forward only a complete server-sent event. Usage can arrive in different chunks from text.
async function streamResponse(
  response: Response,
  protocol: Protocol,
  model: string,
  send: (e: ChannelEvent) => Promise<void>,
) {
  check(response.body, 'upstream', 502)
  const decoder = new TextDecoder()
  let pending = ''
  let usage: Payload = {}
  let metered = false
  for await (const bytes of response.body) {
    pending += decoder.decode(bytes, { stream: true })
    check(pending.length <= 4_000_000, 'upstream', 502)
    pending = pending.replaceAll('\r\n', '\n')
    let end: number
    while ((end = pending.indexOf('\n\n')) >= 0) {
      const lines = pending.slice(0, end).split('\n')
      pending = pending.slice(end + 2)
      const data = lines
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (!data) continue
      if (data === '[DONE]' && protocol === 'chat') {
        check(metered, 'usage', 502)
        return { meter: tokens(protocol, usage), terminal: { data } }
      }
      const json = object(JSON.parse(data))
      check(!json.error && json.type !== 'error', 'upstream', 502)
      if (protocol === 'responses') {
        const event = key(json.type)
        check(event.startsWith('response.') && event !== 'response.failed', 'upstream', 502)
        if (json.response) object(json.response).model = model
        if (event === 'response.completed' || event === 'response.incomplete') {
          // A provider may keep the HTTP connection open after its terminal event.
          const completed = object(json.response)
          const meter = tokens(protocol, completedUsage(completed, model))
          return { meter, completed, terminal: { event, data: JSON.stringify(json) } }
        }
        await send({ event, data: JSON.stringify(json) })
      } else if (protocol === 'messages') {
        if (json.type === 'message_start') {
          const message = object(json.message)
          if ('model' in message) message.model = model
          usage = object(message.usage)
        }
        if (json.type === 'message_delta' && json.usage) {
          usage = { ...usage, ...object(json.usage) }
          metered = true
        }
        if (json.type === 'message_stop') {
          check(metered, 'usage', 502)
          return {
            meter: tokens(protocol, usage),
            terminal: { event: json.type, data: JSON.stringify(json) },
          }
        }
        await send({ event: key(json.type), data: JSON.stringify(json) })
      } else {
        if ('model' in json) json.model = model
        if (json.usage) {
          usage = object(json.usage)
          metered = true
        }
        await send({ data: JSON.stringify(json) })
      }
    }
  }
  throw new Fault('usage', 502)
}

function requestPayload(body: Payload, protocol: Protocol, maxOutput: number) {
  check(body.stream === undefined || typeof body.stream === 'boolean')
  check(body.n === undefined || body.n === 1)
  if (protocol === 'responses') return responsePayload(body, maxOutput)
  check(Array.isArray(body.messages) && body.messages.length > 0 && body.messages.length <= 1000)
  const payload: Payload = { messages: body.messages, stream: !!body.stream }
  const limit = int(
    body.max_completion_tokens ?? body.max_tokens ?? Math.min(1024, maxOutput),
    1,
    maxOutput,
  )
  const fields =
    protocol === 'messages'
      ? ['system', 'stop_sequences', 'thinking', 'top_k', 'output_config']
      : ['stop', 'response_format', 'frequency_penalty', 'presence_penalty', 'reasoning_effort']
  for (const field of [...fields, 'tools', 'tool_choice', 'temperature', 'top_p']) {
    if (body[field] !== undefined) payload[field] = body[field]
  }
  if (protocol === 'chat' && body.stream) payload.stream_options = { include_usage: true }
  if (protocol === 'chat' && body.max_completion_tokens !== undefined)
    payload.max_completion_tokens = limit
  else payload.max_tokens = limit
  return { payload, limit }
}

function routeId(provider: Provider) {
  return createHash('sha256')
    .update(JSON.stringify([provider.endpoint, provider.model]))
    .digest('hex')
}

export class Gateway {
  readonly channels: Channels
  readonly ledger: Ledger
  private readonly transport: typeof fetch
  constructor(
    ledger: Ledger,
    channels: Channels = {},
    transport: typeof fetch = fetch,
    readonly managed: ManagedRoutes = new Map(),
    readonly providers?: ProviderConnections,
  ) {
    this.channels = channels
    this.ledger = ledger
    this.transport = transport
  }
  // Local and test processes share prices. Only dispatch to the route that published this version.
  async liveProvider(model: string, protocol: Protocol) {
    const route = this.managed.get(model)
    if (route?.rate.protocol === protocol)
      return { endpoint: route.endpoint, secret: route.secret, model, streamOnly: route.streamOnly }
    const provider = this.channels[protocol]
    if (provider && (await this.ledger.db.config('route:' + model)) === routeId(provider))
      return provider
    return undefined
  }
  async connected(rate: Pick<Rate, 'model' | 'version' | 'simulated'>) {
    if (rate.simulated || !this.providers?.available || this.managed.has(rate.model)) return false
    return !!(await plan(this.ledger.db, rate))?.routes[0]?.connected
  }
  async initialize() {
    const { ledger, channels } = this
    const db = ledger.db
    const managedChat = [...this.managed.values()].some(({ rate }) => isTextModel(rate.protocol))
    await db.transaction(async () => {
      await installRoutes(ledger, this.managed)
      for (const rate of await db.all<Rate>(latestRates)) {
        // A reviewed local model must never inherit the service's live protocol settings.
        if (!isTextModel(rate.protocol) || (await plan(db, rate))) continue
        const provider = channels[rate.protocol]
        // Preserve later versions, including explicit reactivation by an operator.
        if (managedChat && !provider && rate.version === 1 && rate.enabled && isChatDemo(rate)) {
          await ledger.pause(rate.model)
          await db.audit('gateway', 'pause', rate.model, 'Managed chat replaced the seeded demo')
          continue
        }
        const simulated = provider ? 0 : 1
        const route = provider ? routeId(provider) : ''
        const key = 'route:' + rate.model
        if (rate.simulated !== simulated || (await db.config(key)) !== route) {
          await ledger.rate({ ...rate, simulated })
          await db.set(key, route)
          await db.audit(
            'gateway',
            'routeChanged',
            rate.model,
            JSON.stringify({ version: rate.version + 1, simulated }),
          )
        }
      }
      // Retire account and model grants persisted by older gateways.
      await db.run("DELETE FROM config WHERE name LIKE 'live:%'")
    })
  }
  async run(args: GatewayInput) {
    const { body, protocol, user, requestKey, signal, send } = args
    const db = this.ledger.db
    const model = key(body.model)
    const r = await db.get<Rate>(latestRates + ' AND model=?', model)
    check(body.version === undefined || body.version === r.version, 'estimateChanged', 409)
    check(r.protocol === protocol, 'protocol')
    check(!body.stream || send)
    const { payload, limit } = requestPayload(body, protocol, r.maxOutput)
    const connected = await this.connected(r)
    let provider: Provider | undefined =
      r.simulated || connected ? undefined : await this.liveProvider(model, protocol)
    check(r.simulated || provider || connected, 'configuration', 503)
    // Reserve on the public model name used in the user's estimate, regardless of provider aliases.
    payload.model = model
    const publicBody = JSON.stringify(payload)
    const bytes = Buffer.byteLength(publicBody)
    const buffered = protocol === 'responses' && (connected || provider?.streamOnly) && !body.stream
    if (buffered) payload.stream = true
    if (provider) payload.model = provider.model
    let encoded = provider ? JSON.stringify(payload) : publicBody
    check(Buffer.byteLength(encoded) < 1_500_000, 'invalid', 413)
    const { id, rate, outputLimit, dispatch } = await this.ledger.reserve(
      user,
      model,
      requestKey,
      args.task ?? uid('T'),
      bytes + 128,
      limit,
      r.version,
      protocol === 'responses' && (connected || (this.managed.has(model) && provider))
        ? responseInputEstimate(payload, bytes)
        : undefined,
    )
    if (outputLimit !== limit) {
      payload.max_output_tokens = outputLimit
      if (!connected) encoded = JSON.stringify(payload)
    }
    const started = db.now()
    let firstByte: number | null = null
    let meter: Meter | undefined
    let terminal: ChannelEvent | undefined
    let charged: number
    let result: Payload | undefined
    let dispatched = false
    try {
      signal.throwIfAborted()
      if (connected) {
        provider = await this.providers!.resolve(protocol, dispatch)
        encoded = JSON.stringify({ ...payload, model: provider.model })
        check(Buffer.byteLength(encoded) < 1_500_000, 'invalid', 413)
      }
      if (!provider) {
        const sample = example(protocol, id, model, limit, bytes)
        result = sample.result
        if (body.stream && send)
          for (const event of sample.events) {
            signal.throwIfAborted()
            await send(event, id)
          }
        firstByte = db.now() - started
        meter = tokens(protocol, result.usage)
      } else {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (protocol === 'messages') {
          headers['anthropic-version'] = '2023-06-01'
          headers['x-api-key'] = provider.secret
        } else headers.authorization = 'Bearer ' + provider.secret
        dispatched = true
        const sendRequest = connected ? this.providers!.send : this.transport
        const res = await sendRequest(provider.endpoint, {
          method: 'POST',
          headers,
          body: encoded,
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
        })
        if (!res.ok) {
          if ([400, 401, 403, 404, 413, 422, 429].includes(res.status)) dispatched = false
          await res.body?.cancel()
          throw new Fault('upstream', 502)
        }
        if (payload.stream) {
          const received = await streamResponse(res, protocol, model, async (event) => {
            firstByte ??= db.now() - started
            if (!buffered && send) await send(event, id)
          })
          meter = received.meter
          if (buffered) result = received.completed
          else terminal = received.terminal
        } else {
          result = object(await res.json())
          firstByte = db.now() - started
          check(!result.error, 'upstream', 502)
          meter = tokens(
            protocol,
            protocol === 'responses' ? completedUsage(result, model) : result.usage,
          )
          result.model = model
        }
      }
      charged = await this.ledger.settle(id, meter, '', firstByte)
    } catch (error) {
      const reason = signal.aborted
        ? 'cancelled'
        : error instanceof Fault && error.message === 'usage'
          ? 'usage'
          : 'upstream'
      if (dispatched && !(error instanceof Fault && error.message === 'providerAddress'))
        await this.ledger.uncertain(id, reason)
      else await this.ledger.settle(id, null, reason)
      throw new RequestFault(reason, id)
    }
    // Tool clients can disconnect or immediately start the next request on this event.
    if (terminal && send) await send(terminal, id)
    return { id, result, charged, rate: rate.version }
  }
}
