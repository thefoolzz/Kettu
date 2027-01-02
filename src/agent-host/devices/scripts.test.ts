import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { DeviceCall, DeviceCallAnswer } from '@shared/device-agent'
import { withFileLock } from '../../main/atomic-write'
import { tempFolder } from '../testing/temp'
import { DeviceTools, type DeviceToolDeps } from './tools'

const caller = { sessionId: 'chat', project: '/project' }
const secondId = 'android:emulator-5556'
const deviceId = 'android:emulator-5554'
const search = {
  name: 'Search settings',
  steps: [
    { type: 'launch', app: 'com.android.settings', expect: { label: 'Search' } },
    { type: 'tap', label: 'Search', input: null, long: null },
    { type: 'fill', id: 'android:id/search_src_text', input: 'query' },
  ],
}

async function setup() {
  const scriptFile = join(await tempFolder('kettu-device-scripts-'), 'device-scripts.json')
  const ask = vi.fn<DeviceToolDeps['ask']>(async () => 'session')
  const disabled = new Set<string>()
  const call = vi.fn(async (request: DeviceCall): Promise<DeviceCallAnswer> => {
    if (request.kind === 'list') {
      const devices = [deviceId, secondId].map((id) => ({
        id,
        platform: 'android',
        kind: 'emulator',
        name: 'Pixel',
        desktop: true,
        leaseId: 'lease-' + id,
      }))
      return { result: { text: '', value: { devices } } }
    }
    return { result: { text: 'Done' } }
  })
  const makeTools = () =>
    new DeviceTools({
      scriptFile,
      call,
      ask,
      sessionOf: (id) => id,
      projectOf: () => '/project',
      agentName: () => 'Agent',
      alwaysAllowed: () => false,
      allowAlways: vi.fn(),
      isDisabled: (name) => disabled.has(name),
    })
  const tools = makeTools()
  const save = async () => {
    const result = await tools.call(caller, 'device_save_script', search)
    expect(result.structuredContent).toEqual({
      scriptId: expect.any(String),
      name: search.name,
      inputs: ['query'],
      stepCount: 3,
    })
    return result.structuredContent!.scriptId as string
  }
  return { tools, makeTools, save, call, ask, scriptFile, disabled }
}

describe('saved device script storage and request boundaries', () => {
  it('keeps concurrent saves across restarts and never retargets a scheduled id', async () => {
    const { tools, makeTools, save, call } = await setup()
    const home = { name: 'Home', steps: [{ type: 'button', button: 'home' }] }
    const [id, retry] = await Promise.all([
      save(),
      save(),
      makeTools().call(caller, 'device_save_script', home),
    ])
    expect(retry).toBe(id)
    const reopened = makeTools()
    const list = await reopened.call(caller, 'device_list_scripts', {})
    expect(list.structuredContent?.scripts).toHaveLength(2)
    const changed = await tools.call(caller, 'device_save_script', { ...home, name: search.name })
    expect(changed.isError).toBe(true)
    const details = await reopened.call(caller, 'device_list_scripts', { scriptId: id })
    expect(details.structuredContent?.steps).toMatchObject([
      search.steps[0],
      { type: 'tap' },
      search.steps[2],
    ])
    expect((await tools.call(caller, 'device_delete_script', { scriptId: id })).isError).toBeFalsy()
    expect(await save()).not.toBe(id)
    const gone = await reopened.call(caller, 'device_run_script', { scriptId: id, deviceId })
    expect(gone.structuredContent?.code).toBe('not_found')
    expect(call).not.toHaveBeenCalled()
  })

  it('checks every step before saving and binds values only to named text inputs', async () => {
    const { tools, save, call } = await setup()
    for (const invalid of [
      { ...search, deviceId },
      { ...search, name: '  ' },
      { ...search, name: 'one\ntwo' },
      { ...search, name: 'x'.repeat(79) + '\u0958' },
      { ...search, steps: Array(9).fill(search.steps[0]) },
      ...[
        { type: 'tap', ref: '@e1-s4' },
        { type: 'type', text: 'saved text' },
        { type: 'fill', id: 'q', text: 'saved text', input: 'query' },
        { type: 'tap', label: 'Search', input: 'query' },
        { type: 'type', input: '__proto__' },
        { type: 'button', button: 'home', leaseId: 'forged' },
        { type: 'launch', app: 'example', expect: { ref: '@e3' } },
        { type: 'sequence', steps: search.steps },
      ].map((step) => ({ ...search, steps: [step] })),
    ]) {
      const result = await tools.call(caller, 'device_save_script', invalid)
      expect(result.structuredContent?.code).toBe('invalid_params')
    }
    const scriptId = await save()
    const query = { name: 'query', value: 'Wi-Fi' }
    for (const extra of [
      {},
      { inputs: [query, query] },
      { inputs: [{ ...query, name: 'other' }] },
      { inputs: [query, { ...query, name: 'extra' }] },
      { inputs: [{ ...query, value: 'a\0b' }] },
      { inputs: [query], steps: search.steps },
      { inputs: [query], sequenceId: 'forged' },
    ]) {
      const result = await tools.call(caller, 'device_run_script', { scriptId, deviceId, ...extra })
      expect(result.structuredContent?.code).toBe('invalid_params')
    }
    expect(call).not.toHaveBeenCalled()
  })

  it('binds fresh device grants and independent parameters on each run without persisting them', async () => {
    const { tools, save, call, scriptFile, ask } = await setup()
    const scriptId = await save()
    expect(call).not.toHaveBeenCalled()
    const run = (sessionId: string, deviceId: string, value: string) =>
      tools.call({ ...caller, sessionId }, 'device_run_script', {
        scriptId,
        deviceId,
        inputs: [{ name: 'query', value }],
      })
    const runs = [
      ['bot', deviceId, 'Battery'],
      ['routine', 'android:emulator-5556', 'Storage'],
    ] as const
    await Promise.all(runs.map(([session, id, value]) => run(session, id, value)))
    const sent = call.mock.calls.map(([request]) => request).filter((r) => r.kind === 'action')
    expect(ask).toHaveBeenCalledTimes(2)
    expect(sent).toHaveLength(2)
    const ids = new Set<string>()
    const stored = await readFile(scriptFile, 'utf8')
    for (const [session, id, value] of runs) {
      const request = sent.find((r) => r.sessionId === session)
      if (request?.action.type !== 'sequence') throw new Error('Missing sequence')
      ids.add(request.action.sequenceId)
      expect(request).toMatchObject({
        deviceId: id,
        leaseId: 'lease-' + id,
        action: {
          steps: [search.steps[0], { type: 'tap', label: 'Search' }, { type: 'fill', text: value }],
        },
      })
      expect(stored).not.toContain(id)
      expect(stored).not.toContain(value)
    }
    expect(ids.size).toBe(2)
  })

  it('validates all target arguments before reading any device or requesting access', async () => {
    const { tools, save, call, ask } = await setup()
    const scriptId = await save()
    const inputs = [{ name: 'query', value: 'Battery' }]
    const first = { deviceId, inputs }
    const other = { deviceId: secondId, inputs }
    for (const invalid of [
      { targets: [] },
      { targets: [first, { ...other, inputs: [] }] },
      { targets: [first, { ...other, inputs: [inputs[0], inputs[0]] }] },
      { targets: [first, { ...other, leaseId: 'fake' }] },
      { targets: [first, { ...other, steps: [] }] },
      { targets: [first, { ...first }] },
      { targets: [first, null] },
      { targets: [first, { ...other, deviceId: '  ' }] },
      { targets: Array.from({ length: 5 }, (_, i) => ({ ...first, deviceId: 'android:' + i })) },
      { deviceId, targets: [first, other] },
      { targets: [first, other], inputs },
    ]) {
      const result = await tools.call(caller, 'device_run_script', { scriptId, ...invalid })
      expect(result.structuredContent?.code).toBe('invalid_params')
    }
    expect(call).not.toHaveBeenCalled()
    expect(ask).not.toHaveBeenCalled()
  })

  it('pins the open attachments, keeps values private and reports uncertain input per target', async () => {
    const { tools, save, call, ask, scriptFile } = await setup()
    const scriptId = await save()
    const targets = [
      { deviceId, inputs: [{ name: 'query', value: 'first value' }] },
      { deviceId: secondId, inputs: [{ name: 'query', value: 'second value' }] },
    ]
    const inventory = call.getMockImplementation()!
    const released = Promise.withResolvers<void>()
    call.mockImplementation(async (request) => {
      if (request.kind === 'list') return inventory(request)
      if (request.kind !== 'action') throw new Error('Unexpected request')
      if (request.deviceId === deviceId) {
        await released.promise
        return { result: { text: 'First screen' }, progress: { completedSteps: 3, totalSteps: 3 } }
      }
      released.resolve()
      return {
        error: { code: 'failed', message: 'Verify the field.', screen: 'Second screen' },
        progress: { completedSteps: 2, totalSteps: 3, failedStep: 3, inputSent: true },
      }
    })
    const reply = await tools.call(caller, 'device_run_script', { scriptId, targets })
    expect(reply.isError).toBeFalsy()
    expect(reply.structuredContent).toMatchObject({
      succeeded: 1,
      failed: 1,
      results: [
        { deviceId, ok: true, completedSteps: 3, totalSteps: 3, elapsedMs: expect.any(Number) },
        { deviceId: secondId, ok: false, code: 'failed', failedStep: 3, inputSent: true },
      ],
    })
    const printed = JSON.stringify(reply)
    expect(printed).toContain('First screen')
    expect(printed).toContain('Second screen')
    expect(ask).toHaveBeenCalledTimes(2)
    const requests = call.mock.calls.map(([request]) => request)
    expect(requests.filter((r) => r.kind === 'list')).toHaveLength(1)
    const actions = requests.filter((r) => r.kind === 'action')
    expect(actions).toHaveLength(2)
    const sequences = new Set<string>()
    for (const target of targets) {
      const action = actions.find((a) => a.deviceId === target.deviceId)
      expect(action?.leaseId).toBe('lease-' + target.deviceId)
      if (action?.action.type !== 'sequence') throw new Error('Missing sequence')
      sequences.add(action.action.sequenceId)
      const query = target.inputs[0]!.value
      expect(action.action.steps[2]).toMatchObject({ type: 'fill', text: query })
      expect(printed).not.toContain(query)
      expect(await readFile(scriptFile, 'utf8')).not.toContain(query)
    }
    expect(sequences.size).toBe(2)
  })

  it('does not run a refused, missing or revoked target or cancel its peers', async () => {
    const { tools, save, call, ask } = await setup()
    const scriptId = await save()
    const inputs = [{ name: 'query', value: 'test' }]
    const targets = [deviceId, secondId, 'android:missing'].map((deviceId) => ({
      deviceId,
      inputs,
    }))
    ask.mockImplementation(async (_, id) => (id === deviceId ? 'deny' : 'session'))
    const first = await tools.call(caller, 'device_run_script', { scriptId, targets })
    expect(first.structuredContent?.results).toMatchObject([
      { deviceId, ok: false, code: 'not_allowed' },
      { deviceId: secondId, ok: true },
      { deviceId: 'android:missing', ok: false, code: 'not_found' },
    ])
    const second = tools.call(caller, 'device_run_script', { scriptId, targets })
    tools.revoke(caller.sessionId, deviceId)
    expect((await second).structuredContent?.results).toMatchObject([
      { deviceId, ok: false, code: 'stopped' },
      { deviceId: secondId, ok: true },
      { deviceId: 'android:missing', ok: false, code: 'not_found' },
    ])
    const sent = call.mock.calls.map(([r]) => r).filter((r) => r.kind === 'action')
    expect(sent.map((r) => r.deviceId)).toEqual([secondId, secondId])
  })

  it('will not redirect an existing desktop grant to a new attachment', async () => {
    const { tools, save, call, ask } = await setup()
    const scriptId = await save()
    const targets = [{ deviceId, inputs: [{ name: 'query', value: 'test' }] }]
    await tools.call(caller, 'device_run_script', { scriptId, targets })
    call.mockClear()
    const device = { id: deviceId, platform: 'android', desktop: true, leaseId: 'reconnected' }
    call.mockResolvedValueOnce({ result: { text: '', value: { devices: [device] } } })
    const result = await tools.call(caller, 'device_run_script', { scriptId, targets })
    expect(result.isError).toBe(true)
    expect(result.structuredContent?.results).toMatchObject([{ deviceId, code: 'not_open' }])
    expect(ask).toHaveBeenCalledOnce()
    expect(call).toHaveBeenCalledOnce()
  })

  it('requires approval for a desktop phone even when this session formerly held the serial itself', async () => {
    const { tools, save, call, ask } = await setup()
    const scriptId = await save()
    const target = { deviceId, inputs: [{ name: 'query', value: 'test' }] }
    const before = { id: deviceId, kind: 'emulator', name: 'Pixel', sessionId: caller.sessionId }
    call.mockResolvedValueOnce({ result: { text: '', value: { devices: [before] } } })
    await tools.call(caller, 'device_run_script', { scriptId, ...target })
    ask.mockResolvedValueOnce('deny')
    call.mockClear()
    const result = await tools.call(caller, 'device_run_script', { scriptId, targets: [target] })
    expect(result.structuredContent?.results).toMatchObject([{ deviceId, code: 'not_allowed' }])
    expect(ask).toHaveBeenCalledTimes(2)
    expect(call.mock.calls.map(([request]) => request.kind)).toEqual(['list'])
  })

  it('preserves a peer result if the transport drops and never exposes the raw exception', async () => {
    const { tools, save, call } = await setup()
    const scriptId = await save()
    const targets = [deviceId, secondId].map((deviceId) => ({
      deviceId,
      inputs: [{ name: 'query', value: 'test' }],
    }))
    const inventory = call.getMockImplementation()!
    call.mockImplementation(async (request) => {
      if (request.kind === 'action' && request.deviceId === secondId)
        throw new Error('private input')
      return inventory(request)
    })
    const reply = await tools.call(caller, 'device_run_script', { scriptId, targets })
    expect(reply.structuredContent?.results).toMatchObject([
      { deviceId, ok: true },
      { deviceId: secondId, ok: false, code: 'failed', elapsedMs: expect.any(Number) },
    ])
    expect(JSON.stringify(reply)).not.toContain('private input')
  })

  it('honors turn end during lookup and tool changes while a device card is open', async () => {
    const { tools, save, call, ask, disabled } = await setup()
    const scriptId = await save()
    const run = () =>
      tools.call(caller, 'device_run_script', {
        deviceId,
        scriptId,
        inputs: [{ name: 'query', value: 'Battery' }],
      })
    const pending = run()
    tools.turnEnded(caller.sessionId)
    expect((await pending).structuredContent?.code).toBe('stopped')
    for (const name of ['device_run_script', 'device_sequence', 'device_snapshot', 'device_fill']) {
      disabled.add(name)
      expect((await run()).structuredContent?.code).toBe('disabled')
      disabled.clear()
    }
    expect(call).not.toHaveBeenCalled()
    ask.mockImplementationOnce(async () => {
      disabled.add('device_run_script')
      return 'session'
    })
    expect((await run()).structuredContent?.code).toBe('disabled')
    expect(call).toHaveBeenCalledOnce()
    expect(call.mock.calls[0]![0].kind).toBe('list')
  })

  it('cancels saves and rechecks deletion permission while waiting to write', async () => {
    const { tools, save, scriptFile, disabled } = await setup()
    const scriptId = await save()
    const before = await readFile(scriptFile, 'utf8')
    const { pending, deletion } = await withFileLock(scriptFile, async () => {
      const pending = tools.call(caller, 'device_save_script', { ...search, name: 'New' })
      tools.turnEnded(caller.sessionId)
      const deletion = tools.call({ ...caller, sessionId: 'bot' }, 'device_delete_script', {
        scriptId,
      })
      disabled.add('device_delete_script')
      return { pending, deletion }
    })
    const [saved, deleted] = await Promise.all([pending, deletion])
    expect(saved.structuredContent?.code).toBe('stopped')
    expect(deleted.structuredContent?.code).toBe('disabled')
    expect(await readFile(scriptFile, 'utf8')).toBe(before)
  })

  it('rejects malformed or newer persisted definitions without overwriting them', async () => {
    const { tools, save, call, scriptFile } = await setup()
    const scriptId = await save()
    const invalid = { scriptId, name: 'Home', steps: [{ type: 'tap', ref: '@e1' }] }
    for (const data of [
      '{',
      JSON.stringify({ version: 2, scripts: [] }),
      JSON.stringify({ version: 1, scripts: [invalid] }),
    ]) {
      await writeFile(scriptFile, data)
      const run = await tools.call(caller, 'device_run_script', { deviceId, scriptId })
      expect(run.isError).toBe(true)
      expect((await tools.call(caller, 'device_save_script', search)).isError).toBe(true)
      expect(await readFile(scriptFile, 'utf8')).toBe(data)
    }
    expect(call).not.toHaveBeenCalled()
  })

  it('keeps the local library out of external and plugin calls', async () => {
    const { tools, save, call } = await setup()
    const scriptId = await save()
    for (const transport of ['plugin', 'bridge', 'http'] as const) {
      const external = { ...caller, external: { starterId: 'x', label: 'test', transport } }
      expect((await tools.call(external, 'device_list_scripts', {})).isError).toBe(true)
      expect((await tools.call(external, 'device_delete_script', { scriptId })).isError).toBe(true)
    }
    expect(await save()).toBe(scriptId)
    expect(call).not.toHaveBeenCalled()
  })
})
