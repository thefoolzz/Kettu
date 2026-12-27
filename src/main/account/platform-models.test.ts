import { expect, it } from 'vitest'
import { PlatformModels } from './platform-models'
import type { PlatformCatalog } from '@shared/host-control'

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
        body: '{"text":"hello"}',
      })
    expect((await speak(state.keys.live)).status).toBe(403)
    expect((await speak(state.keys.test)).status).toBe(403)
    expect((await speak(state.speech!.token, 'asr')).status).toBe(403)
    expect(await (await speak(state.speech!.token)).text()).toBe('wav')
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
