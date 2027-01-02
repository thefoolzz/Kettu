import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ControlWait } from '@shared/control'
import {
  ActionError,
  AgentActions,
  agentDeviceStateDir,
  isAgentDeviceDaemonCommand,
  LOG_TAIL_MAX_BYTES,
  readAgentDeviceDaemonPid,
  readBoundedLogTail,
  reapAgentDeviceDaemonByStateFile,
} from './agent'
import type { FoundDevice, Tools } from './discovery'

const DEVICE_A: FoundDevice = {
  id: 'android:emulator-5554',
  platform: 'android',
  kind: 'emulator',
  name: 'Pixel 9',
  osVersion: '16',
  model: null,
  state: 'booted',
  connection: null,
  problems: [],
  target: 'emulator-5554',
}

const DEVICE_B: FoundDevice = {
  id: 'ios-sim:0E02CA7B-60D9-40F6-BCE1-C66A3DECAAEF',
  platform: 'ios',
  kind: 'simulator',
  name: 'iPhone 17',
  osVersion: '19',
  model: null,
  state: 'booted',
  connection: null,
  problems: [],
  target: '0E02CA7B-60D9-40F6-BCE1-C66A3DECAAEF',
}

const TOOLS: Tools = { xcrun: '/usr/bin/xcrun', adb: '/sdk/adb', emulator: '/sdk/emulator' }

const dirs: string[] = []

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'kettu-agent-device-test-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('AgentActions input arguments', () => {
  it('keeps selectors and text literal and preserves pinned refs and coordinates', async () => {
    const calls: string[][] = []
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          return { code: 0, stdout: 'ok', stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    await actions.run('s1', DEVICE_A, { type: 'tap', label: '搜索 "A\\B" || id="other"' }, signal)
    await actions.run('s1', DEVICE_A, { type: 'tap', id: 'app:id/title', long: true }, signal)
    await actions.run(
      's1',
      DEVICE_A,
      { type: 'fill', id: 'android:id/search_src_text', text: '电池' },
      signal,
    )
    await actions.run(
      's1',
      DEVICE_A,
      { type: 'fill', label: 'Search here', text: 'two words' },
      signal,
    )
    await actions.run('s1', DEVICE_A, { type: 'tap', ref: '@e3-s42' }, signal)
    await actions.run('s1', DEVICE_A, { type: 'fill', ref: '@e4-s43', text: 'value' }, signal)
    await actions.run('s1', DEVICE_A, { type: 'tap', x: 10, y: 20 }, signal)
    await actions.run('s1', DEVICE_A, { type: 'type', text: 'two words' }, signal)
    await actions.run('s1', DEVICE_A, { type: 'type', text: '-v' }, signal)
    await actions.run('s1', DEVICE_A, { type: 'type', text: '--' }, signal)
    await actions.run(
      's1',
      DEVICE_A,
      { type: 'fill', id: 'app:id/value', text: '--session=other' },
      signal,
    )
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    await actions.run('s1', DEVICE_A, launch, signal)
    const sequence = { gate: async () => {} }
    await actions.run('s1', DEVICE_A, launch, signal, sequence)
    await actions.run('s1', DEVICE_A, { type: 'snapshot' }, signal, sequence)
    await actions.run('s1', DEVICE_A, { type: 'snapshot' }, signal)

    const session = ['--session', calls[0].at(-1)]
    const settle = ['--settle', '--settle-quiet', '120', ...session]
    const open = [
      'open',
      launch.app,
      '--platform',
      'android',
      '--serial',
      DEVICE_A.target,
      ...session,
      '--relaunch',
    ]
    expect(calls.slice(1)).toEqual([
      ['press', 'label="搜索 \\"A\\\\B\\" || id=\\"other\\""', ...settle],
      ['longpress', 'id="app:id/title"', ...settle],
      ['fill', 'id="android:id/search_src_text"', '电池', ...settle],
      ['fill', 'label="Search here"', 'two words', ...settle],
      ['press', '@e3-s42', ...settle],
      ['fill', '@e4-s43', 'value', ...settle],
      ['press', '10', '20', ...settle],
      ['type', 'two words', ...session],
      ['type', ...session, '--', '-v'],
      ['type', ...session, '--', '--'],
      ['fill', 'id="app:id/value"', ...settle, '--', '--session=other'],
      open,
      open,
      ['snapshot', '-i', '--force-full', ...session],
      ['snapshot', '-i', '--force-full', ...session],
    ])
    await actions.dispose()
  })

  it('keeps echoed selectors and entered text out of failure logs', async () => {
    const log = vi.fn()
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      log,
      'darwin',
      {
        execCli: async (args) => {
          if (args[0] === 'press' || args[0] === 'fill') {
            return { code: 1, stdout: '', stderr: 'Error (AMBIGUOUS_MATCH): ' + args.join(' ') }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    await expect(
      actions.run('s1', DEVICE_A, { type: 'tap', label: 'Private' }, signal),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_MATCH' })
    await expect(
      actions.run('s1', DEVICE_A, { type: 'fill', id: 'private_field', text: 'secret' }, signal),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_MATCH' })
    expect(log.mock.calls.flat().join('\n')).not.toMatch(/Private|private_field|secret/)
    await actions.dispose()
  })

  it('reads iOS fill evidence without interpreting flag-like text as a CLI option', async () => {
    const cli: string[][] = []
    const log = vi.fn()
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      log,
      'darwin',
      {
        execCli: async (args) => {
          cli.push(args)
          if (args[0] === 'press') {
            const error = { code: 'AMBIGUOUS_MATCH', message: 'Multiple matches for private label' }
            return { code: 1, stdout: JSON.stringify({ ok: false, error }), stderr: '' }
          }
          const data = {
            verification: 'unconfirmed',
            requested: '--private',
            settle: { settled: true },
          }
          return { code: 0, stdout: JSON.stringify({ ok: true, data }), stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    const gate = async () => {}
    const fill = { type: 'fill', id: 'amount', text: '--private' } as const
    await expect(actions.run('one', DEVICE_B, fill, signal, { gate })).rejects.toMatchObject({
      code: 'unconfirmed_fill',
      message: expect.not.stringContaining('--private'),
    })
    expect(cli[1]).toContain('--json')
    expect(cli[1]?.slice(-2)).toEqual(['--', '--private'])
    await expect(
      actions.run('one', DEVICE_B, { type: 'tap', label: 'private label' }, signal, { gate }),
    ).rejects.toMatchObject({ code: 'AMBIGUOUS_MATCH' })
    expect(log.mock.calls.flat().join(' ')).not.toContain('private')
    await actions.dispose()
  })

  it('stops on a successful CLI dispatch whose screen never settled', async () => {
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          const data = { settle: { settled: false } }
          const stdout = args.includes('--json') ? JSON.stringify({ ok: true, data }) : 'Done.'
          return { code: 0, stdout, stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    const sequence = { gate: async () => {} }
    for (const [device, action] of [
      [DEVICE_B, { type: 'tap', label: 'Search' }],
      [DEVICE_B, { type: 'scroll', direction: 'up' }],
      [DEVICE_B, { type: 'button', button: 'back' }],
    ] as const) {
      await expect(actions.run('one', device, action, signal, sequence)).rejects.toMatchObject({
        code: 'unsettled',
      })
    }
    await actions.dispose()
  })
})

describe('Android sequence dispatch', () => {
  async function setup() {
    const dataDir = await makeTempDir()
    const inputs = vi.fn(async (): Promise<Record<string, unknown>> => ({
      x: 41,
      y: 83,
      settle: { settled: true },
    }))
    const cli: string[][] = []
    const commands: unknown[] = []
    const log = vi.fn()
    const gate = vi.fn(async () => {})
    const list = vi.fn<() => string | undefined>()
    let serial = DEVICE_A.target
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      log,
      'darwin',
      {
        execCli: async (args) => {
          cli.push(args)
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        deviceTransport: async (request, context) => {
          if (request.command === 'session_list') {
            const reason = list()
            if (reason) {
              return {
                ok: false,
                error: { code: 'COMMAND_FAILED', message: 'Offline', details: { reason } },
              }
            }
            const session = { device: 'Pixel', platform: 'android', createdAt: 1 }
            return {
              ok: true,
              data: {
                sessions: [
                  { ...session, name: 'other', id: DEVICE_A.target },
                  { ...session, name: request.session, id: serial },
                ],
              },
            }
          }
          commands.push({ ...request, signal: context?.signal })
          return { ok: true, data: await inputs() }
        },
      },
    )
    const controller = new AbortController()
    const run = (action: Parameters<AgentActions['run']>[2], afterLaunch = false) =>
      actions.run('one', DEVICE_A, action, controller.signal, { gate, afterLaunch })
    return {
      actions,
      run,
      cli,
      commands,
      inputs,
      log,
      gate,
      list,
      controller,
      dataDir,
      move: () => {
        serial = 'another'
      },
    }
  }

  it('binds back to the same Android session and stops on an uncertain result', async () => {
    const { actions, run, commands, inputs, cli, move } = await setup()
    const back = { type: 'button', button: 'back' } as const
    await run({ type: 'launch', app: 'com.android.settings' })
    inputs.mockResolvedValueOnce({ message: 'Back', settle: { settled: false } })
    await expect(run(back)).rejects.toMatchObject({ code: 'unsettled' })
    move()
    await expect(run(back)).rejects.toMatchObject({ code: 'session_mismatch' })
    expect(commands).toMatchObject([
      {
        command: 'back',
        flags: { platform: 'android', serial: DEVICE_A.target, settle: true, settleQuietMs: 120 },
      },
    ])
    expect(cli.map(([name]) => name)).toEqual(['open'])
    await actions.dispose()
  })

  it('waits for a fresh Android target without repeating an input or relying on video alone', async () => {
    const { actions, run, inputs, commands, gate, controller } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    const node = {
      index: 0,
      label: 'Apps',
      enabled: true,
      rect: { x: 2, y: 4, width: 10, height: 8 },
    }
    let frame = 1
    inputs.mockImplementationOnce(async () => {
      frame = performance.now()
      return { message: 'Back' }
    })
    inputs.mockResolvedValueOnce({ nodes: [{ ...node, label: 'Loading' }] })
    inputs.mockResolvedValue({ nodes: [node] })
    await actions.run('one', DEVICE_A, { type: 'button', button: 'back' }, controller.signal, {
      gate,
      frame: () => frame,
      next: { type: 'tap', label: 'Apps' },
    })
    expect(commands).toMatchObject([
      { command: 'back' },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    await actions.dispose()
  })

  it('requires independent accessibility evidence when a stream disappears after dispatch', async () => {
    const { actions, run, inputs, commands, gate, controller } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    let frame: number | null = 1
    inputs.mockImplementationOnce(async () => {
      frame = null
      return { message: 'Back' }
    })
    inputs.mockResolvedValue({ nodes: [{ index: 0, label: 'Apps' }] })
    await actions.run('one', DEVICE_A, { type: 'button', button: 'back' }, controller.signal, {
      gate,
      frame: () => frame,
      expect: { label: 'Apps' },
    })
    expect(commands).toMatchObject([
      { command: 'back' },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    await actions.dispose()
  })

  it('rechecks a failed Android read without repeating the tap or trusting an older sample', async () => {
    const { actions, inputs, commands, gate, controller } = await setup()
    const screen = { nodes: [{ index: 0, label: 'Search' }] }
    inputs.mockResolvedValueOnce({ settle: { settled: true } })
    inputs.mockResolvedValueOnce(screen)
    inputs.mockRejectedValueOnce(new Error('Snapshot timed out'))
    inputs.mockResolvedValue(screen)
    const dispatched = vi.fn()
    await actions.run('one', DEVICE_A, { type: 'tap', label: 'Settings' }, controller.signal, {
      gate,
      expect: { label: 'Search' },
      dispatched,
    })
    expect(dispatched).toHaveBeenCalledOnce()
    expect(commands).toMatchObject([
      { command: 'press' },
      { command: 'snapshot' },
      { command: 'snapshot' },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    await actions.dispose()
  })

  it('waits for the intended state and ignores a changing counter away from the target', async () => {
    const { actions, inputs, commands, gate, controller } = await setup()
    vi.useFakeTimers()
    let reads = 0
    inputs.mockResolvedValueOnce({ settle: { settled: true } })
    inputs.mockImplementation(async () => {
      vi.advanceTimersByTime(500)
      reads++
      const label = reads <= 3 ? 'Connecting' : 'Ready'
      return {
        nodes: [
          { identifier: 'switch', checked: reads <= 2 },
          { contentDescription: label },
          { label: 'Seconds ' + reads },
        ],
      }
    })
    await actions.run('one', DEVICE_A, { type: 'tap', id: 'switch' }, controller.signal, {
      gate,
      expect: { id: 'switch', checked: false, goneLabel: 'Connecting' },
    })
    expect(reads).toBe(5)
    expect(commands).toHaveLength(6)
    expect(commands[0]).toMatchObject({ command: 'press' })
    await actions.dispose()
  })

  it.each(['moving', 'obscured', 'ambiguous', 'unchecked', 'unchanged', 'incomplete'])(
    'does not advance or repeat a dispatched input on a %s screen',
    async (state) => {
      const { actions, inputs, commands, gate, controller } = await setup()
      vi.useFakeTimers()
      const dispatched = vi.fn()
      inputs.mockResolvedValueOnce({ settle: { settled: true } })
      inputs.mockImplementation(async () => {
        vi.advanceTimersByTime(2_000)
        const target = {
          identifier: 'next',
          rect: { x: 0, y: state === 'moving' ? performance.now() : 0, width: 80, height: 40 },
          interactionBlocked: state === 'obscured',
        }
        return {
          truncated: state === 'incomplete',
          nodes: [
            { identifier: 'switch', checked: state === 'unchecked' ? undefined : false },
            { label: state === 'unchanged' ? 'Pending' : 'Ready' },
            target,
            ...(state === 'ambiguous' ? [target] : []),
          ],
        }
      })
      await expect(
        actions.run('one', DEVICE_A, { type: 'tap', id: 'switch' }, controller.signal, {
          gate,
          dispatched,
          expect: { id: 'switch', checked: false, goneLabel: 'Pending' },
          next: { type: 'tap', id: 'next' },
        }),
      ).rejects.toThrow()
      expect(dispatched).toHaveBeenCalledOnce()
      expect(
        commands.filter((cmd) => (cmd as { command: string }).command === 'press'),
      ).toHaveLength(1)
      await actions.dispose()
    },
  )

  it('rechecks the Android session before retrying a failed screen read', async () => {
    const { actions, inputs, commands, gate, controller, move, list } = await setup()
    inputs.mockResolvedValueOnce({ settle: { settled: true } })
    inputs.mockImplementationOnce(async () => {
      move()
      throw new Error('Snapshot timed out')
    })
    await expect(
      actions.run('one', DEVICE_A, { type: 'tap', label: 'Settings' }, controller.signal, {
        gate,
        expect: { label: 'Search' },
      }),
    ).rejects.toThrow('Unable to verify the new screen.')
    expect(list).toHaveBeenCalledTimes(3)
    expect(commands).toMatchObject([{ command: 'press' }, { command: 'snapshot' }])
    await actions.dispose()
  })

  it.each([
    { stable: true, explicit: true },
    { stable: false, explicit: true },
    { stable: true, explicit: false },
    { stable: false, explicit: false },
  ])(
    'bounds background target checks without replaying input (stable: $stable, explicit expectation: $explicit)',
    async ({ stable, explicit }) => {
      const { actions, inputs, commands, gate, controller } = await setup()
      vi.useFakeTimers()
      let reads = 0
      inputs.mockResolvedValueOnce({ settle: { settled: true } })
      inputs.mockImplementation(async () => {
        vi.advanceTimersByTime(2_000)
        reads += 1
        const node = { index: 0, identifier: 'search', focused: reads === 2 || stable }
        return { nodes: reads === 1 ? [] : [node, { index: 1, label: 'Timer ' + reads }] }
      })
      const result = actions.run(
        'one',
        DEVICE_A,
        { type: 'tap', label: 'Settings' },
        controller.signal,
        {
          gate,
          expect: explicit ? { id: 'search' } : undefined,
          next: { type: 'fill', id: 'search', text: 'Battery' },
        },
      )
      if (stable) await expect(result).resolves.toMatchObject({ text: 'Done.' })
      else await expect(result).rejects.toThrow('The screen kept changing.')
      expect(commands).toMatchObject([
        { command: 'press' },
        { command: 'snapshot' },
        { command: 'snapshot' },
        { command: 'snapshot' },
      ])
      await actions.dispose()
    },
  )

  it('checks editable focus before typing on a background phone without a video stream', async () => {
    const { actions, inputs, commands, gate, controller } = await setup()
    const field = { index: 0, focused: true, editable: true, enabled: true }
    inputs.mockResolvedValueOnce({ settle: { settled: true } })
    inputs.mockResolvedValueOnce({ nodes: [{ ...field, focused: false }] })
    inputs.mockResolvedValue({ nodes: [field] })
    await actions.run('one', DEVICE_A, { type: 'tap', id: 'search' }, controller.signal, {
      gate,
      next: { type: 'type', text: 'Battery' },
    })
    expect(commands).toMatchObject([
      { command: 'press' },
      { command: 'snapshot' },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    await actions.dispose()
  })

  it('waits for a focused field when a saved sequence starts with type', async () => {
    const { actions, inputs, commands, cli, gate, controller } = await setup()
    const field = { index: 0, focused: true, editable: true }
    inputs.mockResolvedValueOnce({ nodes: [{ ...field, focused: false }] })
    inputs.mockResolvedValue({ nodes: [field] })
    const start = { first: true, gate }
    await actions.run('one', DEVICE_A, { type: 'type', text: 'Battery' }, controller.signal, start)
    expect(commands).toMatchObject([
      { command: 'snapshot' },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    expect(cli.map(([command]) => command)).toEqual(['open', 'type'])
    await actions.dispose()
  })

  it('does not send text when the first focus check loses the Android session', async () => {
    const { actions, inputs, cli, gate, controller, move } = await setup()
    const start = { first: true, gate, dispatched: vi.fn() }
    inputs.mockImplementationOnce(async () => {
      move()
      return { nodes: [{ index: 0, focused: false, editable: true }] }
    })
    inputs.mockRejectedValueOnce(new Error('Connection lost'))
    await expect(
      actions.run('one', DEVICE_A, { type: 'type', text: 'Battery' }, controller.signal, start),
    ).rejects.toMatchObject({ code: 'session_mismatch' })
    expect(cli.map(([command]) => command)).toEqual(['open'])
    expect(start.dispatched).not.toHaveBeenCalled()
    await actions.dispose()
  })

  it('treats a lost transport reply during input as an unknown dispatch', async () => {
    const { actions, inputs, gate, controller } = await setup()
    const dispatched = vi.fn()
    inputs.mockRejectedValueOnce(new Error('Connection lost'))
    await expect(
      actions.run('one', DEVICE_A, { type: 'tap', id: 'search' }, controller.signal, {
        gate,
        dispatched,
      }),
    ).rejects.toMatchObject({ code: 'UNKNOWN' })
    expect(dispatched).toHaveBeenCalledExactlyOnceWith('unknown')
    await actions.dispose()
  })

  it('preserves an unknown dispatch when a tap is cancelled in flight', async () => {
    const { actions, inputs, commands, gate, controller } = await setup()
    const dispatched = vi.fn()
    inputs.mockImplementationOnce(async () => {
      controller.abort()
      return { settle: { settled: true } }
    })
    await expect(
      actions.run('one', DEVICE_A, { type: 'tap', id: 'search' }, controller.signal, {
        gate,
        dispatched,
      }),
    ).rejects.toMatchObject({ code: 'stopped' })
    expect(dispatched).toHaveBeenCalledExactlyOnceWith('unknown')
    expect(commands).toMatchObject([{ command: 'press' }])
    await actions.dispose()
  })

  it('requires a stable Android screen before the first target after launch', async () => {
    const { actions, run, commands, inputs } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    inputs.mockRejectedValueOnce(new Error('The screen kept moving'))
    await expect(run({ type: 'tap', label: 'Search' }, true)).rejects.toBeInstanceOf(ActionError)
    expect(commands).toMatchObject([{ command: 'wait', positionals: ['stable', '25', '3500'] }])
    await actions.dispose()
  })

  it('reuses only the bound Android session for a relaunch before a guarded input', async () => {
    const { actions, gate, cli, commands, controller, move, inputs } = await setup()
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    const next = { type: 'tap', label: 'Search' } as const
    inputs.mockResolvedValue({ nodes: [{ index: 0, label: next.label }] })
    const { signal } = controller
    const open = () => actions.run('one', DEVICE_A, launch, signal, { gate, next })
    await open()
    await open()
    await actions.run('one', DEVICE_A, launch, signal, {
      gate,
      next: { type: 'button', button: 'home' },
    })
    expect(cli.map(([name]) => name)).toEqual(['open', 'open'])
    expect(commands).toMatchObject([
      { command: 'snapshot' },
      { command: 'snapshot' },
      {
        command: 'open',
        positionals: [launch.app],
        flags: { platform: 'android', serial: DEVICE_A.target, relaunch: true, snapshot: false },
        session: cli[0][cli[0].indexOf('--session') + 1],
        signal,
      },
      { command: 'snapshot' },
      { command: 'snapshot' },
    ])
    move()
    await expect(open()).rejects.toMatchObject({ code: 'session_mismatch' })
    expect(commands).toHaveLength(5)
    expect(cli).toHaveLength(2)
    await actions.dispose()
  })

  it('checks control again after session lookup and just before a CLI input', async () => {
    const { actions, run, commands, cli, list, gate } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    const held = new ControlWait('held')
    list.mockImplementationOnce(() => {
      gate.mockRejectedValueOnce(held)
      return undefined
    })
    await expect(run({ type: 'tap', label: 'Search' })).rejects.toBe(held)
    gate.mockRejectedValueOnce(held)
    await expect(run({ type: 'type', text: 'value' })).rejects.toBe(held)
    expect(commands).toEqual([])
    expect(cli.map(([name]) => name)).toEqual(['open'])
    await actions.dispose()
  })

  it('forgets a missing daemon so the next call reopens the session without replaying this input', async () => {
    const { actions, run, list, commands, cli } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    list.mockReturnValueOnce('daemon-not-running')
    await expect(run({ type: 'tap', id: 'search' })).rejects.toBeInstanceOf(ActionError)
    expect(commands).toEqual([])
    expect(cli).toHaveLength(1)
    await run({ type: 'scroll', direction: 'down' })
    expect(cli.map(([name]) => name)).toEqual(['open', 'open'])
    expect(commands).toMatchObject([{ command: 'scroll' }])
    await actions.dispose()
  })

  it('ignores diagnostic phrases in a successful tap label and screen diff', async () => {
    const { actions, run, inputs } = await setup()
    const label = 'Unable to inject input'
    const selector = 'label=' + JSON.stringify(label)
    inputs.mockResolvedValueOnce({
      selector,
      message: 'Tapped ' + selector + ' (41, 83)',
      settle: { settled: true, diff: { lines: [label] } },
    })
    await expect(run({ type: 'tap', label })).resolves.toMatchObject({ text: 'Done.' })
    await actions.dispose()
  })

  it('reports missing and ambiguous targets without echoing private selectors', async () => {
    const { actions, run, inputs, log } = await setup()
    const tap = { type: 'tap', label: 'private label' } as const
    inputs.mockRejectedValueOnce(new Error('Selector did not match: label="private label"'))
    await expect(run(tap)).rejects.toMatchObject({
      code: 'TARGET_NOT_FOUND',
      message: expect.not.stringContaining(tap.label),
    })
    inputs.mockRejectedValueOnce(
      new Error('Selector did not resolve uniquely (label="private label" -> 2)'),
    )
    await expect(run(tap)).rejects.toMatchObject({ code: 'AMBIGUOUS_MATCH' })
    expect(log.mock.calls.flat().join(' ')).not.toContain(tap.label)
    await actions.dispose()
  })

  it('uses the open session and its exact serial for each input and never replays a dispatch', async () => {
    const { actions, run, cli, commands, inputs, log, controller, dataDir, move } = await setup()
    await run({ type: 'launch', app: 'com.android.settings' })
    const session = cli[0][cli[0].indexOf('--session') + 1]
    const signal = controller.signal
    const flags = {
      stateDir: agentDeviceStateDir(dataDir, 'darwin'),
      platform: 'android',
      serial: DEVICE_A.target,
      settle: true,
      settleQuietMs: 120,
    }
    const label = 'Search "A" || id="other"'
    const tap = await run({ type: 'tap', label })
    expect(tap.point).toEqual({ x: 41, y: 83 })
    await run({ type: 'fill', id: 'search', text: '--session=other' })
    await run({ type: 'tap', ref: '@e3-s42', long: true })
    expect(commands).toMatchObject([
      { command: 'press', positionals: ['label=' + JSON.stringify(label)], flags, session, signal },
      { command: 'fill', positionals: ['id="search"', '--session=other'], flags, session, signal },
      { command: 'longpress', positionals: ['@e3-s42'], flags, session, signal },
    ])
    inputs.mockRejectedValueOnce(new Error('private input'))
    await expect(run({ type: 'tap', id: 'search' })).rejects.toBeInstanceOf(ActionError)
    move()
    await expect(run({ type: 'tap', id: 'search' })).rejects.toMatchObject({
      code: 'session_mismatch',
    })
    expect(commands).toHaveLength(4)
    expect(cli.map(([name]) => name)).toEqual(['open'])
    expect(log.mock.calls.flat().join(' ')).not.toContain('private input')
    await actions.dispose()
  })

  it.each([
    [{ verification: 'unconfirmed' }, 'unconfirmed_fill'],
    [{ targetIdentity: 'unverified' }, 'unconfirmed_fill'],
    [{ settle: { settled: false } }, 'unsettled'],
    [{ warning: 'Unable to inject input' }, 'input_injection_failed'],
  ] as const)(
    'stops on an uncertain input result without disclosing field contents (%s)',
    async (evidence, code) => {
      const { actions, run, inputs, log } = await setup()
      inputs.mockResolvedValueOnce({ text: 'private', settle: { settled: true }, ...evidence })
      await expect(run({ type: 'fill', id: 'field', text: 'private' })).rejects.toMatchObject({
        code,
        message: expect.not.stringContaining('private'),
      })
      expect(log.mock.calls.flat().join(' ')).not.toContain('private')
      await actions.dispose()
    },
  )
})

describe('AgentActions daemon lifecycle', () => {
  it.each([
    ['unknown', '', 1],
    ['no', '', 0],
    [null, 'Error (COMMAND_FAILED): Timeout. May have reached the device.', 1],
    [null, 'Error (COMMAND_FAILED): Missing session. Not dispatched.', 0],
  ] as const)('honors CLI dispatch evidence (%s, %s)', async (status, stderr, count) => {
    const dispatched = vi.fn()
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async ([command]) => {
          if (command !== 'open') return { code: 0, stdout: '', stderr: '' }
          const error = { code: 'COMMAND_FAILED', details: { dispatched: status } }
          return { code: 1, stdout: status ? JSON.stringify({ error }) : '', stderr }
        },
      },
    )
    const start = { gate: async () => {}, dispatched }
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    await expect(
      actions.run('one', DEVICE_A, launch, new AbortController().signal, start),
    ).rejects.toBeInstanceOf(ActionError)
    expect(dispatched).toHaveBeenCalledTimes(count)
    if (count) expect(dispatched).toHaveBeenCalledWith('unknown')
    await actions.dispose()
  })

  it.each(['open', 'type'])(
    'distinguishes an interrupted attachment from sent text at %s',
    async (stopAt) => {
      const controller = new AbortController()
      const dispatched = vi.fn()
      const actions = new AgentActions(
        await makeTempDir(),
        async () => ({}),
        async () => TOOLS,
        () => {},
        'darwin',
        {
          execCli: async ([command]) => {
            if (command === stopAt) controller.abort()
            return { code: 0, stdout: 'ok', stderr: '' }
          },
        },
      )
      await expect(
        actions.run('one', DEVICE_A, { type: 'type', text: 'Battery' }, controller.signal, {
          gate: async () => {},
          dispatched,
        }),
      ).rejects.toMatchObject({ code: 'stopped' })
      expect(dispatched).toHaveBeenCalledTimes(stopAt === 'type' ? 1 : 0)
      await actions.dispose()
    },
  )

  it('releases a confirmed open cancelled before the CLI reply reaches its caller', async () => {
    const controller = new AbortController()
    const calls: string[][] = []
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (calls.length === 1) controller.abort()
          return { code: 0, stdout: '', stderr: '' }
        },
      },
    )
    const read = { type: 'snapshot' } as const
    await expect(actions.run('bot', DEVICE_A, read, controller.signal)).rejects.toMatchObject({
      code: 'stopped',
    })
    await actions.run('routine', DEVICE_A, read, new AbortController().signal)
    expect(calls.map(([verb]) => verb)).toEqual(['open', 'close', 'open', 'snapshot'])
    expect(calls[1]).toContain(calls[0].at(-1))
    await actions.dispose()
  })

  it('preserves an unconfirmed claim when both close and daemon stop fail', async () => {
    const calls: string[][] = []
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          const code = calls.length === 2 || args[0] === 'daemon' ? 1 : 0
          return { code, stdout: '', stderr: '' }
        },
        readDaemonPid: async () => 42424,
        reapDaemon: async () => false,
      },
    )
    const signal = new AbortController().signal
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    await actions.run('bot', DEVICE_A, launch, signal)
    await actions.endSession('bot')
    await actions.stopDaemon()
    await actions.run('routine', DEVICE_A, launch, signal)
    expect(calls.map(([verb]) => verb)).toEqual(['open', 'close', 'daemon', 'close', 'open'])
    expect(calls[3]).toEqual(calls[1])
    await actions.dispose()
  })

  it('aborts a pending handoff within the shutdown budget before stopping the daemon', async () => {
    vi.useFakeTimers()
    const closing = Promise.withResolvers<AbortSignal>()
    const calls: string[] = []
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async ([verb], signal) => {
          calls.push(verb)
          if (verb === 'close') {
            closing.resolve(signal)
            await new Promise((resolve) =>
              signal.addEventListener('abort', resolve, { once: true }),
            )
          }
          return { code: 0, stdout: '', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    await actions.run('bot', DEVICE_A, launch, new AbortController().signal)
    const ending = actions.endSession('bot')
    const signal = await closing.promise
    const shutdown = actions.dispose()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(signal.aborted).toBe(true)
    await Promise.all([ending, shutdown])
    expect(calls).toEqual(['open', 'close', 'daemon'])
  })

  it('does not hand a phone to another chat until its old daemon session is closed', async () => {
    const calls: string[][] = []
    const close = Promise.withResolvers<number | null>()
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          const code = args[0] === 'close' && calls.length === 2 ? await close.promise : 0
          return { code, stdout: '', stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    const launch = { type: 'launch', app: 'com.android.settings' } as const
    await actions.run('bot', DEVICE_A, launch, signal)
    const ending = actions.endSessions(['bot'])
    const run = actions.run('routine', DEVICE_A, launch, signal)
    await new Promise((resolve) => setImmediate(resolve))
    expect(calls.map(([name]) => name)).toEqual(['open', 'close'])
    close.resolve(null)
    await ending
    await expect(run).rejects.toMatchObject({ code: 'DEVICE_IN_USE' })
    await actions.run('routine', DEVICE_A, launch, signal)
    expect(calls.map(([name]) => name)).toEqual(['open', 'close', 'close', 'open'])
    const sessionOf = (args: string[]) => args[args.indexOf('--session') + 1]
    const [bot, release, retry, routine] = calls.map(sessionOf)
    expect(release).toBe(bot)
    expect(retry).toBe(bot)
    expect(routine).not.toBe(bot)
    await actions.dispose()
  })

  it('does not use the session of another device owner after a rejected open', async () => {
    const calls: string[][] = []
    const actions = new AgentActions(
      await makeTempDir(),
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (calls.length === 1) {
            return {
              code: 1,
              stdout: '',
              stderr: 'Error (DEVICE_IN_USE): Already in use by session X',
            }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
      },
    )
    const signal = new AbortController().signal
    const read = () => actions.run('bot', DEVICE_A, { type: 'snapshot' }, signal)
    await expect(read()).rejects.toMatchObject({ code: 'DEVICE_IN_USE' })
    expect(calls).toHaveLength(1)
    await read()
    expect(calls.map(([name]) => name)).toEqual(['open', 'open', 'snapshot'])
    await actions.dispose()
  })

  it('closes remaining open sessions and stops the daemon on dispose()', async () => {
    const dataDir = await makeTempDir()
    const calls: string[][] = []
    const reaped: string[] = []
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async (stateDir) => {
          reaped.push(stateDir)
          return false
        },
      },
    )

    await actions.run(
      's1',
      DEVICE_A,
      { type: 'launch', app: 'com.example.a' },
      new AbortController().signal,
    )
    await actions.run(
      's2',
      DEVICE_B,
      { type: 'launch', app: 'com.example.b' },
      new AbortController().signal,
    )
    calls.length = 0

    await actions.dispose()

    const closeCalls = calls.filter((args) => args[0] === 'close')
    expect(closeCalls).toHaveLength(2)
    expect(calls.at(-1)).toEqual([
      'daemon',
      'stop',
      '--clean',
      '--state-dir',
      agentDeviceStateDir(dataDir, 'darwin'),
      '--json',
    ])
    expect(reaped).toEqual([agentDeviceStateDir(dataDir, 'darwin')])
  })

  it('skips spawning daemon stop on dispose() when never used and no daemon.json exists', async () => {
    const dataDir = await makeTempDir()
    const calls: string[][] = []
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          return { code: 0, stdout: '', stderr: '' }
        },
      },
    )

    await actions.dispose()
    expect(calls).toEqual([])
  })

  it('stops the daemon once idle after the last session closes and cancels when reused', async () => {
    vi.useFakeTimers()
    const dataDir = await makeTempDir()
    const calls: string[][] = []
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        idleDaemonMs: 5_000,
        execCli: async (args) => {
          calls.push(args)
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    await actions.run(
      's1',
      DEVICE_A,
      { type: 'launch', app: 'com.example.a' },
      new AbortController().signal,
    )
    await actions.run(
      's2',
      DEVICE_B,
      { type: 'launch', app: 'com.example.b' },
      new AbortController().signal,
    )
    calls.length = 0

    // Ending only one of two sessions keeps the daemon alive.
    await actions.endSessions(['s1'])
    expect(calls.map((args) => args[0])).toEqual(['close'])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.some((args) => args[0] === 'daemon')).toBe(false)

    // Ending the last session arms the idle stop timer.
    await actions.closeDevice('s2', DEVICE_B.id)
    expect(calls.map((args) => args[0])).toEqual(['close', 'close'])

    // A new action before the idle deadline cancels the scheduled stop.
    await vi.advanceTimersByTimeAsync(3_000)
    await actions.run(
      's3',
      DEVICE_A,
      { type: 'launch', app: 'com.example.c' },
      new AbortController().signal,
    )
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.some((args) => args[0] === 'daemon')).toBe(false)

    // Closing the reopened session lets the idle stop fire cleanly.
    await actions.endSession('s3')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(calls.at(-1)).toEqual([
      'daemon',
      'stop',
      '--clean',
      '--state-dir',
      agentDeviceStateDir(dataDir, 'darwin'),
      '--json',
    ])
  })

  it('cleans up a stale orphaned daemon on startup before spawning new actions', async () => {
    const dataDir = await makeTempDir()
    const stateDir = agentDeviceStateDir(dataDir, 'darwin')
    await mkdir(stateDir, { recursive: true })
    await writeFile(path.join(stateDir, 'daemon.json'), JSON.stringify({ pid: 42424 }))

    const calls: string[][] = []
    let releaseStop!: () => void
    let markStopStarted!: () => void
    const stopStarted = new Promise<void>((resolve) => {
      markStopStarted = resolve
    })
    const stopGate = new Promise<void>((resolve) => {
      releaseStop = resolve
    })
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (args[0] === 'daemon') {
            markStopStarted()
            await stopGate
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        reapDaemon: async () => false,
      },
    )

    const cleanup = actions.cleanupStaleDaemon()
    const actionRun = actions.run(
      's1',
      DEVICE_A,
      { type: 'launch', app: 'com.example.a' },
      new AbortController().signal,
    )
    // Action waits until stale daemon cleanup settles so it cannot race with daemon stop.
    await stopStarted
    await Promise.resolve()
    expect(calls.map((args) => args[0])).toEqual(['daemon'])

    releaseStop()
    await Promise.all([cleanup, actionRun])
    expect(calls.map((args) => args[0])).toEqual(['daemon', 'open'])

    await actions.dispose()
  })
})

describe('reapAgentDeviceDaemonByStateFile', () => {
  it('keeps the daemon address while the verified process is still alive', async () => {
    const stateDir = await makeTempDir()
    await writeFile(path.join(stateDir, 'daemon.json'), JSON.stringify({ pid: 42424 }))
    const stopped = await reapAgentDeviceDaemonByStateFile(stateDir, () => {}, {
      readCommand: async () => 'node /app/node_modules/agent-device/dist/src/daemon.js',
      signal: () => true,
      sleep: async () => {},
    })
    expect(stopped).toBe(false)
    expect(await readAgentDeviceDaemonPid(stateDir)).toBe(42424)
  })

  it('verifies daemon command before terminating and removes daemon.json', async () => {
    const dataDir = await makeTempDir()
    const stateDir = agentDeviceStateDir(dataDir, 'darwin')
    const infoPath = path.join(stateDir, 'daemon.json')
    await mkdir(stateDir, { recursive: true })
    await writeFile(infoPath, JSON.stringify({ pid: 55555 }))

    expect(await readAgentDeviceDaemonPid(stateDir)).toBe(55555)
    expect(
      isAgentDeviceDaemonCommand(
        '/Applications/Kettu.app/.../agent-device/dist/src/internal/daemon.js',
      ),
    ).toBe(true)
    expect(isAgentDeviceDaemonCommand('/usr/bin/vim notes.txt')).toBe(false)

    // Refuses to kill a recycled PID whose command line is unrelated.
    const unrelatedSignals: Array<NodeJS.Signals | 0> = []
    const killedUnrelated = await reapAgentDeviceDaemonByStateFile(stateDir, () => {}, {
      platform: 'darwin',
      readCommand: async () => '/usr/bin/ssh example.com',
      signal: (_pid, sig) => {
        unrelatedSignals.push(sig)
        return true
      },
      sleep: async () => {},
    })
    expect(killedUnrelated).toBe(false)
    expect(unrelatedSignals).toEqual([0])

    // Terminates a verified agent-device daemon with SIGTERM -> SIGKILL fallback and removes daemon.json.
    const signals: Array<NodeJS.Signals | 0> = []
    let alive = true
    const killed = await reapAgentDeviceDaemonByStateFile(stateDir, () => {}, {
      platform: 'darwin',
      readCommand: async () => 'Kettu Helper /app/node_modules/agent-device/dist/src/daemon.js',
      signal: (_pid, sig) => {
        signals.push(sig)
        if (sig === 'SIGKILL') alive = false
        return alive || sig === 'SIGKILL'
      },
      sleep: async () => {},
      termWaitMs: 50,
      killWaitMs: 50,
    })
    expect(killed).toBe(true)
    expect(signals).toContain('SIGTERM')
    expect(signals).toContain('SIGKILL')
    await expect(stat(infoPath)).rejects.toThrow()
  })
})

describe('AgentActions screenshot compression and temp cleanup', () => {
  it('returns compressed image with imageMimeType and removes the source PNG file', async () => {
    const dataDir = await makeTempDir()
    const shotPath = path.join(dataDir, 'shot.png')
    const rawPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    await writeFile(shotPath, rawPng)

    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          if (args[0] === 'screenshot') {
            return { code: 0, stdout: JSON.stringify({ data: { path: shotPath } }), stderr: '' }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        compressScreenshot: async (filePath, bytes) => {
          expect(filePath).toBe(shotPath)
          expect(bytes.equals(rawPng)).toBe(true)
          return { bytes: fakeJpeg, mimeType: 'image/jpeg' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    const result = await actions.run(
      's1',
      DEVICE_B,
      { type: 'screenshot' },
      new AbortController().signal,
    )

    expect(result).toEqual({
      text: 'Screenshot of the device.',
      image: fakeJpeg.toString('base64'),
      imageMimeType: 'image/jpeg',
    })
    await expect(stat(shotPath)).rejects.toThrow()
    await actions.dispose()
  })

  it('removes the source PNG file even if compression fails or the action is aborted', async () => {
    const dataDir = await makeTempDir()
    const shotPath = path.join(dataDir, 'shot-fail.png')
    await writeFile(shotPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))

    const controller = new AbortController()
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          if (args[0] === 'screenshot') {
            return { code: 0, stdout: JSON.stringify({ data: { path: shotPath } }), stderr: '' }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        compressScreenshot: async () => {
          controller.abort()
          throw new Error('unexpected compressor error')
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    await expect(
      actions.run('s1', DEVICE_B, { type: 'screenshot' }, controller.signal),
    ).rejects.toThrow('unexpected compressor error')
    await expect(stat(shotPath)).rejects.toThrow()
    await actions.dispose()
  })
})

describe('AgentActions device_logs path parsing, error handling, and privacy (#11131)', () => {
  it('reads logs from paths containing spaces (macOS Application Support) in JSON and plain text', async () => {
    const root = await makeTempDir()
    const dataDir = path.join(root, 'Library', 'Application Support', 'Kettu')
    const logDir = path.join(dataDir, 'agent-device', 'sessions', 's1')
    const logPath = path.join(logDir, 'app.log')
    await mkdir(logDir, { recursive: true })
    await writeFile(logPath, 'line 1\nline 2\nline 3\nline 4')

    const calls: string[][] = []
    let mode: 'json' | 'text' = 'json'
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (args[0] === 'logs' && args[1] === 'path') {
            return {
              code: 0,
              stdout:
                mode === 'json'
                  ? JSON.stringify({ ok: true, data: { path: logPath, active: true } })
                  : `Log file: ${logPath}\n`,
              stderr: '',
            }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    const jsonRes = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 2 },
      new AbortController().signal,
    )
    expect(jsonRes).toEqual({ text: 'line 3\nline 4' })
    expect(calls.some((args) => args[0] === 'logs' && args[1] === 'start')).toBe(false)

    mode = 'text'
    const textRes = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 3 },
      new AbortController().signal,
    )
    expect(textRes).toEqual({ text: 'line 2\nline 3\nline 4' })
    expect(calls.some((args) => args[0] === 'logs' && args[1] === 'start')).toBe(false)
    await actions.dispose()
  })

  it('supports Windows drive and UNC log paths with spaces without leaking paths on read failure', async () => {
    const winPath =
      'C:\\Users\\Jane Doe\\AppData\\Roaming\\Kettu\\agent-device\\sessions\\s1\\app.log'
    const uncPath = '\\\\fileserver\\team logs\\Kettu\\app.log'
    const logged: string[] = []
    const readPaths: string[] = []
    let stdout = `Path: ${winPath}`

    const actions = new AgentActions(
      'C:\\Users\\Jane Doe\\AppData\\Roaming\\Kettu',
      async () => ({}),
      async () => TOOLS,
      (msg) => logged.push(msg),
      'win32',
      {
        execCli: async (args) => {
          if (args[0] === 'logs' && args[1] === 'path') {
            return { code: 0, stdout, stderr: '' }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readLogFile: async (filePath) => {
          readPaths.push(filePath)
          return 'win-line-1\nwin-line-2'
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    const winRes = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 10 },
      new AbortController().signal,
    )
    expect(readPaths).toEqual([winPath])
    expect(winRes).toEqual({ text: 'win-line-1\nwin-line-2' })

    stdout = `Log file: ${uncPath} (active)`
    const uncRes = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 1 },
      new AbortController().signal,
    )
    expect(readPaths).toEqual([winPath, uncPath])
    expect(uncRes).toEqual({ text: 'win-line-2' })
    expect(logged.join('\n')).not.toContain('Jane Doe')
    await actions.dispose()
  })

  it('reports non-ENOENT read errors without looping into logs start or leaking full user paths', async () => {
    const root = await makeTempDir()
    const dataDir = path.join(root, 'Private User Folder', 'Application Support', 'Kettu')
    // A directory at the .log path deterministically triggers EISDIR across all platforms.
    const dirAsLog = path.join(dataDir, 'agent-device', 'sessions', 's1', 'app.log')
    await mkdir(dirAsLog, { recursive: true })

    const calls: string[][] = []
    const logged: string[] = []
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      (msg) => logged.push(msg),
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (args[0] === 'logs' && args[1] === 'path') {
            return {
              code: 0,
              stdout: JSON.stringify({ ok: true, data: { path: dirAsLog, active: true } }),
              stderr: '',
            }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    let caught: unknown = null
    try {
      await actions.run('s1', DEVICE_A, { type: 'logs', lines: 50 }, new AbortController().signal)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ActionError)
    const message = (caught as ActionError).message
    expect(message).toMatch(/could not read device logs/i)
    expect(message).not.toContain(dataDir)
    expect(message).not.toContain('Private User Folder')
    expect(logged.join('\n')).not.toContain(dataDir)
    expect(logged.join('\n')).not.toContain('Private User Folder')
    expect(calls.some((args) => args[0] === 'logs' && args[1] === 'start')).toBe(false)
    await actions.dispose()
  })

  it('starts log capture at most once on missing file and fails clearly instead of looping forever', async () => {
    const root = await makeTempDir()
    const dataDir = path.join(root, 'User Space', 'Kettu')
    const missingLog = path.join(dataDir, 'agent-device', 'sessions', 's1', 'app.log')

    const calls: string[][] = []
    const logged: string[] = []
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      (msg) => logged.push(msg),
      'darwin',
      {
        execCli: async (args) => {
          calls.push(args)
          if (args[0] === 'logs' && args[1] === 'path') {
            return {
              code: 0,
              stdout: JSON.stringify({ ok: true, data: { path: missingLog, active: false } }),
              stderr: '',
            }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    // First call starts capture once.
    const first = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 50 },
      new AbortController().signal,
    )
    expect(first.text).toMatch(/Log capture started/i)
    expect(calls.filter((args) => args[0] === 'logs' && args[1] === 'start')).toHaveLength(1)

    // Second call while the file is still missing must NOT loop back into `logs start`.
    let secondError: unknown = null
    try {
      await actions.run('s1', DEVICE_A, { type: 'logs', lines: 50 }, new AbortController().signal)
    } catch (error) {
      secondError = error
    }
    expect(secondError).toBeInstanceOf(ActionError)
    expect((secondError as ActionError).message).not.toContain('User Space')
    expect(logged.join('\n')).not.toContain('User Space')
    expect(calls.filter((args) => args[0] === 'logs' && args[1] === 'start')).toHaveLength(1)
    await actions.dispose()
  })

  it('reports logs start failure without claiming capture started or leaking paths', async () => {
    const root = await makeTempDir()
    const dataDir = path.join(root, 'Secret User', 'Kettu')
    const missingLog = path.join(dataDir, 'agent-device', 'sessions', 's1', 'app.log')
    const logged: string[] = []

    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      (msg) => logged.push(msg),
      'darwin',
      {
        execCli: async (args) => {
          if (args[0] === 'logs' && args[1] === 'path') {
            return {
              code: 0,
              stdout: JSON.stringify({ ok: true, data: { path: missingLog, active: false } }),
              stderr: '',
            }
          }
          if (args[0] === 'logs' && args[1] === 'start') {
            return {
              code: 1,
              stdout: '',
              stderr: `Failed to open ${missingLog}: permission denied`,
            }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    let caught: unknown = null
    try {
      await actions.run('s1', DEVICE_A, { type: 'logs', lines: 50 }, new AbortController().signal)
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ActionError)
    expect((caught as ActionError).message).toMatch(/could not start device log capture/i)
    expect((caught as ActionError).message).not.toContain('Secret User')
    expect(logged.join('\n')).not.toContain('Secret User')
    await actions.dispose()
  })
})

describe('AgentActions CLI abort termination (#11619)', () => {
  type FakeCliProcess = ChildProcess & {
    stdout: EventEmitter
    stderr: EventEmitter
    kill: ReturnType<typeof vi.fn>
  }

  function createFakeCliProcess(): FakeCliProcess {
    const proc = new EventEmitter() as FakeCliProcess
    proc.stdout = new EventEmitter() as FakeCliProcess['stdout']
    proc.stderr = new EventEmitter() as FakeCliProcess['stderr']
    proc.kill = vi.fn(() => true)
    return proc
  }

  it('escalates SIGTERM to SIGKILL on only the spawned child and waits for exit before settling', async () => {
    vi.useFakeTimers()
    const dataDir = await makeTempDir()
    const child = createFakeCliProcess()
    const spawnCli = vi.fn(() => child)
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        spawnCli,
        abortKillGraceMs: 50,
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    const controller = new AbortController()
    const running = actions.run(
      's1',
      DEVICE_A,
      { type: 'launch', app: 'com.example.a' },
      controller.signal,
    )
    let settled = false
    void running.then(
      () => {
        settled = true
      },
      () => {
        settled = true
      },
    )

    await vi.waitFor(() => expect(spawnCli).toHaveBeenCalledTimes(1))
    controller.abort()
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(settled).toBe(false)

    // Still alive while ignoring SIGTERM; SIGKILL fires after grace and settles only on exit.
    await vi.advanceTimersByTimeAsync(60)
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
    expect(settled).toBe(false)

    child.emit('exit', null, 'SIGKILL')
    await expect(running).rejects.toMatchObject({ code: 'stopped' })
  })

  it('does not spawn a CLI child when the AbortSignal is already aborted', async () => {
    const dataDir = await makeTempDir()
    const spawnCli = vi.fn(() => createFakeCliProcess())
    const actions = new AgentActions(
      dataDir,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        spawnCli,
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )

    const controller = new AbortController()
    controller.abort()

    await expect(
      actions.run('s1', DEVICE_A, { type: 'launch', app: 'com.example.a' }, controller.signal),
    ).rejects.toMatchObject({ code: 'stopped' })
    expect(spawnCli).not.toHaveBeenCalled()
  })

  it('reads only a bounded tail window for large device log files without OOM or broken UTF-8 (#12074)', async () => {
    const root = await makeTempDir()
    const logPath = path.join(root, 'huge.log')
    // Build a >1 MiB log file containing multi-byte UTF-8 lines.
    const fillerLine = `${'日志条目-'.repeat(20)}payload\n`
    const fillerCount = Math.ceil((LOG_TAIL_MAX_BYTES * 2) / Buffer.byteLength(fillerLine, 'utf8'))
    const trailing = ['tail-line-1-中文', 'tail-line-2-🚀', 'tail-line-3-end']
    await writeFile(logPath, fillerLine.repeat(fillerCount) + trailing.join('\n'), 'utf8')

    // Requesting a few trailing lines returns them cleanly without truncation notice.
    const exactTail = await readBoundedLogTail(logPath, 3)
    expect(exactTail.truncated).toBe(false)
    expect(exactTail.text).toBe(trailing.join('\n'))

    // Requesting more lines than fit inside the byte cap truncates cleanly with notice and valid UTF-8.
    const capped = await readBoundedLogTail(logPath, 50_000, 16 * 1024)
    expect(capped.truncated).toBe(true)
    expect(capped.text.startsWith('[truncated: showing tail (')).toBe(true)
    expect(capped.text).toContain('tail-line-3-end')
    expect(capped.text).not.toContain('\uFFFD')
    expect(Buffer.byteLength(capped.text, 'utf8')).toBeLessThanOrEqual(16 * 1024 + 128)

    // End-to-end through AgentActions `logs` action on the real file.
    const actions = new AgentActions(
      root,
      async () => ({}),
      async () => TOOLS,
      () => {},
      'darwin',
      {
        execCli: async (args) => {
          if (args[0] === 'logs' && args[1] === 'path') {
            return { code: 0, stdout: JSON.stringify({ path: logPath, active: true }), stderr: '' }
          }
          return { code: 0, stdout: 'ok', stderr: '' }
        },
        readDaemonPid: async () => null,
        reapDaemon: async () => false,
      },
    )
    const res = await actions.run(
      's1',
      DEVICE_A,
      { type: 'logs', lines: 2 },
      new AbortController().signal,
    )
    expect(res).toEqual({ text: 'tail-line-2-🚀\ntail-line-3-end' })
    await actions.dispose()
  })
})
