import { expect, it, vi } from 'vitest'
import type { SharingDeps } from './index'
import { workRequest } from './work-client'

const origin = 'https://reader.example.test'
const library = {
  origin,
  works: [],
  sharing: true,
  codeOnly: true,
  uploadsPaused: false,
  usage: { bytes: 0, limit: 100 },
}

function client(base: string, workBase?: string) {
  const fetch = vi.fn<SharingDeps['fetch']>(async () => Response.json(library))
  const kettu = {
    base,
    workWriter: workBase ? { base: workBase, fetch } : undefined,
    workOrigin: () => origin,
    account: () => ({ id: 'a', email: 'a@example.test' }),
    withToken: async <T>(call: (token: string) => Promise<T>) => call('member-token'),
  }
  const deps: SharingDeps = {
    kettu,
    fetch,
    userDataPath: '',
    contentDir: '',
    host: { content: async () => ({ kind: 'not_found' }), artifacts: async () => [] },
    cipher: { encrypt: async (text) => text, decrypt: async (text) => text },
    encryptionAvailable: async () => true,
    plainText: () => false,
  }
  return {
    fetch,
    list: () => workRequest(deps, { action: 'list' }),
    request: (raw: unknown) => workRequest(deps, raw),
  }
}

it('binds a canvas upload to the account and artifact and rejects legacy edition selection', async () => {
  const test = client('https://account.example.test')
  const id = 'art_' + 'A'.repeat(26)
  const status = await test.request({ action: 'list', id })
  if (!('library' in status)) throw new Error('Cannot load work status')
  expect(status.source).toMatch(/^[a-f0-9]{64}$/)
  const save = { action: 'save', id, version: 1, source: status.source, work: null, expected: null }
  expect(await test.request({ ...save, source: '0'.repeat(64) })).toEqual({ error: 'conflict' })
  expect(await test.request({ ...save, id: 'art_' + 'B'.repeat(26) })).toEqual({
    error: 'conflict',
  })
  expect(await test.request({ ...save, channel: 'wechat' })).toEqual({ error: 'invalid' })
  expect(await test.request({ ...save, action: 'share', target: { code: '' } })).toEqual({
    error: 'invalid_code',
  })
  expect(
    await test.request({ ...save, action: 'share', target: { link: 'abcdefghij', generation: 1 } }),
  ).toEqual({ error: 'invalid' })
  expect(await test.request(save)).toEqual({ error: 'missing' })
  expect(test.fetch).toHaveBeenCalledTimes(1)
})

it('keeps work tokens on the configured HTTPS writer when the test console uses HTTP', async () => {
  const account = 'http://192.168.1.19:4391'
  const writer = 'https://192.168.1.19:4395'
  const test = client(account, writer)
  expect(await test.list()).toEqual({ library })
  expect(test.fetch).toHaveBeenCalledWith(
    writer + '/api/v1/works',
    expect.objectContaining({
      redirect: 'error',
      headers: expect.objectContaining({ authorization: 'Bearer member-token' }),
    }),
  )
  for (const invalid of [
    undefined,
    account,
    'https://other.example.test',
    writer + '/path',
    'http://localhost:1234',
  ]) {
    const unsafe = client(account, invalid)
    expect(await unsafe.list()).toEqual({ error: 'unavailable' })
    expect(unsafe.fetch).not.toHaveBeenCalled()
  }
  const local = client('http://127.0.0.1:4392')
  expect(await local.list()).toEqual({ library })
  expect(local.fetch.mock.calls[0]?.[0]).toBe('http://127.0.0.1:4392/api/v1/works')
})
