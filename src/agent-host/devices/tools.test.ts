import { gatePasses } from '../permission-gates'
import { describe, expect, it, vi } from 'vitest'
import type {
  DeviceAccessAnswer,
  DeviceCall,
  DeviceCallAnswer,
  DeviceLeaseHolder,
} from '@shared/device-agent'
import type { DeviceInfo } from '@shared/device-host'
import { actionOf, DeviceArgsError, type DeviceToolDeps, DeviceTools } from './tools'

const SIMULATOR: DeviceInfo = {
  id: 'sim-1',
  name: 'iPhone 17 Pro',
  platform: 'ios',
  kind: 'simulator',
  osVersion: '27.0',
  model: 'iPhone 17 Pro',
  state: 'booted',
  connection: null,
  sessionId: 'sess-1',
  operator: null,
  problems: [],
  input: true,
  bootedByHost: false,
}

const PHYSICAL_PHONE: DeviceInfo = {
  id: 'phone-1',
  name: 'My iPhone',
  platform: 'ios',
  kind: 'physical',
  osVersion: '27.0',
  model: 'iPhone 17 Pro',
  state: 'connected',
  connection: 'usb',
  sessionId: 'sess-1',
  operator: null,
  problems: [],
  input: true,
  bootedByHost: false,
}

describe('DeviceTools element references', () => {
  it.each(['device_tap', 'device_fill'] as const)(
    'preserves current and legacy snapshot generations for %s and rejects malformed arguments',
    (name) => {
      for (const ref of ['@e3', '@e3-s123', '@e3~s123']) {
        expect(actionOf(name, { ref, text: 'test' })).toMatchObject({ ref })
        expect(actionOf(name, { ref: ref.slice(1), text: 'test' })).toMatchObject({ ref })
      }
      for (const ref of ['@e3-s', '@e3-s1-s2', '@e3-s1 --session other']) {
        expect(() => actionOf(name, { ref, text: 'test' })).toThrow(DeviceArgsError)
      }
    },
  )
})

describe('device_sequence request boundaries', () => {
  const caller = { sessionId: 'child', project: '/repo' }
  const deviceId = PHYSICAL_PHONE.id
  const steps = [
    { type: 'tap', ref: 'e3-s42', long: true },
    { type: 'fill', id: 'android:id/search_src_text', text: 'Battery' },
    { type: 'tap', label: 'Battery usage' },
  ]

  function setup() {
    const call = vi.fn(async (request: DeviceCall): Promise<DeviceCallAnswer> => {
      if (request.kind === 'list') {
        return { result: { text: '', value: { devices: [PHYSICAL_PHONE] } } }
      }
      return { result: { text: 'Done.' } }
    })
    const ask = vi.fn<DeviceToolDeps['ask']>(async () => 'session')
    const allowAlways = vi.fn()
    const tools = new DeviceTools({
      call,
      ask,
      sessionOf: () => 'parent',
      agentName: () => 'Agent',
      projectOf: () => '/repo',
      alwaysAllowed: () => false,
      allowAlways,
    })
    return { tools, call, ask, allowAlways }
  }

  it('validates every step and target before requesting access or forwarding any command', async () => {
    const { tools, call, ask } = setup()
    for (const invalid of [
      null,
      [],
      Array(9).fill(steps[2]),
      [null],
      [steps[0], { type: 'sequence', steps }],
      [steps[0], { type: 'install', path: '/app.apk' }],
      [steps[0], { type: 'launch', app: '--session' }],
      [steps[0], { type: 'button', button: 'rotate' }],
      [steps[0], { type: 'scroll', direction: 'next' }],
      [steps[0], { type: 'type', text: 'test\0--session=elsewhere' }],
      [steps[0], { type: 'fill', label: '   ', text: 'test' }],
      [steps[0], { type: 'tap', label: 'OK', id: 'ok' }],
      [steps[0], { type: 'tap', ref: '@e1' }],
      [steps[0], { type: 'tap', label: null, id: null, ref: '@e1' }],
      [{ type: 'tap', label: null, id: null, ref: null }],
      [{ type: 'tap', label: 'OK', id: 'ok', ref: null }],
      [{ type: 'fill', label: 'Search', text: null }],
      [{ type: 'button', button: null }],
      [{ type: 'scroll', direction: 'down', long: false }],
      [{ type: 'tap', label: 'OK', deviceId: null }],
      [{ type: 'type', text: 'test', args: null }],
      [{ type: 'tap', ref: '@e1-s2 --session other' }],
      [{ type: 'tap', ref: '@e1', long: 'false' }],
      [{ type: 'tap', x: 1, y: 1 }],
      [{ type: 'tap', label: 'OK', deviceId: 'other' }],
      [{ type: 'type', text: 'test', args: ['--session', 'other'] }],
    ]) {
      const result = await tools.call(caller, 'device_sequence', { deviceId, steps: invalid })
      expect(result.structuredContent).toMatchObject({ code: 'invalid_params' })
    }
    const forged = await tools.call(caller, 'device_sequence', { deviceId, steps, sequenceId: 'x' })
    expect(forged.structuredContent).toMatchObject({ code: 'invalid_params' })
    expect(call).not.toHaveBeenCalled()
    expect(ask).not.toHaveBeenCalled()
  })

  it('accepts null placeholders only for the known optional fields of each step', () => {
    const planned = [
      ...steps,
      { type: 'launch', app: 'com.android.settings' },
      { type: 'type', text: 'Battery' },
      { type: 'scroll', direction: 'down' },
      { type: 'button', button: 'back' },
    ]
    const padded = planned.map((step) => ({
      app: null,
      label: null,
      id: null,
      ref: null,
      long: null,
      text: null,
      direction: null,
      button: null,
      ...step,
    }))
    const action = actionOf('device_sequence', { deviceId, steps: padded })
    if (action?.type !== 'sequence') throw new Error('Missing sequence')
    expect(action.steps).toEqual([
      { ...steps[0], ref: '@e3-s42' },
      steps[1],
      { ...steps[2], long: false },
      ...planned.slice(3),
    ])
  })

  it('allows only an exact label or id as a postcondition and validates it before access', async () => {
    const { tools, ask, call } = setup()
    const tap = { type: 'tap', label: 'Settings' }
    for (const condition of [
      {},
      { ref: 'e3' },
      { label: ' ' },
      { label: 'A', id: 'b' },
      { label: 'A', goneLabel: ' A ' },
      { id: 'a', goneLabel: ' ' },
      { id: 'a', checked: 'false' },
      { id: 'a', command: 'tap' },
      'A',
    ]) {
      const answer = await tools.call(caller, 'device_sequence', {
        deviceId,
        steps: [tap, { ...tap, expect: condition }],
      })
      expect(answer.structuredContent).toMatchObject({ code: 'invalid_params' })
    }
    expect(ask).not.toHaveBeenCalled()
    expect(call).not.toHaveBeenCalled()
    expect(
      actionOf('device_sequence', {
        steps: [
          { ...tap, expect: { label: ' Apps ', id: null } },
          { ...tap, expect: { id: 'switch', checked: false, goneLabel: ' Connecting ' } },
          { type: 'button', button: 'back', expect: null },
        ],
      }),
    ).toMatchObject({
      steps: [
        { ...tap, expect: { label: 'Apps' } },
        { ...tap, expect: { id: 'switch', checked: false, goneLabel: 'Connecting' } },
        { type: 'button', button: 'back' },
      ],
    })
  })

  it('asks once on the parent session and sends one scoped operation with the full first ref', async () => {
    const { tools, call, ask } = setup()
    ask.mockResolvedValueOnce('deny')
    const denied = await tools.call(caller, 'device_sequence', { deviceId, steps })
    expect(denied.structuredContent).toMatchObject({ code: 'not_allowed' })
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith({ kind: 'list', sessionId: 'parent' })
    const result = await tools.call(caller, 'device_sequence', { deviceId, steps })
    expect(result.isError).toBeUndefined()
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask).toHaveBeenLastCalledWith(
      'parent',
      deviceId,
      PHYSICAL_PHONE.name,
      expect.any(AbortSignal),
    )
    expect(call).toHaveBeenCalledTimes(3)
    expect(call.mock.calls[2]![0]).toMatchObject({
      kind: 'action',
      sessionId: 'parent',
      deviceId,
      action: {
        type: 'sequence',
        sequenceId: expect.any(String),
        steps: [{ ...steps[0], ref: '@e3-s42' }, steps[1], steps[2]],
      },
    })
  })

  it('withdraws a cancelled request before a delayed device list can raise a card', async () => {
    const { tools, call, ask } = setup()
    const listed = Promise.withResolvers<DeviceCallAnswer>()
    call.mockReturnValueOnce(listed.promise)
    const controller = new AbortController()
    const result = tools.call(caller, 'device_sequence', { deviceId, steps }, controller.signal)
    controller.abort()
    expect((await result).structuredContent).toMatchObject({ code: 'stopped' })
    listed.resolve({ result: { text: '', value: { devices: [PHYSICAL_PHONE] } } })
    await new Promise((resolve) => setImmediate(resolve))
    expect(ask).not.toHaveBeenCalled()
    expect(call).toHaveBeenCalledOnce()
  })

  it('withdraws the last cancelled request and discards a late access grant', async () => {
    const { tools, call, ask, allowAlways } = setup()
    const permission = Promise.withResolvers<DeviceAccessAnswer>()
    ask.mockReturnValueOnce(permission.promise).mockResolvedValueOnce('deny')
    const controller = new AbortController()
    const result = tools.call(caller, 'device_sequence', { deviceId, steps }, controller.signal)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    controller.abort()
    expect((await result).structuredContent).toMatchObject({ code: 'stopped' })
    permission.resolve('always')
    await new Promise((resolve) => setImmediate(resolve))
    expect(call).toHaveBeenCalledTimes(1)
    expect(allowAlways).not.toHaveBeenCalled()
    expect(ask.mock.calls[0]![3].aborted).toBe(true)
    const next = await tools.call(caller, 'device_sequence', { deviceId, steps })
    expect(next.structuredContent).toMatchObject({ code: 'not_allowed' })
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('withdraws a shared card only when the last device call is cancelled', async () => {
    const { tools, call, ask } = setup()
    const permission = Promise.withResolvers<DeviceAccessAnswer>()
    ask.mockReturnValueOnce(permission.promise).mockResolvedValueOnce('deny')
    const controller = new AbortController()
    const first = tools.call(caller, 'device_sequence', { deviceId, steps })
    const sibling = { ...caller, sessionId: 'sibling' }
    const second = tools.call(sibling, 'device_snapshot', { deviceId }, controller.signal)
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    tools.turnEnded(caller.sessionId)
    expect((await first).structuredContent).toMatchObject({ code: 'stopped' })
    const signal = ask.mock.calls[0]![3]
    expect(signal.aborted).toBe(false)
    controller.abort()
    permission.resolve('session')
    expect((await second).structuredContent).toMatchObject({ code: 'stopped' })
    expect(signal.aborted).toBe(true)
    const retry = await tools.call(sibling, 'device_snapshot', { deviceId })
    expect(retry.structuredContent).toMatchObject({ code: 'not_allowed' })
    expect(call.mock.calls.map(([request]) => request.kind)).toEqual(['list', 'list'])
  })

  it.each(['device_snapshot', 'device_sequence'])(
    'keeps the shared access card for %s when its sibling sequence is cancelled',
    async (tool) => {
      const { tools, call, ask } = setup()
      const permission = Promise.withResolvers<DeviceAccessAnswer>()
      ask.mockReturnValueOnce(permission.promise)
      const controller = new AbortController()
      const first = tools.call(caller, 'device_sequence', { deviceId, steps }, controller.signal)
      const input = tool === 'device_sequence' ? { deviceId, steps } : { deviceId }
      const other = tools.call({ ...caller, sessionId: 'sibling' }, tool, input)
      await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
      controller.abort()
      expect((await first).structuredContent).toMatchObject({ code: 'stopped' })
      expect(ask.mock.calls[0]![3].aborted).toBe(false)
      permission.resolve('session')
      expect((await other).isError).toBeUndefined()
      expect(call).toHaveBeenCalledTimes(2)
      expect(call.mock.calls[1]![0]).toMatchObject({ kind: 'action', sessionId: 'parent' })
    },
  )

  it('requires a session grant for a desktop phone and binds actions to that attachment', async () => {
    const { tools, call, ask } = setup()
    const device = {
      ...SIMULATOR,
      id: 'android:emulator-5554',
      platform: 'android',
      kind: 'emulator',
      desktop: true,
      sessionId: null,
      leaseId: 'local',
    }
    const list = { result: { text: '', value: { devices: [device] } } }
    call.mockResolvedValueOnce(list).mockResolvedValueOnce(list)
    ask.mockResolvedValueOnce('deny')
    const input = { deviceId: device.id }
    expect((await tools.call(caller, 'device_open', input)).isError).toBe(true)
    expect((await tools.call(caller, 'device_snapshot', input)).isError).toBeUndefined()
    expect(call.mock.calls[2]?.[0]).toMatchObject({ kind: 'action', leaseId: 'local' })
    call.mockResolvedValueOnce(list)
    await tools.call(caller, 'device_open', input)
    expect(call.mock.calls.at(-1)?.[0]).toMatchObject({ kind: 'open', leaseId: 'local' })
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('uses only the new lease when an AVD opens under a running emulator serial', async () => {
    const { tools, call, ask } = setup()
    const avd = {
      ...SIMULATOR,
      platform: 'android',
      kind: 'emulator',
      id: 'avd:Test',
      sessionId: null,
    }
    const running = {
      ...avd,
      id: 'android:running-test-avd',
      sessionId: 'parent',
      leaseId: 'opened',
    }
    ask.mockResolvedValue('timeout')
    call.mockResolvedValueOnce({ result: { text: '', value: { devices: [avd] } } })
    call.mockResolvedValueOnce({ result: { text: 'Opened.', value: { device: running } } })
    await tools.call(caller, 'device_open', { deviceId: avd.id })
    const input = { deviceId: running.id, steps }
    const result = await tools.call(caller, 'device_sequence', input)
    expect(result.isError).toBeUndefined()
    expect(call.mock.calls[2]![0]).toMatchObject({
      kind: 'action',
      deviceId: running.id,
      leaseId: 'opened',
    })
    expect(ask).not.toHaveBeenCalled()
    call.mockResolvedValueOnce({ error: { code: 'not_open', message: 'Lease changed' } })
    expect((await tools.call(caller, 'device_sequence', input)).isError).toBe(true)
    call.mockResolvedValueOnce({
      result: { text: '', value: { devices: [{ ...running, leaseId: 'replacement' }] } },
    })
    expect((await tools.call(caller, 'device_sequence', input)).structuredContent).toMatchObject({
      code: 'not_allowed',
    })
    expect(ask).toHaveBeenCalledOnce()
  })

  it.each(['revoke', 'forget'])('invalidates a delayed permission reply on %s', async (stop) => {
    const { tools, ask } = setup()
    const permission = Promise.withResolvers<DeviceAccessAnswer>()
    ask.mockReturnValueOnce(permission.promise).mockResolvedValueOnce('deny')
    const first = tools.call(caller, 'device_sequence', { deviceId, steps })
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    if (stop === 'revoke') tools.revoke('parent', deviceId)
    else tools.forget('parent')
    expect((await first).structuredContent).toMatchObject({ code: 'stopped' })
    permission.resolve('session')
    await new Promise((resolve) => setImmediate(resolve))
    const next = await tools.call(caller, 'device_sequence', { deviceId, steps })
    expect(next.structuredContent).toMatchObject({ code: 'not_allowed' })
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it.each(['abort', 'revoke', 'forget', 'child turn end', 'parent turn end'])(
    'cancels only its own in-flight request on %s',
    async (stop) => {
      const { tools, call } = setup()
      const response = Promise.withResolvers<DeviceCallAnswer>()
      call.mockResolvedValueOnce({ result: { text: '', value: { devices: [PHYSICAL_PHONE] } } })
      call.mockReturnValueOnce(response.promise)
      const controller = new AbortController()
      const result = tools.call(caller, 'device_sequence', { deviceId, steps }, controller.signal)
      await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2))
      const sent = call.mock.calls[1]![0]
      if (sent.kind !== 'action' || sent.action.type !== 'sequence')
        throw new Error('Missing sequence')
      tools.revoke('parent', 'other')
      tools.forget('other')
      tools.turnEnded('other')
      expect(call).toHaveBeenCalledTimes(2)
      if (stop === 'abort') controller.abort()
      if (stop === 'revoke') tools.revoke('parent', deviceId)
      if (stop === 'forget') tools.forget('parent')
      if (stop === 'child turn end') tools.turnEnded('child')
      if (stop === 'parent turn end') tools.turnEnded('parent')
      expect(call).toHaveBeenLastCalledWith({
        kind: 'cancel_sequence',
        sessionId: 'parent',
        deviceId,
        sequenceId: sent.action.sequenceId,
      })
      response.resolve({ error: { code: 'stopped', message: 'Stopped.' } })
      expect((await result).structuredContent).toMatchObject({ code: 'stopped' })
      controller.abort()
      expect(call).toHaveBeenCalledTimes(3)
    },
  )
})

describe('DeviceTools simulator vs physical phone guardrails', () => {
  it('auto-allows simulators when fullAccess/relaxedSurfaceAccess is true, while physical phones always ask unless alwaysAllowed or shared', async () => {
    const asked: string[] = []
    const used: string[] = []
    let fullAccess = true
    const always = new Set<string>()

    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        if (call.kind === 'list') {
          return {
            result: {
              text: 'devices',
              value: { devices: [SIMULATOR, PHYSICAL_PHONE] },
            },
          }
        }
        return { result: { text: 'ok', value: { ok: true } } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (_sid, deviceId): Promise<DeviceAccessAnswer> => {
        asked.push(deviceId)
        return 'deny'
      }),
      alwaysAllowed: (deviceId) => always.has(deviceId),
      allowAlways: (deviceId) => {
        always.add(deviceId)
      },
      fullAccess: () => fullAccess,
      used: (_sid, name) => used.push(name),
    })

    const caller = { sessionId: 'sess-1', project: '/repo/app' }

    // 1. Simulator already attached by user auto-allows when fullAccess/relaxed is true.
    const simResult = await tools.call(caller, 'device_snapshot', { deviceId: 'sim-1' })
    expect(simResult.isError).toBeUndefined()
    expect(asked).toEqual([])
    expect(used).toEqual(['iPhone 17 Pro'])

    // 2. Physical phone ALWAYS asks even when fullAccess/relaxed is true.
    const phoneResult = await tools.call(caller, 'device_snapshot', { deviceId: 'phone-1' })
    expect(phoneResult.isError).toBe(true)
    expect(asked).toEqual(['phone-1'])

    // 3. Turning strict mode on (fullAccess=false) restores ask for simulators in a new session.
    fullAccess = false
    const simStrict = await tools.call(
      { sessionId: 'sess-2', project: '/repo/app' },
      'device_snapshot',
      { deviceId: 'sim-1' },
    )
    expect(simStrict.isError).toBe(true)
    expect(asked).toEqual(['phone-1', 'sim-1'])
  })

  it('deduplicates concurrent first calls before device list resolves into a single access prompt', async () => {
    let resolveList!: () => void
    const listGate = new Promise<void>((resolve) => {
      resolveList = resolve
    })
    let resolveAsk!: (answer: DeviceAccessAnswer) => void
    const askGate = new Promise<DeviceAccessAnswer>((resolve) => {
      resolveAsk = resolve
    })
    const listCalls: DeviceCall[] = []
    const otherCalls: DeviceCall[] = []
    const ask = vi.fn(async (): Promise<DeviceAccessAnswer> => askGate)

    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        if (call.kind === 'list') {
          listCalls.push(call)
          await listGate
          return { result: { text: 'devices', value: { devices: [PHYSICAL_PHONE] } } }
        }
        otherCalls.push(call)
        return { result: { text: 'ok', value: { ok: true } } }
      }),
      // Subagent calls map to the parent session and must share its access card.
      sessionOf: () => 'sess-1',
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask,
      alwaysAllowed: () => false,
      allowAlways: () => {},
    })

    const first = tools.call({ sessionId: 'sess-1', project: '/repo/app' }, 'device_open', {
      deviceId: 'phone-1',
    })
    const second = tools.call({ sessionId: 'sub-1', project: '/repo/app' }, 'device_snapshot', {
      deviceId: 'phone-1',
    })

    // Both calls reached access() concurrently; only one list query should have been sent.
    expect(listCalls).toHaveLength(1)
    resolveList()
    for (let i = 0; i < 10 && ask.mock.calls.length === 0; i++) {
      await Promise.resolve()
    }
    expect(ask).toHaveBeenCalledTimes(1)

    resolveAsk('session')
    const [openRes, snapRes] = await Promise.all([first, second])
    expect(openRes.isError).toBeUndefined()
    expect(snapRes.isError).toBeUndefined()
    expect(otherCalls.map((call) => call.kind)).toEqual(['open', 'action'])
  })

  it('shares denial across concurrent callers and clears the placeholder for later retries', async () => {
    let resolveList!: () => void
    const listGate = new Promise<void>((resolve) => {
      resolveList = resolve
    })
    const answers: DeviceAccessAnswer[] = ['deny', 'always']
    const ask = vi.fn(async (): Promise<DeviceAccessAnswer> => answers.shift()!)
    const allowAlways = vi.fn()
    let listCount = 0

    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        if (call.kind === 'list') {
          listCount += 1
          if (listCount === 1) await listGate
          return { result: { text: 'devices', value: { devices: [PHYSICAL_PHONE] } } }
        }
        return { result: { text: 'ok', value: { ok: true } } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask,
      alwaysAllowed: () => false,
      allowAlways,
    })

    const caller = { sessionId: 'sess-1', project: '/repo/app' }
    const first = tools.call(caller, 'device_snapshot', { deviceId: 'phone-1' })
    const second = tools.call(caller, 'device_screenshot', { deviceId: 'phone-1' })
    resolveList()

    const [res1, res2] = await Promise.all([first, second])
    expect(ask).toHaveBeenCalledTimes(1)
    expect(res1.isError).toBe(true)
    expect(res2.isError).toBe(true)

    // Subsequent call after denial asks again cleanly and records allowAlways once.
    const retry = await tools.call(caller, 'device_snapshot', { deviceId: 'phone-1' })
    expect(ask).toHaveBeenCalledTimes(2)
    expect(allowAlways).toHaveBeenCalledTimes(1)
    expect(allowAlways).toHaveBeenCalledWith('phone-1')
    expect(retry.isError).toBeUndefined()
  })

  it('clears the pending placeholder if asking rejects so subsequent calls can retry', async () => {
    let attempt = 0
    const ask = vi.fn(async (): Promise<DeviceAccessAnswer> => {
      attempt += 1
      if (attempt === 1) throw new Error('prompt failed')
      return 'session'
    })

    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        if (call.kind === 'list') {
          return { result: { text: 'devices', value: { devices: [PHYSICAL_PHONE] } } }
        }
        return { result: { text: 'ok', value: { ok: true } } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask,
      alwaysAllowed: () => false,
      allowAlways: () => {},
    })

    const caller = { sessionId: 'sess-1', project: '/repo/app' }
    await expect(tools.call(caller, 'device_snapshot', { deviceId: 'phone-1' })).rejects.toThrow(
      'prompt failed',
    )
    const next = await tools.call(caller, 'device_snapshot', { deviceId: 'phone-1' })
    expect(ask).toHaveBeenCalledTimes(2)
    expect(next.isError).toBeUndefined()
  })
})

describe('DeviceTools screenshot MIME emission', () => {
  const PNG_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]).toString(
    'base64',
  )
  const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')
  const UNKNOWN_B64 = Buffer.from('plain-bytes').toString('base64')

  async function takeScreenshot(result: {
    image: string
    imageMimeType?: 'image/jpeg' | 'image/png'
  }) {
    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        if (call.kind === 'list') {
          return { result: { text: 'devices', value: { devices: [SIMULATOR] } } }
        }
        return { result: { text: 'Screenshot of the device.', ...result } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'session'),
      alwaysAllowed: () => true,
      allowAlways: () => {},
    })
    return tools.call({ sessionId: 'sess-1', project: '/repo/app' }, 'device_screenshot', {
      deviceId: 'sim-1',
    })
  }

  it('emits image/jpeg when JPEG bytes and imageMimeType are returned', async () => {
    const res = await takeScreenshot({ image: JPEG_B64, imageMimeType: 'image/jpeg' })
    expect(res.content).toEqual([
      { type: 'text', text: 'Screenshot of the device.' },
      { type: 'image', data: JPEG_B64, mimeType: 'image/jpeg' },
    ])
  })

  it('emits image/png when PNG bytes are returned', async () => {
    const res = await takeScreenshot({ image: PNG_B64, imageMimeType: 'image/png' })
    expect(res.content).toEqual([
      { type: 'text', text: 'Screenshot of the device.' },
      { type: 'image', data: PNG_B64, mimeType: 'image/png' },
    ])
  })

  it('prefers magic-byte sniffing over omitted or mismatched imageMimeType', async () => {
    const jpegWithoutHint = await takeScreenshot({ image: JPEG_B64 })
    expect(jpegWithoutHint.content[1]).toEqual({
      type: 'image',
      data: JPEG_B64,
      mimeType: 'image/jpeg',
    })

    const jpegMismatchedHint = await takeScreenshot({
      image: JPEG_B64,
      imageMimeType: 'image/png',
    })
    expect(jpegMismatchedHint.content[1]).toEqual({
      type: 'image',
      data: JPEG_B64,
      mimeType: 'image/jpeg',
    })

    const pngMismatchedHint = await takeScreenshot({
      image: PNG_B64,
      imageMimeType: 'image/jpeg',
    })
    expect(pngMismatchedHint.content[1]).toEqual({
      type: 'image',
      data: PNG_B64,
      mimeType: 'image/png',
    })
  })

  it('falls back to imageMimeType or image/png when bytes have no recognized image signature', async () => {
    const withHint = await takeScreenshot({ image: UNKNOWN_B64, imageMimeType: 'image/jpeg' })
    expect(withHint.content[1]).toEqual({
      type: 'image',
      data: UNKNOWN_B64,
      mimeType: 'image/jpeg',
    })

    const withoutHint = await takeScreenshot({ image: UNKNOWN_B64 })
    expect(withoutHint.content[1]).toEqual({
      type: 'image',
      data: UNKNOWN_B64,
      mimeType: 'image/png',
    })
  })

  it.each(['full', 'auto'] as const)(
    'allows physical devices directly in %s, while Ask with relaxed surface access still prompts',
    async (tier) => {
      const askFull = vi.fn(async (): Promise<DeviceAccessAnswer> => 'deny')
      const usedFull = vi.fn()
      const fullTools = new DeviceTools({
        call: vi.fn(async (call: DeviceCall) =>
          call.kind === 'list'
            ? { result: { text: 'devices', value: { devices: [PHYSICAL_PHONE] } } }
            : { result: { text: 'ok', value: { ok: true } } },
        ),
        sessionOf: (sid) => sid,
        agentName: () => 'Claude Code',
        projectOf: () => '/repo/app',
        ask: askFull,
        alwaysAllowed: () => false,
        allowAlways: () => {},
        fullAccess: () => true,
        physicalDirect: () => gatePasses(tier, 'device.physical'),
        used: usedFull,
      })

      const fullRes = await fullTools.call(
        { sessionId: 'sess-full', project: '/repo/app' },
        'device_snapshot',
        { deviceId: 'phone-1' },
      )
      expect(fullRes.isError).toBeUndefined()
      expect(askFull).not.toHaveBeenCalled()
      expect(usedFull).toHaveBeenCalledWith('sess-full', PHYSICAL_PHONE.name)

      const askRelaxed = vi.fn(async (): Promise<DeviceAccessAnswer> => 'deny')
      const relaxedTools = new DeviceTools({
        call: vi.fn(async (call: DeviceCall) =>
          call.kind === 'list'
            ? { result: { text: 'devices', value: { devices: [PHYSICAL_PHONE] } } }
            : { result: { text: 'ok', value: { ok: true } } },
        ),
        sessionOf: (sid) => sid,
        agentName: () => 'Claude Code',
        projectOf: () => '/repo/app',
        ask: askRelaxed,
        alwaysAllowed: () => false,
        allowAlways: () => {},
        fullAccess: () => true,
        physicalDirect: () => gatePasses('ask', 'device.physical'),
      })

      const relaxedRes = await relaxedTools.call(
        { sessionId: 'sess-relaxed', project: '/repo/app' },
        'device_snapshot',
        { deviceId: 'phone-1' },
      )
      expect(relaxedRes.isError).toBe(true)
      expect(askRelaxed).toHaveBeenCalledTimes(1)
    },
  )
})

describe('DeviceTools lease holder diagnostics and safe auto-reclaim (#6621)', () => {
  const EMULATOR: DeviceInfo = {
    id: 'android:emulator-5554',
    name: 'SM N9810',
    platform: 'android',
    kind: 'emulator',
    osVersion: '9',
    model: 'SM N9810',
    state: 'booted',
    connection: null,
    sessionId: 'sess-old',
    operator: null,
    problems: [],
    input: true,
    bootedByHost: false,
  }

  function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
    return result.content[0]?.type === 'text' ? (result.content[0].text ?? '') : ''
  }

  it('shows holder title, internal ID, status, and watched state in device_list and reclaims orphan leases', async () => {
    let devices: DeviceInfo[] = [
      { ...EMULATOR, sessionId: 'sess-closed', leaseId: 'current-lease' },
      { ...SIMULATOR, sessionId: 'sess-archived' },
      { ...PHYSICAL_PHONE, sessionId: 'sess-running' },
    ]
    const calls: DeviceCall[] = []
    const holders: Record<string, DeviceLeaseHolder> = {
      'sess-closed': {
        sessionId: 'sess-closed',
        title: 'LDPlayer Debug',
        status: 'closed',
        running: false,
        showing: false,
        ended: false,
      },
      'sess-archived': {
        sessionId: 'sess-archived',
        title: 'Old Archived Task',
        status: 'archived',
        running: false,
        showing: false,
        ended: true,
      },
      'sess-running': {
        sessionId: 'sess-running',
        title: 'Release Check',
        status: 'running',
        running: true,
        showing: true,
        ended: false,
      },
    }

    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall) => {
        calls.push(call)
        if (call.kind === 'reclaim_ended') {
          const ended = new Set(call.sessionIds)
          devices = devices.map((d) =>
            d.sessionId && ended.has(d.sessionId) ? { ...d, sessionId: null } : d,
          )
          return { result: { text: 'Reclaimed.' } }
        }
        return {
          result: {
            text: 'fallback',
            value: { devices, watchedIds: [PHYSICAL_PHONE.id] },
          },
        }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'session'),
      alwaysAllowed: () => false,
      allowAlways: () => {},
      inspectHolder: (sid) => holders[sid]!,
    })

    const res = await tools.call({ sessionId: 'sess-cur', project: '/repo/app' }, 'device_list', {})
    expect(res.isError).toBeUndefined()
    expect(calls.map((c) => c.kind)).toEqual(['list', 'reclaim_ended', 'list'])
    expect(calls[1]).toEqual({ kind: 'reclaim_ended', sessionIds: ['sess-archived'] })
    const output = textOf(res)
    expect(output).toContain('in use by session "LDPlayer Debug" [id: sess-closed, status: closed]')
    expect(output).toContain(
      'in use by session "Release Check" [id: sess-running, status: running, watched]',
    )
    expect(output).not.toContain('sess-archived')
    expect(JSON.stringify(res)).not.toContain('current-lease')

    const pluginList = await tools.call(
      {
        sessionId: 'plugin-caller',
        project: '/repo/app',
        external: { transport: 'plugin', starterId: 'plugin', label: 'Devices' },
      },
      'device_list',
      {},
    )
    expect(pluginList.structuredContent).toMatchObject({
      devices: [
        { id: EMULATOR.id, held: true, leaseId: 'current-lease' },
        { id: SIMULATOR.id, held: false, leaseId: null },
        { id: PHYSICAL_PHONE.id, held: true },
      ],
    })
    expect(JSON.stringify(pluginList)).not.toMatch(
      /sess-closed|LDPlayer Debug|sess-running|Release Check/,
    )
  })

  it('gives a plugin the resulting boot lease without reclaiming another session on a race', async () => {
    const device = { ...EMULATOR, leaseId: 'new-lease', sessionId: 'plugin-caller' }
    const caller = {
      sessionId: device.sessionId,
      project: '/repo/app',
      external: { transport: 'plugin' as const, starterId: 'plugin', label: 'Devices' },
    }
    const call = vi.fn(async (): Promise<DeviceCallAnswer> => ({
      result: { text: 'Opened.', value: { device } },
    }))
    const tools = new DeviceTools({
      call,
      sessionOf: (sid) => sid,
      agentName: () => 'Devices',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'deny'),
      alwaysAllowed: () => true,
      allowAlways: () => {},
      inspectHolder: () => ({
        sessionId: 'other-session',
        title: 'Other session',
        status: 'ready',
        ended: false,
        showing: false,
        running: false,
      }),
    })
    const input = { deviceId: 'avd:My_phone' }
    const result = await tools.call(caller, 'device_open', input)
    expect(result.structuredContent).toEqual({ deviceId: device.id, leaseId: device.leaseId })
    call.mockResolvedValueOnce({
      error: {
        code: 'busy',
        message: 'Busy',
        data: { sessionId: 'other-session', kind: 'emulator' },
      },
    })
    const busy = await tools.call(caller, 'device_open', input)
    expect(busy.isError).toBe(true)
    expect(JSON.stringify(busy)).not.toContain('other-session')
    expect(call).toHaveBeenCalledTimes(2)
  })

  it('auto-reclaims an idle unwatched historical emulator on device_open and names the source session', async () => {
    const calls: DeviceCall[] = []
    let holderId: string | null = 'sess-closed'
    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall): Promise<DeviceCallAnswer> => {
        calls.push(call)
        if (call.kind === 'list') {
          return {
            result: {
              text: 'list',
              value: { devices: [{ ...EMULATOR, sessionId: holderId }], watchedIds: [] },
            },
          }
        }
        if (call.kind === 'open') {
          if (holderId && holderId !== call.sessionId) {
            if (
              call.reclaimFrom?.sessionId === holderId &&
              call.reclaimFrom.reason === 'idle_virtual'
            ) {
              const previous = holderId
              holderId = call.sessionId
              return {
                result: {
                  text: `Opened ${EMULATOR.name} (${EMULATOR.id}). It is shown beside the session.`,
                  value: {
                    device: { ...EMULATOR, sessionId: call.sessionId },
                    reclaimedFrom: previous,
                    reclaimReason: 'idle_virtual',
                  },
                },
              }
            }
            return {
              error: {
                code: 'busy',
                message: 'Another session is using this device',
                data: {
                  sessionId: holderId,
                  watched: false,
                  activeTurn: false,
                  kind: 'emulator',
                },
              },
            }
          }
          return { result: { text: 'Opened.', value: { device: EMULATOR } } }
        }
        return { result: { text: 'ok' } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'deny'),
      alwaysAllowed: () => false,
      allowAlways: () => {},
      inspectHolder: () => ({
        sessionId: 'sess-closed',
        title: 'Old Emulator Session',
        status: 'closed',
        running: false,
        showing: false,
        ended: false,
      }),
    })

    const res = await tools.call({ sessionId: 'sess-new', project: '/repo/app' }, 'device_open', {
      deviceId: EMULATOR.id,
    })
    expect(res.isError).toBeUndefined()
    expect(calls.filter((c) => c.kind === 'open')).toHaveLength(2)
    expect(calls.filter((c) => c.kind === 'open')[1]).toMatchObject({
      kind: 'open',
      reclaimFrom: { sessionId: 'sess-closed', reason: 'idle_virtual' },
    })
    const out = textOf(res)
    expect(out).toContain('Opened SM N9810 (android:emulator-5554).')
    expect(out).toContain(
      'Reclaimed from idle session "Old Emulator Session" (id: sess-closed, status: closed).',
    )
  })

  it('refuses auto-reclaim and reports holder diagnostics for running, viewed, watched, and physical devices', async () => {
    const cases: Array<{
      label: string
      device: DeviceInfo
      holder: DeviceLeaseHolder
      busyData: { watched: boolean; activeTurn: boolean; kind: DeviceInfo['kind'] }
      expectSnippet: string
    }> = [
      {
        label: 'running session on emulator',
        device: { ...EMULATOR, sessionId: 'sess-run' },
        holder: {
          sessionId: 'sess-run',
          title: 'Active Build',
          status: 'running',
          running: true,
          showing: false,
          ended: false,
        },
        busyData: { watched: false, activeTurn: false, kind: 'emulator' },
        expectSnippet: 'session "Active Build" (id: sess-run, status: running)',
      },
      {
        label: 'viewed idle session on emulator',
        device: { ...EMULATOR, sessionId: 'sess-viewed' },
        holder: {
          sessionId: 'sess-viewed',
          title: 'Inspect Screen',
          status: 'ready',
          running: false,
          showing: true,
          ended: false,
        },
        busyData: { watched: false, activeTurn: false, kind: 'emulator' },
        expectSnippet:
          'session "Inspect Screen" (id: sess-viewed, status: ready, currently viewed)',
      },
      {
        label: 'stream-watched idle session on emulator',
        device: { ...EMULATOR, sessionId: 'sess-stream' },
        holder: {
          sessionId: 'sess-stream',
          title: 'Stream Watcher',
          status: 'ready',
          running: false,
          showing: false,
          ended: false,
        },
        busyData: { watched: true, activeTurn: false, kind: 'emulator' },
        expectSnippet:
          'session "Stream Watcher" (id: sess-stream, status: ready, currently viewed)',
      },
      {
        label: 'physical phone held by idle closed session',
        device: { ...PHYSICAL_PHONE, sessionId: 'sess-phone' },
        holder: {
          sessionId: 'sess-phone',
          title: 'iPhone QA',
          status: 'closed',
          running: false,
          showing: false,
          ended: false,
        },
        busyData: { watched: false, activeTurn: false, kind: 'physical' },
        expectSnippet:
          'Physical device is in use by session "iPhone QA" (id: sess-phone, status: closed)',
      },
    ]

    for (const scenario of cases) {
      const openCalls: DeviceCall[] = []
      const tools = new DeviceTools({
        call: vi.fn(async (call: DeviceCall): Promise<DeviceCallAnswer> => {
          if (call.kind === 'list') {
            return { result: { text: 'list', value: { devices: [scenario.device] } } }
          }
          if (call.kind === 'open') {
            openCalls.push(call)
            return {
              error: {
                code: 'busy',
                message: 'Another session is using this device',
                data: { sessionId: scenario.holder.sessionId, ...scenario.busyData },
              },
            }
          }
          return { result: { text: 'ok' } }
        }),
        sessionOf: (sid) => sid,
        agentName: () => 'Claude Code',
        projectOf: () => '/repo/app',
        ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'session'),
        alwaysAllowed: () => true,
        allowAlways: () => {},
        inspectHolder: () => scenario.holder,
      })

      const res = await tools.call({ sessionId: 'sess-new', project: '/repo/app' }, 'device_open', {
        deviceId: scenario.device.id,
      })
      expect(res.isError, scenario.label).toBe(true)
      expect(openCalls, scenario.label).toHaveLength(1)
      expect(textOf(res), scenario.label).toContain(scenario.expectSnippet)
      expect(res.structuredContent, scenario.label).toMatchObject({
        code: 'busy',
        sessionId: scenario.holder.sessionId,
        holder: {
          sessionId: scenario.holder.sessionId,
          title: scenario.holder.title,
          status: scenario.holder.status,
        },
      })
    }
  })

  it('reclaims an orphan ended lease even on a physical device once access is allowed', async () => {
    const openCalls: DeviceCall[] = []
    let holderId: string | null = 'sess-deleted'
    const tools = new DeviceTools({
      call: vi.fn(async (call: DeviceCall): Promise<DeviceCallAnswer> => {
        if (call.kind === 'list') {
          return {
            result: {
              text: 'list',
              value: { devices: [{ ...PHYSICAL_PHONE, sessionId: holderId }] },
            },
          }
        }
        if (call.kind === 'open') {
          openCalls.push(call)
          if (call.reclaimFrom?.reason === 'ended' && call.reclaimFrom.sessionId === holderId) {
            holderId = call.sessionId
            return {
              result: {
                text: `Opened ${PHYSICAL_PHONE.name} (${PHYSICAL_PHONE.id}).`,
                value: {
                  device: { ...PHYSICAL_PHONE, sessionId: call.sessionId },
                  reclaimedFrom: 'sess-deleted',
                  reclaimReason: 'ended',
                },
              },
            }
          }
          return {
            error: {
              code: 'busy',
              message: 'Another session is using this device',
              data: {
                sessionId: holderId,
                watched: false,
                activeTurn: false,
                kind: 'physical',
              },
            },
          }
        }
        return { result: { text: 'ok' } }
      }),
      sessionOf: (sid) => sid,
      agentName: () => 'Claude Code',
      projectOf: () => '/repo/app',
      ask: vi.fn(async (): Promise<DeviceAccessAnswer> => 'session'),
      alwaysAllowed: () => true,
      allowAlways: () => {},
      inspectHolder: () => ({
        sessionId: 'sess-deleted',
        title: null,
        status: 'missing',
        running: false,
        showing: false,
        ended: true,
      }),
    })

    const res = await tools.call({ sessionId: 'sess-new', project: '/repo/app' }, 'device_open', {
      deviceId: PHYSICAL_PHONE.id,
    })
    expect(res.isError).toBeUndefined()
    expect(openCalls).toHaveLength(2)
    expect(openCalls[1]).toMatchObject({
      reclaimFrom: { sessionId: 'sess-deleted', reason: 'ended' },
    })
    expect(textOf(res)).toContain(
      'Reclaimed from missing session (id: sess-deleted, status: missing).',
    )
  })
})
