// The device host's process, whatever runs it: main's messages in over the control channel, the
// host's out, and each client's port as it connects. index.ts runs it in Electron's utility
// process, node-main.ts under Node.js.

import path from 'node:path'
import { CONTROL_WAIT_MS, ControlWait } from '@shared/control'
import {
  DEVICE_SEQUENCE_TIMEOUT_MS,
  type DeviceAction,
  type DeviceCall,
  type DeviceCallAnswer,
  type DeviceCallErrorCode,
  type DeviceSequence,
  type DeviceSequenceProgress,
} from '@shared/device-agent'
import { DESKTOP_DEVICES, type DeviceEvent } from '@shared/device-host'
import type { AndroidSdkChoice, DeviceHostToMain, MainToDeviceHost } from '@shared/host-control'
import { setLocale, t } from '@shared/hosts-text'
import { isLocale } from '@shared/locale'
import { writeLog } from '@shared/log/process-log'
import type { ControlChannel, PortChannel } from '@shared/port-channel'
import type { FromPort } from '@shared/port-rpc'
import type { PortDevice } from '@shared/remote/device'
import type { Env } from '../agent-host/find-command'
import { resolveShellEnvironment } from '../agent-host/shell-env'
import { ActionError, AgentActions, type ActionResult } from './agent'
import { ReadbackError } from './android-readback'
import { DeviceError, DeviceManager } from './devices'
import { androidSdkEnvironment } from './discovery'
import { PortServer } from './server'

/** The point agent-device reports a tap by reference at, in the device's points. */
const TAPPED_AT = /^Tapped @\S+ \((-?[\d.]+), (-?[\d.]+)\)/m
const RECONCILE_WAIT_MS = 1_500

/** Actions that require the XCTest runner on a physical iOS device and thus verify it on success. */
const RUNNER_VERIFIED_ACTIONS = new Set<DeviceAction['type']>([
  'snapshot',
  'tap',
  'fill',
  'type',
  'scroll',
  'swipe',
  'button',
  'rotate',
])

export interface StartedDeviceHost {
  connect(
    port: PortChannel<FromPort<DeviceEvent>>,
    windowId: number,
    device?: PortDevice | null,
    devicePortId?: number,
  ): void
}

function warn(message: string): void {
  writeLog('warn', 'host', message)
}

interface RunningAction {
  sessionId: string
  sequenceId?: string
  controller: AbortController
  done: Promise<void>
}

export function startDeviceHost(
  control: ControlChannel<MainToDeviceHost, DeviceHostToMain>,
): StartedDeviceHost {
  const send = (message: DeviceHostToMain): void => control.send(message)
  let server: PortServer | null = null
  let platform: NodeJS.Platform = process.platform
  let manager: DeviceManager | null = null
  let actions: AgentActions | null = null
  let androidSdk: AndroidSdkChoice | null = null
  const running = new Map<string, RunningAction>()
  const pendingReconciles = new Map<number, (endedSessionIds: string[]) => void>()
  let nextReconcileId = 1
  // Local and remote ports currently watching the device list; local watchers pause when hidden.
  const localListWatchers = new Map<string, boolean>()
  const remoteListWatchers = new Set<string>()
  let windowsVisible = true
  let shuttingDown = false

  /**
   * Aborts matching in-flight agent-device commands and waits until their child processes exit
   * so the device slot is released only once no command is running.
   */
  async function abortRunning(filter: {
    deviceId?: string
    sessionIds?: readonly string[]
  }): Promise<void> {
    const sessions = filter.sessionIds ? new Set(filter.sessionIds) : null
    const pending: Promise<void>[] = []
    for (const [deviceId, entry] of running) {
      if (filter.deviceId !== undefined && deviceId !== filter.deviceId) continue
      if (sessions && !sessions.has(entry.sessionId)) continue
      entry.controller.abort()
      pending.push(entry.done)
    }
    if (pending.length > 0) await Promise.allSettled(pending)
  }

  function syncPolling(): void {
    const local = !!server && windowsVisible && localListWatchers.size > 0
    const remote = !!server && (remoteListWatchers.size > 0 || server.servesLegacyDevices)
    // Visibility pauses the timer. A pane's explicit list can arrive before the window shows.
    const desktop = [...localListWatchers.values()].includes(true)
    manager?.setPolling(local || remote, desktop)
  }

  function init(message: Extract<MainToDeviceHost, { type: 'device-host:init' }>): void {
    if (isLocale(message.locale)) setLocale(message.locale)
    platform = message.platform
    windowsVisible = message.windowsVisible !== false
    androidSdk = message.androidSdk ?? null
    let env: Promise<Env> | null = null
    const loadEnv = async (): Promise<Env> => {
      env ??= resolveShellEnvironment({
        platform: message.platform,
        nodeRuntime: message.nodeRuntime,
        baseEnv: process.env,
      }).then((resolved) => resolved.env)
      const base = await env
      return androidSdk ? androidSdkEnvironment(base, androidSdk, message.platform) : base
    }
    manager = new DeviceManager({
      platform: message.platform,
      desktop: message.desktop,
      dataDir: message.dataDir,
      env: loadEnv,
      resourcesPath: message.resourcesPath,
      emit: (port, event) => (port ? server?.send(port, event) : server?.broadcast(event)),
      handedBack: (sessionId, durationMs) =>
        send({
          type: 'device-host:handed-back',
          sessionId,
          durationMs: Math.max(0, Math.round(durationMs)),
        }),
      probeIosRunner: (device, signal) =>
        actions?.probeIosRunner
          ? actions.probeIosRunner(device, signal)
          : Promise.resolve({ ok: false, problem: null, message: 'Runner probe unavailable' }),
      closeAgentDevice: (sessionId, deviceId) =>
        actions?.closeDevice?.(sessionId, deviceId) ?? Promise.resolve(),
      abortDeviceActions: abortRunning,
      disconnected: (deviceId) => {
        const active = running.get(deviceId)
        if (active?.sequenceId) {
          active.controller.abort(new DeviceError('unavailable', t('devices.wentAway')))
        }
      },
      endAgentSessions: (sessionIds) => actions?.endSessions?.(sessionIds) ?? Promise.resolve(),
      disposeAgent: () => actions?.dispose?.() ?? Promise.resolve(),
      ...(message.endedSessionIds && message.endedSessionIds.length > 0
        ? { initialEndedSessionIds: message.endedSessionIds }
        : {}),
      ...(message.reconcileLeases
        ? {
            reconcileEndedSessions: (sessionIds: string[]) =>
              new Promise<string[]>((resolve) => {
                const requestId = nextReconcileId++
                const timer = setTimeout(() => {
                  pendingReconciles.delete(requestId)
                  resolve([])
                }, RECONCILE_WAIT_MS)
                timer.unref?.()
                pendingReconciles.set(requestId, (endedSessionIds) => {
                  clearTimeout(timer)
                  pendingReconciles.delete(requestId)
                  resolve(endedSessionIds)
                })
                send({ type: 'device-host:reconcile-leases', requestId, sessionIds })
              }),
          }
        : {}),
      log: (line) => console.log(line),
    })
    const devices = manager
    actions = new AgentActions(
      message.dataDir,
      loadEnv,
      () => devices.toolPaths(),
      (line) => console.log(line),
      message.platform,
    )
    void actions.cleanupStaleDaemon?.().catch((error: unknown) => {
      warn(`Cannot clean up stale agent-device daemon: ${String(error)}`)
    })
    server = new PortServer(
      {
        'devices.environment': () => devices.environment(),
        'devices.list': () => devices.list(),
        'devices.watchList': (port, params) => {
          if (server?.isDevice(port)) remoteListWatchers.add(port)
          else localListWatchers.set(port, params.sessionId === DESKTOP_DEVICES)
          syncPolling()
        },
        'devices.unwatchList': (port) => {
          localListWatchers.delete(port)
          remoteListWatchers.delete(port)
          syncPolling()
        },
        'devices.open': (_, params) => devices.open(params.deviceId, params.sessionId),
        'devices.move': (_, params) => devices.move(params.deviceId, params.sessionId),
        'devices.close': (_, params) =>
          devices.close(params.deviceId, params.sessionId, params.shutdown === true),
        'devices.shutdown': (_, params) => devices.shutdown(params.deviceId, params.sessionId),
        'devices.watch': (port, params) => devices.watch(port, params.deviceId, params.sessionId),
        'devices.unwatch': (port, params) =>
          devices.unwatch(port, params.deviceId, params.sessionId),
        'devices.ack': (port, params) =>
          devices.ack(port, params.deviceId, params.seq, params.sessionId),
        'devices.input': async (_, params) => {
          await devices.input(params.deviceId, params.input, params.sessionId)
        },
        'devices.takeOver': (_, params) => {
          devices.takeOver(params.deviceId, params.sessionId)
        },
        'devices.stopAgent': (_, params) => {
          devices.takeOver(params.deviceId, params.sessionId)
        },
        'devices.handBack': (_, params) => {
          devices.handBack(params.deviceId, params.sessionId)
        },
        'devices.screenshot': async (_, params) => {
          const png = await devices.screenshot(params.deviceId, params.sessionId)
          return { png: png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) }
        },
        'devices.appearance': async (_, params) => ({
          appearance: await devices.appearance(params.deviceId, params.sessionId),
        }),
        'devices.setAppearance': (_, params) =>
          devices.setAppearance(params.deviceId, params.sessionId, params.appearance),
        'devices.frame': async (_, params) => ({
          frame: await devices.frame(params.deviceId, params.sessionId),
        }),
      },
      syncPolling,
      (port, devicePortId) => {
        localListWatchers.delete(port)
        remoteListWatchers.delete(port)
        devices.portClosed(port)
        syncPolling()
        if (!shuttingDown && devicePortId !== undefined) {
          send({ type: 'device-host:device-port-closed', devicePortId })
        }
      },
      warn,
    )
    server.setAllowDevices(message.allowDevices)
    send({ type: 'device-host:ready' })
  }

  async function call(request: DeviceCall): Promise<DeviceCallAnswer> {
    const devices = manager
    const agent = actions
    if (!devices || !agent) return failure('unavailable', t('devices.starting'))
    try {
      if ('sessionId' in request && request.sessionId === DESKTOP_DEVICES) {
        return failure('invalid_params', 'A device call needs a conversation.')
      }
      if (request.kind === 'list') {
        const list = await devices.list()
        const watchedIds = list.filter((device) => devices.isWatched(device.id)).map((d) => d.id)
        const lines = list.map((device) => {
          const held =
            device.sessionId === request.sessionId
              ? ', open in this session'
              : device.sessionId
                ? `, in use by another session (id: ${device.sessionId})`
                : device.desktop
                  ? ', open on this computer'
                  : ''
          const problems = device.problems.length ? `, needs: ${device.problems.join(', ')}` : ''
          return `- ${device.id}: ${device.name} (${device.platform} ${device.kind}${device.osVersion ? ` ${device.osVersion}` : ''}, ${device.state}${held}${problems})`
        })
        return {
          result: {
            text: lines.length
              ? lines.join('\n')
              : 'No simulators, emulators or devices were found on this host.',
            value: { devices: list, watchedIds },
          },
        }
      }
      if (request.kind === 'open') {
        const {
          device: info,
          reclaimedFrom,
          reclaimReason,
        } = await devices.openForAgent(request.deviceId, request.sessionId, {
          leaseId: request.leaseId,
          reclaimFrom: request.reclaimFrom,
          hasActiveCall: running.has(request.deviceId),
        })
        server?.broadcast({
          type: 'device.opened',
          deviceId: info.id,
          sessionId: request.sessionId,
        })
        return {
          result: {
            text: info.desktop
              ? `Opened ${info.name} (${info.id}) on this computer. It stays running across sessions.`
              : `Opened ${info.name} (${info.id}). It is shown beside the session.`,
            value: {
              device: info,
              ...(reclaimedFrom ? { reclaimedFrom, reclaimReason } : {}),
            },
          },
        }
      }
      if (request.kind === 'close') {
        const info = devices.info(request.deviceId)
        if (info?.desktop) {
          if (
            !devices.desktopSession(request.sessionId) ||
            !request.leaseId ||
            request.leaseId !== info.leaseId
          )
            return failure('not_open', 'Open the device before closing it.')
          if (info.operator && info.operator.sessionId !== request.sessionId)
            return failure('busy', 'Another turn is using this device.')
          if (request.shutdown) await devices.shutdown(request.deviceId, DESKTOP_DEVICES)
          else {
            await abortRunning({ deviceId: request.deviceId, sessionIds: [request.sessionId] })
            await agent.closeDevice?.(request.sessionId, request.deviceId)
            if (devices.info(request.deviceId)?.leaseId === request.leaseId) {
              devices.turnEnded(request.sessionId, request.deviceId)
            }
            return { result: { text: 'Released. The device is still running.' } }
          }
          return { result: { text: 'Closed.' } }
        }
        await devices.close(request.deviceId, request.sessionId, request.shutdown)
        return { result: { text: 'Closed.' } }
      }
      if (request.kind === 'reclaim_ended') {
        await devices.endSessions(request.sessionIds)
        return { result: { text: 'Reclaimed.' } }
      }
      if (request.kind === 'cancel_sequence') {
        const active = running.get(request.deviceId)
        if (
          active?.sessionId === request.sessionId &&
          active.sequenceId &&
          active.sequenceId === request.sequenceId
        ) {
          active.controller.abort()
        }
        return { result: { text: 'Done.' } }
      }
      const { deviceId, sessionId, action } = request
      const target = devices.target(deviceId)
      if (!target)
        return failure('not_found', 'No such device on this host. List the devices first.')
      const info = devices.info(deviceId)
      if (info?.desktop) {
        if (
          !devices.desktopSession(sessionId) ||
          !request.leaseId ||
          request.leaseId !== info.leaseId
        )
          return failure('not_open', 'Open the device in this session with device_open first.')
        if (info.operator && info.operator.sessionId !== sessionId)
          return failure('busy', 'Another turn is using this device.')
      } else if (devices.holder(deviceId) !== sessionId) {
        return failure('not_open', 'Open the device in this session with device_open first.')
      }
      if (running.has(deviceId)) {
        return failure('busy', 'Another action is running on this device.')
      }
      const sequence = action.type === 'sequence' ? action : null
      if (target.platform !== 'android' && sequence?.steps.some((step) => step.expect)) {
        return failure('invalid_params', 'Step expectations require an Android device.')
      }
      const deadline = sequence
        ? Math.min(sequence.deadline, Date.now() + DEVICE_SEQUENCE_TIMEOUT_MS)
        : Infinity
      if (deadline <= Date.now())
        return failure('stopped', 'Device sequence expired before it started.')
      const leaseId = info?.leaseId
      if (request.leaseId && leaseId !== request.leaseId) {
        return failure('not_open', 'This device was reattached. Open it again with device_open.')
      }
      const controller = new AbortController()
      const { signal } = controller
      const timer = sequence
        ? setTimeout(() => controller.abort(), deadline - Date.now())
        : undefined
      const { promise: done, resolve: finishActive } = Promise.withResolvers<void>()
      const active: RunningAction = {
        sessionId,
        controller,
        done,
        sequenceId: sequence?.sequenceId,
      }
      // Reserve before waiting for control so a cancellation also reaches the initial wait.
      running.set(deviceId, active)
      let end: (() => void) | undefined
      let completedSteps = 0
      let inputSent: DeviceSequenceProgress['inputSent']
      let launchChecked = false
      const manualInputs = devices.manualInputs(deviceId)
      try {
        end = await devices.begin(
          deviceId,
          { sessionId, agentName: request.agentName },
          { deadline: Math.min(deadline, Date.now() + CONTROL_WAIT_MS), signal },
        )
        if (!leaseId || devices.info(deviceId)?.leaseId !== leaseId) throw new ControlWait('gone')
        if (action.type === 'install' && request.projectPath) {
          const pathApi = platform === 'win32' ? path.win32 : path.posix
          if (!pathApi.isAbsolute(action.path)) {
            action.path = pathApi.resolve(request.projectPath, action.path)
          }
        }
        // A turn made through XCTest is invisible to the stream, which would keep drawing the
        // device upright; a device that streams is turned through its driver instead.
        if (action.type === 'rotate' && (await devices.orient(deviceId, action.orientation))) {
          devices.acted(deviceId, null)
          return { result: { text: `Rotated to ${action.orientation.replace(/_/g, '-')}` } }
        }
        const physicalIos = target.platform === 'ios' && target.kind === 'physical'
        const checkControl = async (): Promise<void> => {
          await devices.gate(deviceId, {
            deadline: Math.min(deadline, Date.now() + CONTROL_WAIT_MS),
            signal,
          })
          if (signal.aborted || Date.now() >= deadline) throw new ControlWait('stopped')
          const info = devices.info(deviceId)
          if (info?.leaseId !== leaseId || info.operator?.sessionId !== sessionId)
            throw new ControlWait('gone')
          if (info.operator?.control.kind !== 'agent') throw new ControlWait('held')
          if (devices.manualInputs(deviceId) !== manualInputs) {
            throw new ActionError('manual_input', 'The user changed the device.')
          }
          if (info.state !== 'booted' && info.state !== 'connected') {
            throw new DeviceError('unavailable', t('devices.wentAway'))
          }
        }
        const run = async (step: DeviceAction) => {
          // Opening a session or looking up its device can span a takeover. Check again at dispatch.
          const context = sequence
            ? {
                gate: checkControl,
                first: completedSteps === 0,
                afterLaunch:
                  !launchChecked && sequence.steps[completedSteps - 1]?.type === 'launch',
                next: sequence.steps[completedSteps + 1],
                frame: target.platform === 'android' ? devices.pictureClock(deviceId) : undefined,
                expect: sequence.steps[completedSteps]?.expect,
                dispatched: (result: ActionResult | 'unknown') => {
                  inputSent = result === 'unknown' ? 'unknown' : true
                  if (result !== 'unknown') void actedOn(devices, deviceId, step, result)
                },
              }
            : undefined
          if (context) await context.gate()
          if (physicalIos) devices.abortRunnerProbe(deviceId)
          const result = await agent.run(sessionId, target, step, signal, context)
          if (context && step.type === 'snapshot') await context.gate()
          if (physicalIos && RUNNER_VERIFIED_ACTIONS.has(step.type))
            devices.recordRunnerReady(deviceId)
          if (!inputSent) void actedOn(devices, deviceId, step, result)
          return result
        }
        if (action.type !== 'sequence') return { result: await run(action) }
        for (const step of action.steps) {
          try {
            await run(step)
          } catch (error) {
            const staleTarget =
              error instanceof ActionError &&
              (error.code === 'TARGET_NOT_FOUND' || error.code === 'AMBIGUOUS_MATCH')
            if (
              !(error instanceof ReadbackError) &&
              !(staleTarget && target.platform === 'android')
            ) {
              throw error
            }
            // Give the planner a fresh screen under the same lease, never the raw command output.
            const answer = sequenceFailure(action, completedSteps, error, inputSent)
            if ('error' in answer && !signal.aborted && Date.now() < deadline) {
              const screen = await run({ type: 'snapshot' }).catch(() => null)
              if (signal.aborted || Date.now() >= deadline) throw new ControlWait('stopped')
              if (screen) answer.error.screen = screen.text
            }
            return answer
          }
          launchChecked = step.type === 'launch' && inputSent === true
          inputSent = undefined
          completedSteps += 1
        }
        const screen = await run({ type: 'snapshot' })
        return {
          result: {
            text: `Completed ${completedSteps}/${action.steps.length} steps.\n${screen.text}`,
          },
          progress: { completedSteps, totalSteps: action.steps.length },
        }
      } catch (error) {
        if (
          error instanceof ActionError &&
          error.problem &&
          target.platform === 'ios' &&
          target.kind === 'physical'
        ) {
          devices.recordRunnerProblem(deviceId, error.problem)
        }
        if (sequence) {
          let reason = error
          if (signal.aborted) {
            reason =
              signal.reason instanceof DeviceError ? signal.reason : new ControlWait('stopped')
          }
          return sequenceFailure(sequence, completedSteps, reason, inputSent)
        }
        if (error instanceof ControlWait) return waitFailure(error)
        throw error
      } finally {
        clearTimeout(timer)
        if (running.get(deviceId) === active) running.delete(deviceId)
        finishActive()
        end?.()
      }
    } catch (error) {
      if (error instanceof ActionError) {
        return failure(error.code === 'stopped' ? 'stopped' : 'failed', error.message)
      }
      if (error instanceof DeviceError) {
        const code: DeviceCallErrorCode =
          error.code === 'forbidden'
            ? 'not_open'
            : error.code === 'internal'
              ? 'unavailable'
              : error.code
        return failure(code, error.message, error.data)
      }
      return failure('failed', error instanceof Error ? error.message : String(error))
    }
  }

  control.onMessage((message) => {
    switch (message?.type) {
      case 'device-host:init':
        if (!manager) init(message)
        break
      case 'device-host:allow-devices':
        server?.setAllowDevices(message.allowed)
        syncPolling()
        break
      case 'device-host:windows-visible':
        windowsVisible = message.visible === true
        syncPolling()
        if (windowsVisible && localListWatchers.size > 0)
          void manager?.list().catch(() => undefined)
        break
      case 'device-host:android-sdk':
        androidSdk = message.androidSdk
        void manager?.refreshTools().catch(() => undefined)
        break
      case 'device-host:locale':
        if (isLocale(message.locale)) setLocale(message.locale)
        break
      case 'device-host:sessions-ended': {
        void manager
          ?.endSessions(message.sessionIds)
          .catch((error: unknown) => warn(`Cannot let go of ended sessions' devices: ${error}`))
        break
      }
      case 'device-host:reconcile-leases-result': {
        const ended = Array.isArray(message.endedSessionIds)
          ? message.endedSessionIds.filter((id): id is string => typeof id === 'string')
          : []
        const resolve = pendingReconciles.get(message.requestId)
        if (resolve) {
          resolve(ended)
        } else if (ended.length > 0) {
          // Answer arrived after startup wait expired; still release orphan leases and refresh.
          void manager
            ?.endSessions(ended)
            .catch((error: unknown) => warn(`Cannot reconcile ended sessions' devices: ${error}`))
        }
        break
      }
      case 'device-host:turn-ended':
        if (typeof message.sessionId === 'string' || message.sessionId === null) {
          for (const [deviceId, active] of running) {
            if (
              (active.sequenceId || manager?.holder(deviceId) === DESKTOP_DEVICES) &&
              (message.sessionId === null || active.sessionId === message.sessionId)
            ) {
              active.controller.abort()
            }
          }
          manager?.turnEnded(message.sessionId)
        }
        break
      case 'device-host:call':
        void call(message.call).then((answer) =>
          send({ type: 'device-host:answer', callId: message.callId, answer }),
        )
        break
      case 'device-host:shutdown':
        if (shuttingDown) return
        shuttingDown = true
        for (const resolve of [...pendingReconciles.values()]) resolve([])
        pendingReconciles.clear()
        void abortRunning({})
          .then(() => manager?.dispose() ?? Promise.resolve())
          .finally(() => {
            server?.closeAll()
            send({ type: 'device-host:stopped' })
            process.exit(0)
          })
    }
  })

  return {
    connect: (port, windowId, device = null, devicePortId) => {
      if (!shuttingDown && server) {
        server.attach(port, windowId, device, devicePortId)
        return
      }
      port.close()
      if (!shuttingDown && devicePortId !== undefined) {
        send({ type: 'device-host:device-port-closed', devicePortId })
      }
    },
  }
}

/** The agent acted on the device: where its watchers draw it, for an action they can see. */
async function actedOn(
  devices: DeviceManager,
  id: string,
  action: DeviceAction,
  result: ActionResult,
): Promise<void> {
  let point: { x: number; y: number } | null = null
  switch (action.type) {
    case 'tap':
      if ('x' in action) point = { x: action.x, y: action.y }
      else if (result.point) point = result.point
      else {
        const tapped = TAPPED_AT.exec(result.text)
        if (tapped) point = { x: Number(tapped[1]), y: Number(tapped[2]) }
      }
      break
    case 'swipe':
      point = action.from
      break
    case 'fill':
    case 'type':
    case 'scroll':
    case 'button':
    case 'launch':
    case 'terminate':
    case 'open_url':
      break
    default:
      // Reading the screen, logs or settings shows nothing on it.
      return
  }
  const at = point ? await devices.pointOnScreen(id, point.x, point.y).catch(() => null) : null
  devices.acted(id, at)
}

/** CLI errors can include the field contents. Only report the error code and confirmed progress. */
function sequenceFailure(
  sequence: DeviceSequence,
  completedSteps: number,
  error: unknown,
  inputSent: DeviceSequenceProgress['inputSent'],
): DeviceCallAnswer {
  const step = sequence.steps[completedSteps]
  const totalSteps = sequence.steps.length
  const position = step ? `step ${completedSteps + 1} (${step.type})` : 'the final snapshot'
  let code: DeviceCallErrorCode = 'failed'
  let reason = 'The device command failed.'
  if (Date.now() >= sequence.deadline) {
    code = 'stopped'
    reason = 'The sequence timed out.'
  } else if (
    error instanceof ControlWait &&
    (error.reason === 'held' || error.reason === 'asking')
  ) {
    code = 'user_has_control'
    reason = 'The user still has control. Wait for handback.'
  } else if (error instanceof ControlWait && error.reason === 'gone') {
    code = 'not_open'
    reason = 'The device was closed or moved to another session.'
  } else if (
    error instanceof ControlWait ||
    (error instanceof ActionError && error.code === 'stopped')
  ) {
    code = 'stopped'
    reason = 'The sequence was cancelled.'
  } else if (error instanceof DeviceError) {
    code = 'unavailable'
    reason = 'The device is unavailable.'
  } else if (error instanceof ReadbackError) {
    reason = error.message
  } else if (error instanceof ActionError && error.code === 'manual_input') {
    code = 'stopped'
    reason = 'The user changed the device. Replan from the current screen.'
  } else if (error instanceof ActionError && error.code === 'unconfirmed_fill') {
    inputSent = true
    reason = 'The fill was sent. Verify the field and its value before entering anything else.'
  } else if (error instanceof ActionError && error.code === 'unsettled') {
    inputSent = true
    reason = 'The screen may still be changing.'
  } else if (error instanceof ActionError) {
    reason = `Device error (${error.code}).`
  }
  const dispatch =
    inputSent === 'unknown' ? 'Input may have been sent. ' : inputSent ? 'Input already sent. ' : ''
  const resume = inputSent
    ? 'Check the current screen before retrying.'
    : 'Read the current screen and continue only with the remaining work.'
  return {
    error: {
      code,
      message: `Completed ${completedSteps}/${totalSteps} steps. Stopped at ${position}. ${dispatch}${reason} ${resume}`,
    },
    progress: {
      completedSteps,
      totalSteps,
      failedStep: step ? completedSteps + 1 : 'snapshot',
      ...(inputSent ? { inputSent } : {}),
    },
  }
}

/** What a call that waited on the user says when it returns without acting. */
function waitFailure(wait: ControlWait): DeviceCallAnswer {
  switch (wait.reason) {
    case 'held':
    case 'asking':
      return failure(
        'user_has_control',
        'The user took over this device and still has it; call again to keep waiting.',
      )
    case 'stopped':
      return failure('stopped', 'The user stopped.')
    case 'gone':
      return failure('not_open', 'The device was closed or moved to another session.')
  }
}

function failure(code: DeviceCallErrorCode, message: string, data?: unknown): DeviceCallAnswer {
  return { error: { code, message, ...(data !== undefined ? { data } : {}) } }
}
