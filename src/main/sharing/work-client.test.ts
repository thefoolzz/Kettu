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
  return { fetch, list: () => workRequest(deps, { action: 'list' }) }
}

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
