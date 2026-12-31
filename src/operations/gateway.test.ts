import { testDatabase, postgresTests } from './test-database'
import { describe, expect, it } from 'vitest'
import type { Protocol, Rate } from '@shared/operations'
import { saveChannel } from './catalog'
import { ProviderConnections, type ProviderTransport } from './provider-connections'
import { Gateway, type GatewayInput } from './gateway'
import { Ledger, latestRates } from './ledger'

async function provider(protocol: Protocol, transport: ProviderTransport) {
  const db = await testDatabase()
  const ledger = new Ledger(db)
  await db.run("INSERT INTO members VALUES('u','u@example.test','',0,?)", db.now())
  await ledger.issue('u', 'grant', 'bonus', 6_500_000, null)
  const providers = new ProviderConnections(db, Buffer.alloc(32, 1), transport)
  const channel = {
    id: 'test',
    name: 'Test',
    provider: 'Test',
    protocols: [protocol],
    budget: 50000000,
    parallel: 5,
    version: 0,
    enabled: 1,
  }
  await saveChannel(db, channel)
  await providers.save(channel, { apiKey: 'mock', baseUrl: 'https://api.example.com/v1' })
  const rate = await db.get<Rate>(latestRates + ' AND protocol=?', protocol)
  const { costIn, costOut, costCached, costWrite } = rate
  await ledger.rate({
    ...rate,
    name: rate.model,
    simulated: 0,
    routes: [
      {
        channel: channel.id,
        upstream: 'upstream',
        connected: true,
        costIn,
        costOut,
        costCached,
        costWrite,
      },
    ],
  })
  const gateway = new Gateway(ledger, providers)
  const args: GatewayInput = {
    protocol,
    user: 'u',
    requestKey: 'key',
    body: {
      messages: [{ role: 'user', content: 'private input' }],
      max_tokens: 100,
      model: rate.model,
      usage: { input_tokens: 0, output_tokens: 0 },
      authorization: 'ignored',
    },
    signal: new AbortController().signal,
  }
  return { db, ledger, gateway, args, channel }
}
function stream(lines: object[], done = false) {
  const text =
    lines.map((l) => 'data: ' + JSON.stringify(l) + '\r\n\r\n').join('') +
    (done ? 'data: [DONE]\n\n' : '')
  const bytes = new TextEncoder().encode(text)
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
        c.close()
      },
    }),
  )
}
describe.skipIf(!postgresTests)('metered gateway protocol boundary', () => {
  it('meters Responses JSON and split SSE once, including cached input and reasoning', async () => {
    const usage = {
      input_tokens: 12,
      input_tokens_details: { cached_tokens: 2 },
      output_tokens: 5,
      output_tokens_details: { reasoning_tokens: 3 },
    }
    const response = { id: 'resp_test', status: 'completed', model: 'upstream', usage, output: [] }
    const { gateway, db, args, ledger } = await provider('responses', async (_, init) => {
      const request = JSON.parse(String(init?.body))
      expect(request).toMatchObject({
        model: 'upstream',
        max_output_tokens: 100,
        input: 'hello',
        store: false,
      })
      expect(request.authorization).toBeUndefined()
      expect(request.usage).toBeUndefined()
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer mock')
      expect(request.stream).toBe(true)
      return stream([
        { type: 'response.output_text.delta', delta: 'ok' },
        { type: 'response.completed', response },
      ])
    })
    try {
      const body = {
        model: 'coder',
        input: 'hello',
        max_output_tokens: 100,
        authorization: 'discard',
        usage: {},
      }
      const json = await gateway.run({ ...args, body })
      expect(json.result?.model).toBe('coder')
      expect(json.charged).toBe(1391)
      const events: string[] = []
      const run = await gateway.run({
        ...args,
        requestKey: 'stream',
        body: { ...body, stream: true },
        send: async (event) => {
          events.push(event.event!)
          expect(event.data).not.toContain('upstream')
        },
      })
      expect(events).toEqual(['response.output_text.delta', 'response.completed'])
      expect(run.charged).toBe(json.charged)
      // A stream-only provider must also serve JSON clients, with one reservation and settlement.
      const buffered = await gateway.run({ ...args, requestKey: 'buffered', body })
      expect(buffered.result).toEqual(json.result)
      expect(buffered.charged).toBe(json.charged)
      expect((await ledger.member('u')).held).toBe(0)
      await expect(
        gateway.run({ ...args, body: { ...body, previous_response_id: 'resp_test' } }),
      ).rejects.toThrow('invalid')
    } finally {
      await db.close()
    }
  })

  it('settles a completed Responses stream without waiting for a connection close', async () => {
    const response = { status: 'completed', usage: { input_tokens: 12, output_tokens: 5 } }
    let cancelled = false
    const { gateway, db, args, ledger } = await provider('responses', async () => {
      const event = JSON.stringify({ type: 'response.completed', response })
      return new Response(
        new ReadableStream(
          {
            start(controller) {
              controller.enqueue(new TextEncoder().encode('data: ' + event + '\n\n'))
            },
            pull(controller) {
              controller.error(new Error('Read past the terminal event'))
            },
            cancel() {
              cancelled = true
            },
          },
          { highWaterMark: 0 },
        ),
      )
    })
    try {
      const events: string[] = []
      const run = await gateway.run({
        ...args,
        body: { model: 'coder', input: 'hello', stream: true, max_output_tokens: 100 },
        send: async (event) => {
          events.push(event.event!)
        },
      })
      expect(events).toEqual(['response.completed'])
      expect(cancelled).toBe(true)
      expect(run.charged).toBeGreaterThan(0)
      expect((await ledger.member('u')).held).toBe(0)
    } finally {
      await db.close()
    }
  })

  it('settles valid usage before a tool caller disconnects on the terminal event', async () => {
    const response = { status: 'completed', usage: { input_tokens: 12, output_tokens: 5 } }
    const { gateway, db, args, ledger } = await provider('responses', async () =>
      stream([{ type: 'response.completed', response }]),
    )
    try {
      await expect(
        gateway.run({
          ...args,
          body: { model: 'coder', input: 'hello', stream: true },
          send: async () => {
            throw new Error('client disconnected')
          },
        }),
      ).rejects.toThrow()
      expect(await db.one('SELECT state,charged FROM requests')).toEqual({
        state: 'settled',
        charged: 1443,
      })
      expect((await ledger.member('u')).held).toBe(0)
    } finally {
      await db.close()
    }
  })

  it('keeps missing Responses usage for reconciliation', async () => {
    const { gateway, db, args } = await provider('responses', async () =>
      stream([{ type: 'response.completed', response: { status: 'completed', output: [] } }]),
    )
    try {
      await expect(
        gateway.run({
          ...args,
          body: { model: 'coder', input: [{ role: 'user', content: 'hi' }], stream: true },
          send: async () => {},
        }),
      ).rejects.toThrow()
      expect(await db.number("SELECT count(*) FROM requests WHERE state='uncertain'")).toBe(1)
    } finally {
      await db.close()
    }
  })

  it('requires complete channel settings and bills a funded account once', async () => {
    let calls = 0
    const { gateway, db, args, ledger } = await provider('messages', async (_, init) => {
      calls++
      expect(new Headers(init?.headers).get('x-api-key')).toBe('mock')
      expect(init?.redirect).toBe('error')
      expect(JSON.parse(String(init?.body))).toEqual({
        messages: args.body.messages,
        max_tokens: 100,
        model: 'upstream',
        stream: false,
      })
      const rate = await db.get<Rate>(latestRates + " AND model='standard'")
      await ledger.rate({ ...rate, input: 100 })
      return Response.json({
        content: [{ type: 'text', text: 'private output' }],
        usage: {
          input_tokens: 10,
          output_tokens: 5,
          cache_read_input_tokens: 2,
          cache_creation_input_tokens: 3,
        },
      })
    })
    expect((await gateway.run(args)).charged).toBe(1183)
    await expect(gateway.run(args)).rejects.toThrow('duplicate')
    expect(calls).toBe(1)
    expect(JSON.stringify(await db.all('SELECT * FROM requests'))).not.toContain('private')
    expect((await ledger.member('u')).held).toBe(0)
    await db.close()
  })
  it('reads key rotations from the database and rejects an older route version before reserving', async () => {
    const { db, gateway, ledger, args, channel } = await provider(
      'messages',
      async () => new Response(null),
    )
    try {
      const rate = await db.get<Rate>(latestRates + " AND model='standard'")
      const other = new ProviderConnections(db, Buffer.alloc(32, 1))
      await other.save(channel, { apiKey: 'other-test-key' }, true)
      const destination = await gateway.providers.resolve('messages', {
        channel: channel.id,
        upstream: 'upstream',
      })
      expect(destination.secret).toBe('other-test-key')
      expect(JSON.stringify(await db.all('SELECT * FROM config'))).not.toContain(destination.secret)
      await ledger.rate({ ...rate, input: 100 })
      await expect(
        gateway.run({ ...args, body: { ...args.body, version: rate.version } }),
      ).rejects.toThrow('estimateChanged')
      expect(await db.number('SELECT count(*) FROM requests')).toBe(0)
    } finally {
      await db.close()
    }
  })
  it('meters split Messages usage and never bills for incomplete events', async () => {
    const { db, gateway, args, ledger } = await provider('messages', async () =>
      stream([
        {
          type: 'message_start',
          message: { model: 'vendor/claude', usage: { input_tokens: 15, output_tokens: 0 } },
        },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'draft' } },
        { type: 'message_delta', usage: { output_tokens: 6 } },
        { type: 'message_stop' },
      ]),
    )
    const events: string[] = []
    args.body.stream = true
    args.send = async (event) => {
      events.push(event.event!)
      if (event.event === 'message_start')
        expect(JSON.parse(event.data).message.model).toBe('standard')
    }
    expect((await gateway.run(args)).charged).toBe(1326)
    expect(events).toEqual([
      'message_start',
      'content_block_delta',
      'message_delta',
      'message_stop',
    ])
    expect((await ledger.member('u')).available).toBe(6_498_674)
    await db.close()
  })
  it('requests the Chat usage trailer and counts cached input only once', async () => {
    const { gateway, args, db } = await provider('chat', async (_, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer mock')
      expect(JSON.parse(String(init?.body)).stream_options).toEqual({ include_usage: true })
      return stream(
        [
          { model: 'vendor/chat', choices: [] },
          {
            usage: {
              prompt_tokens: 14,
              prompt_tokens_details: { cached_tokens: 4 },
              completion_tokens: 2,
            },
          },
        ],
        true,
      )
    })
    args.body.stream = true
    const events: string[] = []
    args.send = async (event) => {
      events.push(event.data)
    }
    expect((await gateway.run(args)).charged).toBe(832)
    expect(JSON.parse(events[0]!).model).toBe('writer')
    expect(await db.one('SELECT input,cached,output FROM requests')).toMatchObject({
      input: 10,
      cached: 4,
      output: 2,
    })
    await db.close()
  })
  it('does not charge missing final usage or retry after an ambiguous dispatch', async () => {
    const { db, args, gateway, ledger } = await provider('chat', async () =>
      stream([{ choices: [] }], true),
    )
    args.body.stream = true
    args.send = async () => {}
    await expect(gateway.run(args)).rejects.toThrow('usage')
    expect(await db.one('SELECT state,charged FROM requests')).toMatchObject({
      state: 'uncertain',
      charged: 0,
    })
    expect((await ledger.member('u')).held).toBeGreaterThan(0)
    await expect(gateway.run(args)).rejects.toThrow('duplicate')
    await db.close()
  })
  it('releases rejected calls and enforces the maximum user charge on overrun', async () => {
    let reject = true
    const { db, args, gateway, ledger } = await provider('chat', async () =>
      reject
        ? new Response(null, { status: 429 })
        : Response.json({ usage: { prompt_tokens: 75000, completion_tokens: 6500 } }),
    )
    await expect(gateway.run(args)).rejects.toThrow('upstream')
    expect((await ledger.member('u')).available).toBe(6_500_000)
    reject = false
    const r = await gateway.run({ ...args, requestKey: 'second' })
    expect(
      await db.one('SELECT charged,reserved,reason FROM requests WHERE id=?', r.id),
    ).toMatchObject({
      charged: r.charged,
      reserved: r.charged,
      reason: 'capped',
    })
    await expect(gateway.run({ ...args, requestKey: 'third' })).rejects.toThrow('paused')
    await db.close()
  })
})
