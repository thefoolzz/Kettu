import { expect, it } from 'vitest'
import { PlatformModels } from './platform-models'
import { TurnReceiptIndex } from './turn-receipts'
import type { PlatformCatalog } from '@shared/host-control'

function dictationAccount() {
  const model = {
    id: 'deepseek-asr',
    protocol: 'transcription',
    version: 4,
    ready: true,
    simulated: false,
  }
  const uploads: RequestInit[] = []
  const checked = Promise.withResolvers<void>()
  const account = {
    grants: 0,
    upload: async () => Response.json({ text: '  Search settings  ', duration_ms: 3600 }),
  }
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({
        withAccessToken: (run) => run('member'),
        check: async () => {
          checked.resolve()
          return { state: 'signed-out', reason: null, failure: null }
        },
      }),
      fetch: async (url, init) => {
        if (url.endsWith('/api/member/gateway'))
          return Response.json({
            token: 'grant-' + ++account.grants,
            expires: Date.now() + 1800000,
          })
        if (url.endsWith('/v1/models')) return Response.json({ data: [model] })
        expect(url).toBe('https://account.example/v1/tools/asr')
        uploads.push(init)
        return account.upload()
      },
    },
    () => {},
  )
  const wav = Buffer.alloc(128)
  wav.write('RIFF')
  wav.write('WAVE', 8)
  return {
    platform,
    model,
    account,
    checked,
    uploads,
    wav: new Uint8Array(wav),
    signal: new AbortController().signal,
  }
}

it('binds a recording to one account session and live transcription version', async () => {
  const { platform, model, uploads, wav, signal } = dictationAccount()
  try {
    expect(platform.dictationTranscriber()).toBeNull()
    model.simulated = true
    await platform.connect('first')
    expect(platform.dictationTranscriber()).toBeNull()
    model.simulated = false
    await platform.models()
    const outdated = platform.dictationTranscriber()!
    model.version++
    await platform.models()
    expect(await outdated(wav, signal)).toEqual({ error: 'unavailable' })
    const revoked = platform.dictationTranscriber()!
    model.ready = false
    await platform.models()
    expect(platform.dictationTranscriber()).toBeNull()
    model.ready = true
    await platform.models()
    expect(await revoked(wav, signal)).toEqual({ error: 'unavailable' })
    const switched = platform.dictationTranscriber()!
    await platform.connect('second')
    await platform.connect('first')
    expect(await switched(wav, signal)).toEqual({ error: 'unavailable' })
    expect(uploads).toHaveLength(0)
  } finally {
    await platform.connect(null)
  }
})

it('submits dictation once with the pinned rate, renews a refused grant and refreshes the balance', async () => {
  const { platform, account, checked, uploads, wav, signal } = dictationAccount()
  try {
    await platform.connect('member')
    const transcribe = platform.dictationTranscriber()!
    const success = account.upload
    account.upload = async () =>
      uploads.length === 1 ? new Response(null, { status: 401 }) : success()
    const sent = transcribe(wav, signal)
    expect(await transcribe(wav, signal)).toEqual({ error: 'busy' })
    expect(await sent).toEqual({ text: 'Search settings' })
    expect(uploads).toHaveLength(2)
    const requestKey = new Headers(uploads[0].headers).get('idempotency-key')
    expect(requestKey).toBeTruthy()
    for (const [index, request] of uploads.entries()) {
      const headers = new Headers(request.headers)
      expect(headers.get('authorization')).toBe('Bearer grant-' + (index + 1))
      expect(headers.get('x-model-version')).toBe('4')
      expect(headers.get('content-type')).toBe('application/octet-stream')
      expect(headers.get('idempotency-key')).toBe(requestKey)
      expect(request).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' })
      expect(request.body).toEqual(wav)
    }
    await checked.promise
  } finally {
    await platform.connect(null)
  }
})

it('blocks dictation renewal when access changed before the refusal arrived', async () => {
  const { platform, account, model, uploads, wav, signal } = dictationAccount()
  const refusal = Promise.withResolvers<Response>()
  const started = Promise.withResolvers<void>()
  try {
    await platform.connect('member')
    account.upload = async () => {
      started.resolve()
      return refusal.promise
    }
    const result = platform.dictationTranscriber()!(wav, signal)
    await started.promise
    model.version++
    await platform.models()
    refusal.resolve(new Response(null, { status: 401 }))
    expect(await result).toEqual({ error: 'unavailable' })
    expect(uploads[0].signal?.aborted).toBe(true)
    expect(uploads).toHaveLength(1)
  } finally {
    await platform.connect(null)
  }
})

it('never retries ambiguous billing or forwards provider details to a draft', async () => {
  const { platform, account, uploads, wav, signal } = dictationAccount()
  try {
    await platform.connect('member')
    const run = () => platform.dictationTranscriber()!(wav, signal)
    account.upload = async () => new Response('private details', { status: 502 })
    expect(await run()).toEqual({ error: 'failed' })
    account.upload = async () => new Response(null, { status: 402 })
    expect(await run()).toEqual({ error: 'balance' })
    account.upload = async () => Response.json({ text: ' ' })
    expect(await run()).toEqual({ error: 'noSpeech' })
    account.upload = async () => Response.json({ text: 'a'.repeat(140000) })
    expect(await run()).toEqual({ error: 'failed' })
    expect(uploads).toHaveLength(4)
  } finally {
    await platform.connect(null)
  }
})

it.each(['cancel', 'sign out'])(
  'drops late dictation after %s without repeating the request',
  async (action) => {
    const { platform, account, uploads, wav } = dictationAccount()
    const pending = Promise.withResolvers<Response>()
    const started = Promise.withResolvers<void>()
    try {
      await platform.connect('member')
      account.upload = async () => {
        started.resolve()
        return pending.promise
      }
      const cancel = new AbortController()
      const result = platform.dictationTranscriber()!(wav, cancel.signal)
      await started.promise
      if (action === 'cancel') cancel.abort()
      else await platform.connect(null)
      expect(uploads[0].signal?.aborted).toBe(true)
      pending.resolve(Response.json({ text: 'late' }))
      expect(await result).toEqual({ error: action === 'cancel' ? 'cancelled' : 'unavailable' })
      expect(uploads).toHaveLength(1)
    } finally {
      await platform.connect(null)
    }
  },
)

it('confirms only fully observed request windows and ignores pre-dispatch refusals', async () => {
  const receipts = new TurnReceiptIndex()
  const scope = 'a'.repeat(32)
  const id = 'R-' + 'd'.repeat(20)
  const success = Promise.resolve(new Response(null, { headers: { 'x-request-id': id } }))
  const lookup = (from: number, through: number) => receipts.lookup({ scope, from, through })
  const pending = Promise.withResolvers<Response>()
  const first = receipts.track(scope, 1, pending.promise)
  await receipts.track(scope, 2, success)
  expect(lookup(1, 2)).toBe('incomplete')
  pending.resolve(new Response(null, { status: 402 }))
  await first
  expect(lookup(1, 2)).toEqual([id])

  await receipts.track(scope, 3, Promise.resolve(new Response(null, { status: 502 })))
  await receipts.track(scope, 4, success)
  expect(lookup(2, 4)).toBe('incomplete')
  expect(lookup(4, 4)).toEqual([id])
  expect(receipts.lookup({ scope: 'b'.repeat(32), from: 1, through: 4 })).toEqual([])

  for (let at = 5; at <= 4100; at++) await receipts.track(scope, at, success)
  expect(lookup(1, 4100)).toBe('incomplete')
  expect(lookup(4100, 4100)).toEqual([id])
})

it('recovers only complete receipts for failed tools without resending them or crossing scopes', async () => {
  const updates: PlatformCatalog[] = []
  const checked = Promise.withResolvers<void>()
  const ids = ['R-' + 'b'.repeat(20), 'R-' + 'c'.repeat(20)]
  const calls = ids.map((id) => ({
    id,
    model: 'gpt-image-2.6-flare',
    state: 'uncertain',
    reservedMicroCny: 40000,
    chargedMicroCny: 0,
  }))
  let sent = 0
  const lookups: unknown[] = []
  let reply = () => Response.json({ calls })
  const scope = 'a'.repeat(32)
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({
        withAccessToken: (run) => run('member'),
        check: async () => {
          checked.resolve()
          return { state: 'signed-out', reason: null, failure: null }
        },
      }),
      fetch: async (url, init) => {
        if (url.endsWith('/api/member/gateway'))
          return Response.json({ token: 'grant', expires: Date.now() + 1800000 })
        if (url.endsWith('/v1/models'))
          return Response.json({
            data: [
              {
                id: 'gpt-image-2.6-flare',
                ready: true,
                simulated: false,
                protocol: 'image',
                version: 2,
              },
            ],
          })
        if (url.endsWith('/v1/receipts')) {
          lookups.push(JSON.parse(String(init.body)))
          return reply()
        }
        expect(url).toBe('https://account.example/v1/tools/image')
        const id = ids[sent++]
        if (!id) throw new TypeError('Disconnected before response headers')
        return Response.json(
          { error: 'upstream' },
          { status: 502, headers: { 'x-request-id': id } },
        )
      },
    },
    (value) => {
      if (value) updates.push(value)
    },
  )
  try {
    await platform.connect('member')
    const state = updates.at(-1)!
    const post = (path: string, token: string, body: object) =>
      fetch(state.origin + path, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
          'x-kettu-usage-scope': scope,
        },
        body: JSON.stringify(body),
      })
    const from = Date.now()
    for (const id of ids) {
      const result = await post('/v1/tools/image', state.image!.token, { prompt: 'test' })
      expect(result.status).toBe(502)
      expect(result.headers.get('x-request-id')).toBe(id)
    }
    const through = Date.now()
    const lookup = (scope: string) =>
      post('/v1/receipts', state.receipts!, { scope, from, through })
    expect((await lookup('b'.repeat(32))).status).toBe(204)
    expect(lookups).toHaveLength(0)
    reply = () => {
      if (lookups.length === 1) throw new TypeError('Disconnected')
      return Response.json({ calls: [...calls].reverse() })
    }
    const recovered = await lookup(scope)
    expect(recovered.status).toBe(200)
    expect(await recovered.json()).toEqual({ calls: [...calls].reverse() })
    expect(lookups).toEqual([{ ids }, { ids }])
    lookups.length = 0
    reply = () => Response.json({ calls: calls.slice(0, 1) })
    expect((await lookup(scope)).status).toBe(502)
    expect(lookups).toEqual([{ ids }, { ids }])

    for (const invalid of [
      [calls[0], { ...calls[1], id: 'R-' + 'f'.repeat(20) }],
      [calls[0], calls[0]],
    ]) {
      lookups.length = 0
      reply = () => Response.json({ calls: invalid })
      expect((await lookup(scope)).status).toBe(502)
      expect(lookups).toEqual([{ ids }])
    }
    lookups.length = 0
    reply = () => new Response(null, { status: 403 })
    expect((await lookup(scope)).status).toBe(403)
    expect(lookups).toEqual([{ ids }])
    expect(sent).toBe(2)
    await checked.promise

    // A lost response can hide a third charge even when all known ids match.
    reply = () => Response.json({ calls })
    lookups.length = 0
    const lost = await post('/v1/tools/image', state.image!.token, { prompt: 'lost' })
    expect(lost.status).toBe(502)
    const incomplete = await post('/v1/receipts', state.receipts!, {
      scope,
      from,
      through: Date.now(),
    })
    expect(incomplete.status).toBe(502)
    expect(lookups).toEqual([])
    expect(sent).toBe(3)
  } finally {
    await platform.connect(null)
  }
})

it('keeps account grants out of harnesses, renews once on refusal and revokes the local endpoint', async () => {
  const grants: string[] = []
  let catalogRequests = 0
  const requests: string[] = []
  const updates: (PlatformCatalog | null)[] = []
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({ withAccessToken: (run) => run('private-member') }),
      fetch: async (url, init) => {
        const auth = new Headers(init.headers).get('authorization')
        expect(init.redirect).toBe('error')
        if (url.endsWith('/api/member/gateway')) {
          expect(auth).toBe('Bearer private-member')
          const token = 'private-grant-' + grants.length
          grants.push(token)
          return Response.json({ token, expires: Date.now() + 1800000 })
        }
        if (url.endsWith('/v1/models')) {
          catalogRequests++
          return Response.json({
            data: [
              {
                id: 'coder',
                ready: true,
                protocol: 'responses',
                version: 3,
                simulated: true,
                max_output_tokens: 64,
                context_window: 300000,
              },
              {
                id: 'alt-image',
                ready: true,
                simulated: false,
                protocol: 'image',
                version: 12,
                image_capabilities: {
                  sizes: ['1024x1024'],
                  formats: ['png'],
                  backgrounds: ['opaque'],
                  qualities: ['auto'],
                  compression: false,
                },
              },
              {
                id: 'sim-image',
                ready: true,
                simulated: true,
                protocol: 'image',
                version: 9,
              },
              {
                id: 'gpt-image-2.6-flare',
                ready: true,
                simulated: false,
                protocol: 'image',
                version: 7,
              },
              { id: 'deepseek-tts', ready: true, simulated: false, protocol: 'speech', version: 2 },
              {
                id: 'deepseek-asr',
                ready: false,
                simulated: false,
                protocol: 'transcription',
                version: 1,
              },
              { id: 'private', ready: false, protocol: 'responses' },
            ],
          })
        }
        if (url.endsWith('/v1/receipts')) {
          expect(new Headers(init.headers).has('x-kettu-usage-scope')).toBe(false)
          expect(JSON.parse(String(init.body))).toEqual({ ids: ['R-aaaaaaaaaaaaaaaaaaaa'] })
          return Response.json({
            calls: [
              {
                id: 'R-aaaaaaaaaaaaaaaaaaaa',
                model: 'alt-image',
                state: 'settled',
                chargedMicroCny: 2500,
                reservedMicroCny: 2500,
              },
            ],
          })
        }
        if (url.endsWith('/v1/tools/image')) {
          expect(new Headers(init.headers).get('x-model-version')).toBe('7')
          expect(auth).toBe('Bearer private-grant-0')
          return new Response('image', { headers: { 'content-type': 'image/jpeg' } })
        }
        if (url.endsWith('/v1/images/generations')) {
          expect(new Headers(init.headers).get('x-model-version')).toBe('12')
          expect(new Headers(init.headers).get('idempotency-key')).toBe('image-once')
          return Response.json(
            { data: [] },
            {
              headers: {
                'x-request-id': 'R-aaaaaaaaaaaaaaaaaaaa',
                'x-charged-micro-cny': '2500',
              },
            },
          )
        }
        if (url.endsWith('/v1/tools/tts')) {
          expect(new Headers(init.headers).get('x-model-version')).toBe('2')
          return new Response('wav', { headers: { 'content-type': 'audio/wav' } })
        }
        expect(url).toBe('https://account.example/v1/responses')
        expect(new Headers(init.headers).has('cookie')).toBe(false)
        const body = JSON.parse(String(init.body))
        expect(body.version).toBe(3)
        expect(body.max_output_tokens).toBe(64)
        requests.push(body.input)
        if (auth === 'Bearer private-grant-0') return new Response(null, { status: 401 })
        expect(auth).toBe('Bearer private-grant-1')
        if (body.input === 'failed') return new Response(null, { status: 502 })
        return new Response('data: ok\n\n', { headers: { 'content-type': 'text/event-stream' } })
      },
    },
    (value) => updates.push(value),
  )
  try {
    await platform.connect('member')
    const [preview] = await Promise.all([platform.models(), platform.models()])
    expect(catalogRequests).toBe(2)
    expect(preview).toEqual([{ id: 'coder', name: 'coder', contextWindow: 300000 }])
    const state = updates.at(-1)!
    expect(JSON.stringify(state)).not.toContain('private')
    expect(state.models.map((m) => m.id)).toEqual(['coder'])
    expect(state.models[0]?.contextWindow).toBe(300000)
    const speak = (key: string, kind = 'tts') =>
      fetch(state.origin + '/v1/tools/' + kind, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: kind === 'image' ? '{"prompt":"hello"}' : '{"text":"hello"}',
      })
    expect((await speak(state.keys.live)).status).toBe(403)
    expect((await speak(state.keys.test)).status).toBe(403)
    expect((await speak(state.speech!.token, 'asr')).status).toBe(403)
    expect(await (await speak(state.speech!.token)).text()).toBe('wav')
    expect((await speak(state.keys.live, 'image')).status).toBe(403)
    expect((await speak(state.speech!.token, 'image')).status).toBe(403)
    expect(state.image?.models.map((m) => m.id)).toEqual(['alt-image', 'gpt-image-2.6-flare'])
    const generate = (model: string, key = state.image!.token) =>
      fetch(state.origin + '/v1/images/generations', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + key,
          'idempotency-key': 'image-once',
          'x-kettu-usage-scope': 'a'.repeat(32),
        },
        body: JSON.stringify({ model, prompt: 'hello' }),
      })
    expect((await generate('alt-image', state.keys.live)).status).toBe(403)
    expect((await generate('sim-image')).status).toBe(409)
    const image = await generate('alt-image')
    expect(image.status).toBe(200)
    expect(image.headers.get('x-request-id')).toBe('R-aaaaaaaaaaaaaaaaaaaa')
    expect(image.headers.get('x-charged-micro-cny')).toBe('2500')
    const through = Date.now()
    const receipts = (token: string, scope: string) =>
      fetch(state.origin + '/v1/receipts', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
        body: JSON.stringify({ scope, from: through - 60000, through }),
      })
    expect((await receipts(state.keys.live, 'a'.repeat(32))).status).toBe(403)
    expect((await receipts(state.image!.token, 'a'.repeat(32))).status).toBe(403)
    expect((await receipts(state.receipts!, 'b'.repeat(32))).status).toBe(204)
    expect((await receipts(state.receipts!, 'a'.repeat(32))).status).toBe(200)
    expect((await speak(state.image!.token)).status).toBe(403)
    expect(await (await speak(state.image!.token, 'image')).text()).toBe('image')
    const target = state.origin + '/v1/responses'
    const send = (input: string, headers: Record<string, string> = {}) =>
      fetch(target, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + state.keys.test,
          cookie: 'ignore',
          ...headers,
        },
        body: JSON.stringify({ input, model: 'coder', max_output_tokens: 1024 }),
      })
    expect((await send('wrong scope', { authorization: 'Bearer ' + state.keys.live })).status).toBe(
      403,
    )
    expect((await send('origin', { origin: 'https://other.example' })).ok).toBe(false)
    expect((await send('refused', { authorization: 'Bearer wrong' })).ok).toBe(false)
    expect((await fetch(state.origin + '/api/member/me')).ok).toBe(false)
    const results = await Promise.all([send('first'), send('second')])
    for (const res of results) expect(await res.text()).toBe('data: ok\n\n')
    expect(grants).toHaveLength(2)
    expect((await send('failed')).status).toBe(502)
    expect(requests.filter((x) => x === 'failed')).toHaveLength(1)
    await platform.connect(null)
    expect(updates.at(-1)).toBeNull()
    await expect(send('signed out')).rejects.toThrow()
  } finally {
    await platform.connect(null)
  }
})

it('keeps published models without a provider out of the harness and exposes only their public preview', async () => {
  const updates: PlatformCatalog[] = []
  let ready = false
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({ withAccessToken: (run) => run('member') }),
      fetch: async (url) => {
        if (url.endsWith('/api/member/gateway'))
          return Response.json({ token: 'grant', expires: Date.now() + 1800000 })
        return Response.json({
          data: [
            {
              id: 'astra',
              display_name: 'Astra',
              protocol: 'responses',
              ready,
              unavailable_reason: ready ? undefined : 'provider',
              version: 1,
              simulated: false,
              max_output_tokens: 1024,
              private: 'hidden',
            },
            { id: 'restricted', ready: false, protocol: 'responses' },
          ],
        })
      },
    },
    (catalog) => {
      if (catalog) updates.push(catalog)
    },
  )
  try {
    await platform.connect('member')
    const preview = { id: 'astra', name: 'Astra', contextWindow: null }
    expect(await platform.models()).toEqual([{ ...preview, unavailable: 'provider' }])
    expect(updates.at(-1)?.models).toEqual([])
    ready = true
    expect(await platform.models()).toEqual([preview])
    expect(updates.at(-1)?.models.map((m) => m.id)).toEqual(['astra'])
  } finally {
    await platform.connect(null)
  }
})

it('sends only a standalone greeting through Responses and preserves tool and attachment turns', async () => {
  const updates: PlatformCatalog[] = []
  const sent: unknown[] = []
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({ withAccessToken: (run) => run('member') }),
      fetch: async (url, init) => {
        if (url.endsWith('/api/member/gateway'))
          return Response.json({ token: 'grant', expires: Date.now() + 1800000 })
        if (url.endsWith('/v1/models'))
          return Response.json({
            data: [
              {
                id: 'gpt-6.3-astra',
                ready: true,
                protocol: 'responses',
                version: 1,
                simulated: false,
                max_output_tokens: 16384,
              },
            ],
          })
        sent.push(JSON.parse(String(init.body)))
        return Response.json({})
      },
    },
    (value) => {
      if (value) updates.push(value)
    },
  )
  try {
    await platform.connect('member')
    const state = updates.at(-1)!
    const text = (text: string) => ({ type: 'input_text', text })
    const message = (...content: unknown[]) => ({ type: 'message', role: 'user', content })
    const developer = {
      type: 'message',
      role: 'developer',
      content: [text('Harness instructions')],
    }
    const reminder = text('<system-reminder>Available skills</system-reminder>')
    const hello = text('你好')
    const base = {
      model: 'gpt-6.3-astra',
      stream: true,
      max_output_tokens: 16384,
      tools: [{ name: 'read_file', type: 'function' }],
      tool_choice: 'auto',
      reasoning: { effort: 'high' },
    }
    const send = async (input: unknown[], extra: object = {}) => {
      const response = await fetch(state.origin + '/v1/responses', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + state.keys.live,
          'x-kettu-usage-scope': 'c'.repeat(32),
        },
        body: JSON.stringify({ ...base, input, ...extra }),
      })
      await response.json()
      return sent.at(-1)
    }
    for (const input of [
      [developer, message(hello), message(reminder)],
      [developer, message(reminder, hello)],
      [developer, message(text('你好\n'), hello), message(reminder)],
      [developer, message(hello), message(reminder, hello)],
    ]) {
      const result = await send(input)
      expect(result).toMatchObject({
        model: base.model,
        stream: true,
        version: 1,
        input: hello.text,
        max_output_tokens: 128,
      })
      expect(result).not.toHaveProperty('tools')
      expect(JSON.stringify(result)).not.toContain('Available skills')
    }
    for (const input of [
      [developer, message(text('hello, read my file'))],
      [developer, message(hello, { type: 'input_image', image_url: 'data:image/png;base64,AA==' })],
      [developer, message(hello), { type: 'function_call_output', output: 'file contents' }],
      [developer, message(hello), message(text('continue'))],
      [developer, message(hello), message(text('bye'))],
      [developer, message(text('<system-reminder>x</system-reminder> actual task'), hello)],
    ])
      expect(await send(input)).toEqual({ ...base, input, version: 1 })
    const forced = { tool_choice: { type: 'function', name: 'read_file' } }
    const input = [developer, message(hello)]
    expect(await send(input, forced)).toEqual({ ...base, ...forced, input, version: 1 })
  } finally {
    await platform.connect(null)
  }
})

it('binds edits to the image grant and an editing model before forwarding image bytes', async () => {
  let catalog: PlatformCatalog | null = null
  const calls: string[] = []
  const platform = new PlatformModels(
    {
      base: 'https://account.example',
      account: () => ({ withAccessToken: (run) => run('member') }),
      fetch: async (url, init) => {
        if (url.endsWith('/api/member/gateway'))
          return Response.json({ token: 'grant', expires: Date.now() + 1800000 })
        if (url.endsWith('/v1/models'))
          return Response.json({
            data: [true, false].map((edits) => ({
              id: edits ? 'edit' : 'generate',
              simulated: false,
              ready: true,
              protocol: 'image',
              version: 12,
              image_capabilities: {
                sizes: ['auto'],
                qualities: ['auto'],
                backgrounds: ['auto'],
                formats: ['png'],
                compression: false,
                edits,
              },
            })),
          })
        const headers = new Headers(init.headers)
        expect(headers.get('x-model-version')).toBe('12')
        expect(headers.get('idempotency-key')).toBe('one-edit')
        expect(headers.get('authorization')).toBe('Bearer grant')
        expect(headers.get('x-image-model')).toBe('edit')
        calls.push(url)
        return new Response('ok')
      },
    },
    (value) => {
      catalog = value
    },
  )
  try {
    await platform.connect('member')
    const state = catalog! as PlatformCatalog
    const edit = (model: string, token = state.image!.token) =>
      fetch(state.origin + '/v1/tools/image/edit', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          'x-image-model': model,
          'idempotency-key': 'one-edit',
        },
        body: JSON.stringify({ model, prompt: 'change sky', images: [] }),
      })
    expect((await edit('edit', state.keys.live)).status).toBe(403)
    expect((await edit('generate')).status).toBe(409)
    expect((await edit('unknown')).status).toBe(409)
    expect((await edit('edit')).status).toBe(200)
    expect(calls).toEqual(['https://account.example/v1/tools/image/edit'])
  } finally {
    await platform.connect(null)
  }
})
