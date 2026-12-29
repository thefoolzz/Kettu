// A session New session opened and never sent leaves every client, not just the window it was for.

import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_IMAGE_CAPABILITIES } from '@shared/generated-image'
import { startTestHost, type TestHost, type TestPort } from '../testing/harness'

vi.setConfig({ testTimeout: 60_000 })

const hosts: TestHost[] = []

afterEach(async () => {
  for (const host of hosts.splice(0)) await host.stop()
})

/** The sessions a client was told of as listed ones, which a prepared session never is. */
const listed = (port: TestPort): string[] =>
  port.events.flatMap((event) =>
    event.type === 'session.summary' && !event.summary.prepared ? [event.summary.id] : [],
  )

const removed = (port: TestPort): string[] =>
  port.events.flatMap((event) => (event.type === 'session.removed' ? [event.sessionId] : []))

it('refreshes unsent sessions when the account image tool arrives after startup', async () => {
  const host = await startTestHost({ fakeAs: ['claude-code'] })
  hosts.push(host)
  const window = host.connect()
  const prepare = () =>
    window.request('sessions.prepare', { agentId: 'claude-code', projectPath: host.project })
  const publish = (version: number, priceMicroCny: number) => {
    host.host.setPlatformModels({
      scope: 'ab'.repeat(12),
      origin: 'http://127.0.0.1:51234',
      keys: { test: 'test', live: 'live' },
      models: [],
      image: {
        token: 'test',
        models: [{ id: 'image', version, priceMicroCny, capabilities: DEFAULT_IMAGE_CAPABILITIES }],
      },
    })
  }
  const stale = await prepare()
  publish(1, 100)
  const fresh = await prepare()
  expect(fresh.id).not.toBe(stale.id)
  publish(1, 200)
  expect((await prepare()).id).toBe(fresh.id)
  publish(2, 200)
  expect((await prepare()).id).not.toBe(fresh.id)
})

it('tells every client when unsent sessions are discarded, ten in a row', async () => {
  const host = await startTestHost({ sessionTimings: { flushMs: 0 } })
  hosts.push(host)
  const window = host.connect()
  const other = host.connect()
  const ids: string[] = []
  for (let i = 0; i < 10; i++) {
    const { id } = await window.request('sessions.prepare', {
      agentId: 'fake-agent',
      projectPath: host.project,
    })
    ids.push(id)
    // Every other time the next one opens before the last is gone, as on a quick switch.
    const gone = window.request('sessions.discard', { sessionId: id })
    if (i % 2 === 0) await gone
  }
  await vi.waitFor(() => {
    expect(removed(window)).toEqual(expect.arrayContaining(ids))
    expect(removed(other)).toEqual(expect.arrayContaining(ids))
  })
  expect(listed(window)).toEqual([])
  expect(listed(other)).toEqual([])
  expect(await other.request('sessions.list', {})).toEqual([])
})
