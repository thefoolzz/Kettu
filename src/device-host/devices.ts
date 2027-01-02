// The devices of this host: what the tools list, which session holds each, who uses it in a turn,
// and the stream of each device someone watches.

import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Env } from '../agent-host/find-command'
import { t } from '@shared/hosts-text'
import {
  SurfaceControls,
  type ControlPoint,
  type ControlWaitOptions,
  type SurfaceControl,
} from '@shared/control'
import type { DeviceLeaseReclaim } from '@shared/device-agent'
import {
  DESKTOP_DEVICES,
  SESSION_DEVICE_LIMIT,
  type DeviceAppearance,
  type DeviceEnvironment,
  type DeviceEvent,
  type DeviceFrame,
  type DeviceId,
  type DeviceInfo,
  type DeviceInput,
  type DeviceOperator,
  type DeviceOrientation,
  type DeviceProblem,
  type DeviceScreen,
} from '@shared/device-host'
import type { Platform } from '@shared/platform'
import { AndroidDriver, bootEmulator, matchesAvd } from './android'
import {
  encodeDeviceLeases,
  isLocalConversation,
  readDeviceLeases,
  type DeviceLease,
} from './device-leases'
import {
  clearAndroidPropsCache,
  findTools,
  listAndroid,
  listPhysicalIos,
  listSimulators,
  run,
  type FoundDevice,
  type Tools,
} from './discovery'
import { DriverError, type DeviceDriver } from './driver'
import { IosDeviceDriver } from './ios-device'
import {
  findDevelopmentTeam,
  physicalIosProblems,
  type PhysicalIosRunnerProbeResult,
  type PhysicalIosRunnerProblem,
  type PhysicalIosRunnerState,
} from './ios-physical-setup'
import {
  bootSimulator,
  IosSimulatorDriver,
  shutdownSimulator,
  waitUntilBooted,
} from './ios-simulator'
import { FrameFanout } from './stream'

/** A device nobody watches keeps capturing this long, for a pane that comes straight back. */
const IDLE_CAPTURE_MS = 30_000
// Only keep desktop encoders warm across a quick tab change, especially with four phones.
const DESKTOP_IDLE_CAPTURE_MS = 2_000
const LIST_EVERY_MS = 5_000
/** How long a held simulator or emulator may be missing from a successful listing. */
const UNLISTED_GRACE_MS = 4_000
const PROVIDER_BACKOFF_INITIAL_MS = 10_000
const PROVIDER_BACKOFF_MAX_MS = 5 * 60_000
const RUNNER_PROBE_RETRY_MS = 8_000
const RUNNER_PROBE_UNKNOWN_RETRY_MS = 15_000

type DiscoveryProvider = 'simulators' | 'physicalIos' | 'android'

interface ProviderBackoffState {
  failures: number
  nextAttemptAt: number
  lastError: string | null
}

/** Why a command failed, without the `Error: ` an error object's string starts with. */
function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class DeviceError extends Error {
  constructor(
    readonly code: 'not_found' | 'busy' | 'unavailable' | 'forbidden' | 'internal',
    message: string,
    readonly data?: unknown,
  ) {
    super(message)
  }
}

interface Live {
  driver: DeviceDriver
  lastPicture: number | null
  fanout: FrameFanout
  screen: DeviceScreen | null
  input: boolean
  idle: ReturnType<typeof setTimeout> | null
  wanted: ReturnType<typeof setTimeout> | null
  starting: Promise<void>
}

export interface DeviceManagerDeps {
  platform: Platform
  desktop?: boolean
  /** Kettu's data folder, where the sessions' devices are kept across restarts of the host. */
  dataDir: string | null
  env: () => Promise<Env>
  resourcesPath: string | null
  /** Sends an event to one port, or to every window and allowed device when `port` is null. */
  emit(port: string | null, event: DeviceEvent): void
  /** The user handed a device back to the turn of `sessionId` after holding it for `durationMs`. */
  handedBack?(sessionId: string, durationMs: number): void
  /** The current connection ended, even if the same device keeps its lease on reconnect. */
  disconnected?(deviceId: DeviceId): void
  /** Finds a valid Apple Development team ID for signing the physical iOS runner. */
  findIosSigningTeam?: (env: Env) => Promise<string | null>
  /** Probes the XCTest runner on a physical iOS device to verify signing, trust and UI Automation. */
  probeIosRunner?: (
    device: FoundDevice,
    signal: AbortSignal,
  ) => Promise<PhysicalIosRunnerProbeResult>
  /** Closes the agent-device session for `(sessionId, deviceId)` when a device is closed or moved. */
  closeAgentDevice?: (sessionId: string, deviceId: DeviceId) => Promise<void>
  /** Aborts in-flight agent-device commands for a device or ended sessions and waits for exit. */
  abortDeviceActions?: (filter: {
    deviceId?: DeviceId
    sessionIds?: readonly string[]
  }) => Promise<void>
  /** Closes agent-device sessions belonging to ended Kettu sessions. */
  endAgentSessions?: (sessionIds: string[]) => Promise<void>
  /** Closes remaining agent-device sessions and stops the background daemon on dispose. */
  disposeAgent?: () => Promise<void>
  /** Sessions that ended while the device host was offline before this startup. */
  initialEndedSessionIds?: readonly string[]
  /**
   * Checks persisted lease holder session IDs after restoring `device-leases.json` and returns
   * those that are archived, deleted, or otherwise ended so orphan leases are reclaimed.
   */
  reconcileEndedSessions?: (sessionIds: string[]) => Promise<readonly string[]>
  now?: () => number
  log(message: string): void
}

export interface OpenDeviceOptions {
  leaseId?: string
  reclaimFrom?: DeviceLeaseReclaim
  /** True when an agent action is already running on the device in the device host. */
  hasActiveCall?: boolean
}

export interface OpenDeviceResult {
  device: DeviceInfo
  reclaimedFrom: string | null
  reclaimReason: DeviceLeaseReclaim['reason'] | null
}

/** The turn that uses a device: its session and its agent's name. */
interface DeviceTurn {
  sessionId: string
  agentName: string
  manualInputs?: number
}

export class DeviceManager {
  private tools: Tools | null = null
  private toolsLoading: Promise<Tools> | null = null
  private found = new Map<DeviceId, FoundDevice>()
  private readonly leases = new Map<DeviceId, DeviceLease>()
  private watchingDesktop = false
  /** Offer each running phone once. A disconnect must survive polling and changing windows. */
  private readonly seenOnDesktop = new Map<DeviceId, string | undefined>()
  /** Restored leases need one successful check. Desktop simulators must stay running. */
  private readonly requireRunning = new Set<DeviceId>()
  /** Monotonic per-device lease/lifecycle generation to invalidate stale close/shutdown paths. */
  private readonly leaseGenerations = new Map<DeviceId, number>()
  /** In-flight OS shutdown commands so a concurrent open waits for power-off before rebooting. */
  private readonly shuttingDown = new Map<DeviceId, Promise<void>>()
  /** Devices we started, mapped to their powered-off identities. */
  private readonly booted = new Map<DeviceId, DeviceId>()
  /** Devices this host is booting, which a listing from before the boot must not forget. */
  private readonly booting = new Set<DeviceId>()
  /**
   * The boots under way, by the id a device is listed under while shut down, which a second open
   * of the same device waits on; each gives the id the device is listed under once up.
   */
  private readonly boots = new Map<DeviceId, Promise<DeviceId>>()
  /** Simulators listed as booting until their boot is up, which simctl calls Booted before. */
  private readonly unbooted = new Set<DeviceId>()
  /** Who uses each device a turn uses, by its id. */
  private readonly controls: SurfaceControls
  private readonly turns = new Map<DeviceId, DeviceTurn>()
  private readonly live = new Map<DeviceId, Live>()
  /** In-flight driver stops so a reopen, close or dispose waits for the old helper to exit. */
  private readonly stoppingLive = new Map<DeviceId, Promise<void>>()
  private readonly ensuring = new Map<DeviceId, Promise<Live>>()
  /** Monotonic per-device stream generation bumped on `stopLive()` to invalidate superseded starts. */
  private readonly liveGenerations = new Map<DeviceId, number>()
  /** The devices each port watches. */
  private readonly watching = new Map<string, Set<DeviceId>>()
  private listing: Promise<DeviceInfo[]> | null = null
  private poll: ReturnType<typeof setInterval> | null = null
  private lastList = ''
  private saving: Promise<void> = Promise.resolve()
  private pendingCleanup: Promise<void> = Promise.resolve()
  /** Per-provider failure backoff and error-log deduplication state for discovery polling. */
  private readonly providerStates: Record<DiscoveryProvider, ProviderBackoffState> = {
    simulators: { failures: 0, nextAttemptAt: 0, lastError: null },
    physicalIos: { failures: 0, nextAttemptAt: 0, lastError: null },
    android: { failures: 0, nextAttemptAt: 0, lastError: null },
  }
  /** Apple development team ID found for signing physical iOS runners; null when missing. */
  private iosSigningTeam: string | null = null
  /** Per-device physical iOS runner verification state. */
  private readonly runnerStates = new Map<DeviceId, PhysicalIosRunnerState>()
  /** Active background runner probes for physical iOS devices. */
  private readonly runnerProbes = new Map<DeviceId, AbortController>()

  private readonly restored: Promise<void>

  constructor(private readonly deps: DeviceManagerDeps) {
    this.restored = this.restoreAndReconcileLeases()
    this.controls = new SurfaceControls({
      changed: (id, state) => {
        if (state.kind === 'idle') this.turns.delete(id)
        this.broadcastList()
      },
      handedBack: (id, durationMs) => {
        const turn = this.turns.get(id)
        if (turn) deps.handedBack?.(turn.sessionId, durationMs)
      },
    })
  }

  private leasesFile(): string | null {
    return this.deps.dataDir ? path.join(this.deps.dataDir, 'state', 'device-leases.json') : null
  }

  desktopSession(sessionId: string): boolean {
    return !!this.deps.desktop && isLocalConversation(sessionId)
  }

  private async restoreAndReconcileLeases(): Promise<void> {
    const file = this.leasesFile()
    if (!file) return
    const text = await readFile(file, 'utf8').catch(() => null)
    if (!text) return
    let upgraded: boolean
    try {
      const saved = readDeviceLeases(text, !!this.deps.desktop)
      upgraded = saved.upgraded
      for (const [id, down] of saved.booted) this.booted.set(id, down)
      for (const { id, sessionId, avdName } of saved.leases) {
        this.setLease(id, sessionId, avdName)
        if (id.startsWith('ios-sim:') || id.startsWith('avd:')) this.requireRunning.add(id)
      }
    } catch {
      this.deps.log('Ignored an unreadable device-leases.json')
      return
    }
    const reclaimedSessions = new Set<string>()
    const reclaimedBooted: Array<{ id: DeviceId; gen: number }> = []
    const dropEnded = (ended: ReadonlySet<string>): void => {
      if (ended.size === 0) return
      for (const [id, { sessionId }] of [...this.leases]) {
        if (sessionId === DESKTOP_DEVICES || !ended.has(sessionId)) continue
        this.leases.delete(id)
        this.requireRunning.delete(id)
        const gen = this.bumpGeneration(id)
        reclaimedSessions.add(sessionId)
        if (this.booted.has(id)) reclaimedBooted.push({ id, gen })
      }
    }
    if (this.deps.initialEndedSessionIds && this.deps.initialEndedSessionIds.length > 0) {
      dropEnded(new Set(this.deps.initialEndedSessionIds))
    }
    const remaining = [
      ...new Set([...this.leases.values()].map((lease) => lease.sessionId)),
    ].filter((id) => id !== DESKTOP_DEVICES)
    if (remaining.length > 0 && this.deps.reconcileEndedSessions) {
      const reconciled = await this.deps
        .reconcileEndedSessions(remaining)
        .catch((error: unknown) => {
          this.deps.log(`Cannot reconcile persisted device leases: ${reasonOf(error)}`)
          return [] as readonly string[]
        })
      if (reconciled.length > 0) dropEnded(new Set(reconciled))
    }
    if (reclaimedSessions.size > 0 || upgraded) this.saveLeases()
    if (reclaimedSessions.size === 0) return
    this.deps.log(
      `Reclaimed persisted device leases for ${reclaimedSessions.size} ended ${reclaimedSessions.size === 1 ? 'session' : 'sessions'}`,
    )
    const sessionIds = [...reclaimedSessions]
    // Run teardown after `restored` settles so `shutDown` -> `list` never deadlocks on `restored`.
    this.pendingCleanup = this.pendingCleanup
      .then(() => this.cleanupReclaimedLeases(sessionIds, reclaimedBooted))
      .catch((error: unknown) =>
        this.deps.log(`Cannot finish startup device lease cleanup: ${reasonOf(error)}`),
      )
  }

  private async cleanupReclaimedLeases(
    sessionIds: string[],
    booted: Array<{ id: DeviceId; gen: number }>,
  ): Promise<void> {
    await this.deps.endAgentSessions?.(sessionIds).catch(() => undefined)
    if (booted.length === 0) return
    await Promise.all(
      booted.map(async ({ id, gen }) => {
        if (this.leases.has(id) || this.generation(id) !== gen) return
        await this.stopLive(id)
        if (this.leases.has(id) || this.generation(id) !== gen) return
        await this.shutDown(id, gen)
      }),
    )
    await this.list().catch(() => undefined)
  }

  /**
   * Which session holds which device, so a pane shows its devices again after a restart, and
   * which devices this host booted. A device still booting is not held yet.
   */
  private saveLeases(): void {
    const file = this.leasesFile()
    if (!file) return
    const saved = [...this.leases].filter(([id]) => !this.boots.has(id) || this.booted.has(id))
    const body = encodeDeviceLeases(saved, this.booted)
    // One write at a time, so an older one never lands last; dispose waits for the last.
    this.saving = this.saving
      .then(() => mkdir(path.dirname(file), { recursive: true }))
      .then(() => writeFile(`${file}.tmp`, body))
      .then(() => rename(`${file}.tmp`, file))
      .catch((error: unknown) => this.deps.log(`Cannot save device-leases.json: ${String(error)}`))
  }

  async environment(): Promise<DeviceEnvironment> {
    const tools = await this.loadTools(!this.tools?.adb)
    const problems: DeviceProblem[] = []
    const mac = this.deps.platform === 'darwin'
    if (mac && !tools.xcrun) problems.push('xcode-missing')
    if (mac && tools.xcrun && process.arch !== 'arm64') problems.push('apple-silicon-required')
    if (!tools.adb) problems.push('android-sdk-missing')
    return {
      platform: this.deps.platform,
      ios: !!tools.xcrun,
      iosStream: !!tools.xcrun && process.arch === 'arm64',
      android: !!tools.adb,
      problems,
    }
  }

  /** Lists again, at most once at a time, and tells every client when anything changed. */
  list(): Promise<DeviceInfo[]> {
    return this.runList(false)
  }

  /** Finish any discovery using the previous SDK before probing the new one. */
  async refreshTools(): Promise<void> {
    if (this.toolsLoading) await this.toolsLoading.catch(() => undefined)
    if (this.listing) await this.listing.catch(() => undefined)
    clearAndroidPropsCache()
    await this.list()
  }

  /** Keeps listing while some client is connected, so plugged-in phones show up. */
  setPolling(on: boolean, desktop = false): void {
    this.watchingDesktop = desktop && !!this.deps.desktop
    if (on && !this.poll) {
      this.poll = setInterval(() => void this.runList(true).catch(() => undefined), LIST_EVERY_MS)
    } else if (!on && this.poll) {
      clearInterval(this.poll)
      this.poll = null
    }
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  private runList(fromPoll: boolean): Promise<DeviceInfo[]> {
    if (!this.listing) {
      this.listing = this.restored
        .then(() => this.refresh(fromPoll))
        .finally(() => {
          this.listing = null
        })
    }
    return this.listing
  }

  info(id: DeviceId): DeviceInfo | null {
    const found = this.found.get(id)
    return found ? this.toInfo(found) : null
  }

  /** The device as the tools address it, for the agent's actions. */
  target(id: DeviceId): FoundDevice | null {
    return this.found.get(id) ?? null
  }

  private generation(id: DeviceId): number {
    return this.leaseGenerations?.get(id) ?? 0
  }

  private bumpGeneration(id: DeviceId): number {
    const next = this.generation(id) + 1
    this.leaseGenerations?.set(id, next)
    return next
  }

  private setLease(id: DeviceId, sessionId: string, avdName?: string): void {
    const previous = this.leases.get(id)
    if (previous?.sessionId === sessionId) return
    const found = this.found.get(id)
    if (sessionId === DESKTOP_DEVICES && found?.kind === 'simulator' && found.state === 'booted')
      this.requireRunning.add(id)
    this.leases.set(id, {
      sessionId,
      leaseId: randomUUID(),
      avdName: avdName ?? previous?.avdName ?? found?.avdName,
    })
  }

  async open(id: DeviceId, sessionId: string): Promise<DeviceInfo> {
    return (await this.openInternal(id, sessionId)).device
  }

  /**
   * Opens a device for an agent call, optionally reclaiming a persisted lease atomically when the
   * expected holder is ended (orphan) or an idle, unwatched session holding a simulator/emulator.
   */
  openForAgent(
    id: DeviceId,
    sessionId: string,
    options?: OpenDeviceOptions,
  ): Promise<OpenDeviceResult> {
    return this.openInternal(id, sessionId, options ?? {})
  }

  private async openInternal(
    id: DeviceId,
    sessionId: string,
    options?: OpenDeviceOptions,
  ): Promise<OpenDeviceResult> {
    await this.restored
    while (this.shuttingDown?.has(id)) {
      await this.shuttingDown.get(id)?.catch(() => undefined)
      await this.list()
    }
    let found = this.found.get(id)
    if (!found) {
      await this.list()
      found = this.found.get(id)
    }
    if (!found) throw new DeviceError('not_found', t('devices.noSuchDevice'))
    const holder = this.holder(id)
    // A managed phone can be disconnected and its serial reused during an access prompt.
    if (
      options &&
      (holder === DESKTOP_DEVICES || options.leaseId) &&
      options.leaseId !== this.leases.get(id)?.leaseId
    ) {
      throw new DeviceError('forbidden', t('devices.notOpenHere'))
    }
    if (
      options &&
      found.kind !== 'physical' &&
      this.desktopSession(sessionId) &&
      (!holder || holder === DESKTOP_DEVICES || holder === options.reclaimFrom?.sessionId)
    ) {
      const turn = this.turns.get(id)
      if (turn && turn.sessionId !== sessionId)
        throw new DeviceError('busy', t('devices.busyOther'))
      sessionId = DESKTOP_DEVICES
    }
    if (sessionId === DESKTOP_DEVICES && (!this.deps.desktop || found.kind === 'physical')) {
      throw new DeviceError('forbidden', t('devices.notAllowed'))
    }
    let reclaimedFrom: string | null = null
    let reclaimReason: DeviceLeaseReclaim['reason'] | null = null
    if (holder && holder !== sessionId) {
      const watched = this.isWatched(id)
      const activeTurn =
        this.controls.state(id).kind !== 'idle' ||
        this.turns.has(id) ||
        options?.hasActiveCall === true
      const isBooting = this.booting.has(id) || found.state === 'booting'
      const reclaim = options?.reclaimFrom
      const canReclaim =
        holder !== DESKTOP_DEVICES &&
        reclaim !== undefined &&
        reclaim.sessionId === holder &&
        (reclaim.reason === 'ended' ||
          (reclaim.reason === 'idle_virtual' &&
            found.kind !== 'physical' &&
            !watched &&
            !activeTurn &&
            !isBooting))
      if (!canReclaim) {
        throw new DeviceError('busy', t('devices.busyOther'), {
          sessionId: holder,
          watched,
          activeTurn,
          kind: found.kind,
        })
      }
      this.checkRoom(id, sessionId)
      this.abortRunnerProbe(id)
      this.controls.forget(id)
      this.dropWatchers(id)
      this.setLease(id, sessionId)
      this.bumpGeneration(id)
      if (!this.needsBoot(found)) this.saveLeases()
      this.broadcastList()
      await this.deps
        .abortDeviceActions?.({ deviceId: id, sessionIds: [holder] })
        .catch(() => undefined)
      void this.deps.closeAgentDevice?.(holder, id).catch(() => undefined)
      reclaimedFrom = holder
      reclaimReason = reclaim.reason
    } else {
      this.checkRoom(id, sessionId)
      this.setLease(id, sessionId)
      this.bumpGeneration(id)
      if (!this.needsBoot(found)) this.saveLeases()
    }
    if (sessionId !== DESKTOP_DEVICES || this.needsBoot(found)) this.requireRunning.delete(id)
    const { tools, env } = await this.toolsToOpen(found).catch((error: unknown) => {
      this.release(id)
      throw error
    })
    if (found.kind === 'simulator' && found.state !== 'booted' && tools.xcrun) {
      this.setState(id, 'booting')
      try {
        await this.bootSimulatorOnce(id, tools.xcrun, found.target, env)
      } catch (error) {
        throw new DeviceError(
          'unavailable',
          t('devices.simulatorBoot', { reason: reasonOf(error) }),
        )
      }
      if (this.holder(id) !== sessionId) {
        throw new DeviceError('unavailable', t('devices.closedWhileStarting'), {
          reason: 'closed',
        })
      }
    } else if (found.kind === 'emulator' && this.needsBoot(found)) {
      this.setState(id, 'booting')
      id = await this.bootEmulatorOnce(id, tools.emulator!, tools.adb!, found.target, env).catch(
        (error: unknown) => {
          throw new DeviceError(
            'unavailable',
            t('devices.emulatorStart', { reason: reasonOf(error) }),
          )
        },
      )
      if (this.holder(id) !== sessionId) {
        throw new DeviceError('unavailable', t('devices.closedWhileStarting'), {
          reason: 'closed',
        })
      }
    } else {
      await this.list()
      const current = this.found.get(id)
      if (current) this.maybeProbePhysicalIos(current)
    }
    const info = this.info(id)
    if (options?.leaseId && id === found.id && info?.leaseId !== options.leaseId) {
      throw new DeviceError('forbidden', t('devices.notOpenHere'))
    }
    if (!info || this.holder(id) !== sessionId) {
      if (this.holder(id) === sessionId) this.release(id)
      throw new DeviceError('not_found', t('devices.wentAway'))
    }
    if (info.desktop && info.kind === 'simulator') this.requireRunning.add(id)
    return { device: info, reclaimedFrom, reclaimReason }
  }

  /** Whether opening the device boots it, or joins a boot under way. */
  private needsBoot(found: FoundDevice): boolean {
    if (found.kind === 'simulator') return found.state !== 'booted'
    return found.kind === 'emulator' && (found.state === 'shutdown' || this.boots.has(found.id))
  }

  /** The tools and their environment, or a refusal when an emulator cannot start without one. */
  private async toolsToOpen(found: FoundDevice): Promise<{ tools: Tools; env: Env }> {
    const tools = await this.loadTools()
    if (found.kind === 'emulator' && this.needsBoot(found) && !(tools.emulator && tools.adb)) {
      // Looked for again next time, once the user has installed what is missing.
      this.tools = null
      throw new DeviceError('unavailable', t('devices.emulatorMissing'))
    }
    return { tools, env: await this.deps.env() }
  }

  /** A listing that releases several devices saves and broadcasts them together at the end. */
  private release(id: DeviceId, duringRefresh = false): void {
    const holder = this.holder(id)
    if (holder === null) return
    this.requireRunning.delete(id)
    this.leases.delete(id)
    this.bumpGeneration(id)
    this.controls.forget(id)
    this.dropWatchers(id)
    if (!duringRefresh) {
      this.saveLeases()
      this.broadcastList()
    }
    void this.deps.abortDeviceActions?.({ deviceId: id }).catch(() => undefined)
    void this.deps.closeAgentDevice?.(holder, id).catch(() => undefined)
  }

  /** Share a pending boot. A failed boot releases the phone so it can be opened again. */
  private bootOnce(id: DeviceId, boot: () => Promise<DeviceId>): Promise<DeviceId> {
    let running = this.boots.get(id)
    if (!running) {
      this.booting.add(id)
      const settled = (): void => {
        this.booting.delete(id)
        this.boots.delete(id)
      }
      running = boot().then(
        (up) => {
          settled()
          this.saveLeases()
          return up
        },
        (error: unknown) => {
          settled()
          this.setState(id, 'shutdown')
          this.release(id)
          throw error
        },
      )
      this.boots.set(id, running)
    }
    return running
  }

  /** Only shut down a failed or abandoned simulator boot that this host started. */
  private bootSimulatorOnce(
    id: DeviceId,
    xcrun: string,
    udid: string,
    env: Env,
  ): Promise<DeviceId> {
    return this.bootOnce(id, async () => {
      let ours = false
      this.unbooted.add(id)
      try {
        ours = await bootSimulator(xcrun, udid, env)
        await waitUntilBooted(xcrun, udid, env)
      } catch (error) {
        if (ours) await shutdownSimulator(xcrun, udid, env)
        throw error
      } finally {
        this.unbooted.delete(id)
      }
      if (ours && this.leases.has(id)) {
        this.booted.set(id, id)
        this.saveLeases()
      } else if (ours) {
        await shutdownSimulator(xcrun, udid, env)
      }
      // Waits for a listing that began before the boot, too, while it cannot forget the boot.
      await this.list()
      return id
    })
  }

  /** An AVD's lease moves to the verified emulator serial once Android finishes booting. */
  private bootEmulatorOnce(
    avd: DeviceId,
    emulator: string,
    adb: string,
    name: string,
    env: Env,
  ): Promise<DeviceId> {
    return this.bootOnce(avd, async () => {
      const serial = await bootEmulator(emulator, adb, name, env)
      const id: DeviceId = `android:${serial}`
      // A poll that started before the serial appeared must not count as its first listing.
      if (this.listing) await this.listing
      this.checkEmulatorIdentity(id, name)
      const holder = this.holder(avd)
      const existing = this.holder(id)
      if (existing && existing !== holder) throw new Error(t('devices.busyOther'))
      if (holder) {
        this.leases.delete(avd)
        this.setLease(id, holder, name)
        this.bumpGeneration(id)
        this.booted.set(id, avd)
        this.saveLeases()
      } else {
        await this.stopEmulator(adb, serial, name, env)
      }
      this.booting.add(id)
      try {
        await this.list()
      } finally {
        this.booting.delete(id)
      }
      if (holder && !this.found.has(id)) {
        this.booted.delete(id)
        this.release(id)
        await this.stopEmulator(adb, serial, name, env)
        throw new Error(t('devices.wentAway'))
      }
      return id
    })
  }

  /** Transfer a session's device without restarting its stream. */
  async move(id: DeviceId, sessionId: string): Promise<DeviceInfo> {
    await this.restored
    const holder = this.holder(id)
    if (!holder) return this.open(id, sessionId)
    if (
      holder === DESKTOP_DEVICES ||
      (sessionId === DESKTOP_DEVICES &&
        (!this.deps.desktop || this.found.get(id)?.kind === 'physical'))
    ) {
      throw new DeviceError('forbidden', t('devices.notAllowed'))
    }
    if (holder !== sessionId) {
      this.checkRoom(id, sessionId)
      this.controls.forget(id)
      this.dropWatchers(id)
      this.setLease(id, sessionId)
      this.bumpGeneration(id)
      this.saveLeases()
      this.broadcastList()
      await this.deps
        .abortDeviceActions?.({ deviceId: id, sessionIds: [holder] })
        .catch(() => undefined)
      void this.deps.closeAgentDevice?.(holder, id).catch(() => undefined)
    }
    const info = this.info(id)
    if (!info) throw new DeviceError('not_found', t('devices.wentAway'))
    return info
  }

  /** A session holds only so many devices at a time. */
  private checkRoom(id: DeviceId, sessionId: string): void {
    if (this.holder(id) === sessionId) return
    let held = 0
    for (const lease of this.leases.values()) if (lease.sessionId === sessionId) held += 1
    if (held >= SESSION_DEVICE_LIMIT) {
      throw new DeviceError('busy', t('devices.roomLimit', { limit: SESSION_DEVICE_LIMIT }), {
        limit: SESSION_DEVICE_LIMIT,
      })
    }
  }

  /** Desktop phones stay powered on until an explicit shutdown. */
  async close(id: DeviceId, sessionId: string, shutdown: boolean): Promise<void> {
    await this.restored
    const lease = this.leases.get(id)
    if (lease?.sessionId !== sessionId) return
    // Dropping the lease before the boot finishes would cancel it. Disconnect the resulting
    // phone instead, unless another open or an explicit shutdown superseded this request.
    const boot = this.boots.get(id)
    if (boot && sessionId === DESKTOP_DEVICES && !shutdown) {
      const generation = this.generation(id)
      const up = await boot.catch(() => null)
      if (up && this.generation(id) === generation) await this.close(up, sessionId, false)
      return
    }
    this.leases.delete(id)
    this.requireRunning.delete(id)
    const closeGen = this.bumpGeneration(id)
    const wasBooted = this.booted.has(id)
    if (sessionId === DESKTOP_DEVICES) {
      this.seenOnDesktop.set(id, lease.avdName)
      if (!shutdown) this.booted.delete(id)
    }
    this.saveLeases()
    this.abortRunnerProbe(id)
    this.controls.forget(id)
    this.dropWatchers(id)
    await Promise.all([
      this.stopLive(id),
      (async () => {
        await this.deps.abortDeviceActions?.({ deviceId: id }).catch(() => undefined)
        await this.deps.closeAgentDevice?.(sessionId, id).catch(() => undefined)
      })(),
    ])
    // Another session may have reopened the device while teardown was awaiting; never shut it down
    // or drop host-booted tracking out from under the new holder.
    if (this.leases.has(id) || this.generation(id) !== closeGen) return
    if (shutdown || (sessionId !== DESKTOP_DEVICES && (wasBooted || this.booted.has(id)))) {
      await this.shutDown(id, closeGen, shutdown ? lease.avdName : undefined)
    }
    await this.list()
  }

  /** Desktop leases end on shutdown. A session keeps a known powered-off identity, such as an AVD. */
  async shutdown(id: DeviceId, sessionId: string): Promise<void> {
    await this.restored
    this.checkHolder(id, sessionId)
    const found = this.found.get(id)
    if (found && found.kind === 'physical') {
      throw new DeviceError('unavailable', t('devices.shutdownPhysical'))
    }
    if (sessionId === DESKTOP_DEVICES) return this.close(id, sessionId, true)
    const avdName = this.leases.get(id)?.avdName
    const down = found?.kind === 'emulator' ? (this.booted.get(id) ?? null) : id
    this.booted.delete(id)
    this.controls.forget(id)
    this.dropWatchers(id)
    if (down !== id) {
      this.leases.delete(id)
      if (down) this.setLease(down, sessionId)
    }
    const shutdownGen = this.bumpGeneration(id)
    this.saveLeases()
    await Promise.all([
      this.stopLive(id),
      this.deps
        .abortDeviceActions?.({ deviceId: id, sessionIds: [sessionId] })
        .catch(() => undefined),
    ])
    if (this.generation(id) !== shutdownGen) return
    if (down === id ? this.holder(id) !== sessionId : this.leases.has(id)) return
    await this.shutDown(id, undefined, avdName)
    await this.list()
  }

  /**
   * Lets go of the devices of sessions that were archived or deleted. Only the simulators and
   * emulators this host booted shut down; others stay on, since the user may still be using them.
   */
  async endSessions(sessionIds: string[]): Promise<void> {
    await this.restored
    const ended = new Set(sessionIds)
    ended.delete(DESKTOP_DEVICES)
    for (const sessionId of ended) this.turnEnded(sessionId)
    const booted: Array<{ id: DeviceId; gen: number }> = []
    for (const [id, { sessionId }] of [...this.leases]) {
      if (!ended.has(sessionId)) continue
      this.leases.delete(id)
      const gen = this.bumpGeneration(id)
      this.abortRunnerProbe(id)
      this.controls.forget(id)
      this.dropWatchers(id)
      if (this.booted.has(id)) booted.push({ id, gen })
    }
    this.saveLeases()
    this.broadcastList()
    if (sessionIds.length > 0) {
      await this.deps.abortDeviceActions?.({ sessionIds }).catch(() => undefined)
    }
    await this.deps.endAgentSessions?.(sessionIds).catch(() => undefined)
    if (booted.length === 0) return
    await Promise.all(
      booted.map(async ({ id, gen }) => {
        if (this.leases.has(id) || this.generation(id) !== gen) return
        await this.stopLive(id)
        if (this.leases.has(id) || this.generation(id) !== gen) return
        await this.shutDown(id, gen)
      }),
    )
    await this.list()
  }

  /** A console port can change hands between the last discovery and the shutdown request. */
  private async stopEmulator(adb: string, serial: string, name: string, env: Env): Promise<void> {
    if (!(await matchesAvd(adb, serial, name, env))) return
    if (this.leases.has(`android:${serial}`)) return
    await run(adb, ['-s', serial, 'emu', 'kill'], env).catch(() => undefined)
  }

  private async shutDown(id: DeviceId, expectedGen?: number, avdName?: string): Promise<void> {
    const stale = (): boolean =>
      expectedGen !== undefined && (this.leases.has(id) || this.generation(id) !== expectedGen)
    if (stale()) return
    // A host that just started has not listed yet.
    if (!this.found.has(id)) await this.list()
    if (stale()) return
    const found = this.found.get(id)
    if (!found) {
      if (this.booted.delete(id)) this.saveLeases()
      return
    }
    const tools = await this.loadTools()
    const env = await this.deps.env()
    if (stale()) return
    const down = this.booted.get(id)
    const expected = avdName ?? (down?.startsWith('avd:') ? down.slice('avd:'.length) : null)
    if (this.booted.delete(id)) this.saveLeases()

    const runShutdown = async (): Promise<void> => {
      if (found.kind === 'simulator' && tools.xcrun) {
        await shutdownSimulator(tools.xcrun, found.target, env)
      }
      if (found.kind === 'emulator' && tools.adb && expected) {
        await this.stopEmulator(tools.adb, found.target, expected, env)
      }
    }

    const previous = this.shuttingDown?.get(id)
    const pending = (previous ? previous.catch(() => undefined) : Promise.resolve())
      .then(() => runShutdown())
      .finally(() => {
        if (this.shuttingDown?.get(id) === pending) this.shuttingDown.delete(id)
      })
    this.shuttingDown?.set(id, pending)
    await pending
  }

  holder(id: DeviceId): string | null {
    return this.leases.get(id)?.sessionId ?? null
  }

  /** Whether any local window or paired client is currently watching this device's screen stream. */
  isWatched(id: DeviceId): boolean {
    return this.portsOf(id).length > 0
  }

  /** A stream restart invalidates the old clock, including during a pending screen read. */
  pictureClock(id: DeviceId): (() => number | null) | undefined {
    const live = this.live.get(id)
    if (!live?.screen || live.lastPicture === null) return undefined
    const screen = live.screen
    return () => (this.live.get(id)?.screen === screen ? live.lastPicture : null)
  }

  manualInputs(id: DeviceId): number {
    return this.turns.get(id)?.manualInputs ?? 0
  }

  async watch(
    port: string,
    id: DeviceId,
    sessionId: string,
  ): Promise<{ screen: DeviceScreen | null }> {
    await this.restored
    this.checkHolder(id, sessionId)
    // A host that just started has not listed yet.
    if (!this.found.has(id)) await this.list()
    this.checkHolder(id, sessionId)
    const found = this.found.get(id)
    if (!found) throw new DeviceError('not_found', t('devices.noSuchDevice'))
    // Watching from here, so an unwatch or a closed port while the stream starts is not undone.
    let set = this.watching.get(port)
    if (!set) this.watching.set(port, (set = new Set()))
    set.add(id)
    const startLiveGen = this.liveGeneration(id)
    let live: Live
    try {
      live = await this.ensureLive(found)
    } catch (error) {
      if (this.liveGeneration(id) === startLiveGen || this.holder(id) !== sessionId) {
        this.watching.get(port)?.delete(id)
      }
      this.checkHolder(id, sessionId)
      throw error
    }
    // The session may have let go of the device while its stream started.
    if (this.holder(id) !== sessionId) {
      this.watching.get(port)?.delete(id)
      if (this.live.get(id) === live && live.fanout.watching === 0) {
        if (!this.leases.has(id)) {
          await this.stopLive(id)
        } else {
          this.idleIfUnwatched(id, live)
        }
      }
      this.checkHolder(id, sessionId)
    }
    if (this.live.get(id) !== live) {
      this.watching.get(port)?.delete(id)
      throw new DeviceError('unavailable', t('devices.notStreaming'))
    }
    if (!this.watching.get(port)?.has(id)) {
      this.idleIfUnwatched(id, live)
      return { screen: live.screen }
    }
    if (live.idle) clearTimeout(live.idle)
    live.idle = null
    live.fanout.add(port)
    this.deps.emit(port, {
      type: 'device.stream',
      deviceId: id,
      state: live.screen ? 'live' : 'starting',
    })
    return { screen: live.screen }
  }

  unwatch(port: string, id: DeviceId, sessionId: string): void {
    this.checkHolder(id, sessionId)
    this.stopWatching(port, id)
  }

  private stopWatching(port: string, id: DeviceId): void {
    this.watching.get(port)?.delete(id)
    const live = this.live.get(id)
    if (!live) return
    live.fanout.remove(port)
    this.idleIfUnwatched(id, live)
  }

  private idleIfUnwatched(id: DeviceId, live: Live): void {
    if (this.live.get(id) !== live) return
    if (live.fanout.watching === 0 && !live.idle) {
      live.idle = setTimeout(
        () => {
          if (this.live.get(id) === live) void this.stopLive(id)
        },
        this.holder(id) === DESKTOP_DEVICES ? DESKTOP_IDLE_CAPTURE_MS : IDLE_CAPTURE_MS,
      )
    }
  }

  portClosed(port: string): void {
    for (const id of this.watching.get(port) ?? []) this.stopWatching(port, id)
    this.watching.delete(port)
  }

  ack(port: string, id: DeviceId, seq: number, sessionId: string): void {
    this.checkHolder(id, sessionId)
    this.live.get(id)?.fanout.ack(port, seq)
  }

  /**
   * 转发用户输入到设备：Agent 接管周期内拦截所有用户输入（包含滚动），仅用户点击接管后放行。
   * 被拦截时返回 false。
   */
  input(id: DeviceId, input: DeviceInput, sessionId: string): boolean | Promise<boolean> {
    this.checkHolder(id, sessionId)
    const live = this.live.get(id)
    if (!live) throw new DeviceError('unavailable', t('devices.notStreaming'))
    if (this.controls.holdsInput(id)) return false
    const sent = live.driver.send(input)
    const turn = this.turns.get(id)
    if (turn) turn.manualInputs = (turn.manualInputs ?? 0) + 1
    if (sent && typeof (sent as Promise<void>).then === 'function') {
      return sent.then(
        () => true,
        (error: unknown) => {
          if (error instanceof DriverError) {
            throw new DeviceError('unavailable', error.message, { reason: error.code })
          }
          throw error
        },
      )
    }
    return true
  }

  async screenshot(id: DeviceId, sessionId: string): Promise<Uint8Array> {
    await this.restored
    this.checkHolder(id, sessionId)
    const found = this.found.get(id)
    if (!found) throw new DeviceError('not_found', t('devices.noSuchDevice'))
    const live = await this.ensureLive(found)
    try {
      this.checkHolder(id, sessionId)
      return await live.driver.screenshot()
    } finally {
      if (
        this.live.get(found.id) === live &&
        live.fanout.watching === 0 &&
        !this.leases.has(found.id)
      ) {
        void this.stopLive(found.id)
      } else {
        this.idleIfUnwatched(found.id, live)
      }
    }
  }

  /** Light or dark as the device is set now; null where the host has no way to tell. */
  async appearance(id: DeviceId, sessionId: string): Promise<DeviceAppearance | null> {
    await this.restored
    this.checkHolder(id, sessionId)
    const found = this.found.get(id)
    if (!found || (found.state !== 'booted' && found.state !== 'connected')) return null
    const tools = await this.loadTools()
    const env = await this.deps.env()
    if (found.kind === 'simulator' && tools.xcrun) {
      const out = await run(tools.xcrun, ['simctl', 'ui', found.target, 'appearance'], env)
      const mode = out.trim()
      return mode === 'light' || mode === 'dark' ? mode : null
    }
    if (found.platform === 'android' && tools.adb) {
      const out = await run(tools.adb, ['-s', found.target, 'shell', 'cmd', 'uimode', 'night'], env)
      const mode = /Night mode: (yes|no)/.exec(out)?.[1]
      return mode === 'yes' ? 'dark' : mode === 'no' ? 'light' : null
    }
    return null
  }

  async setAppearance(
    id: DeviceId,
    sessionId: string,
    appearance: DeviceAppearance,
  ): Promise<void> {
    await this.restored
    this.checkHolder(id, sessionId)
    const found = this.found.get(id)
    if (!found) throw new DeviceError('not_found', t('devices.noSuchDevice'))
    const tools = await this.loadTools()
    const env = await this.deps.env()
    if (found.kind === 'simulator' && tools.xcrun) {
      await run(tools.xcrun, ['simctl', 'ui', found.target, 'appearance', appearance], env)
    } else if (found.platform === 'android' && tools.adb) {
      await run(
        tools.adb,
        [
          '-s',
          found.target,
          'shell',
          'cmd',
          'uimode',
          'night',
          appearance === 'dark' ? 'yes' : 'no',
        ],
        env,
      )
    } else {
      throw new DeviceError('unavailable', t('devices.appearanceUnsupported'))
    }
  }

  /**
   * Turns a streaming device through its own driver, so the stream and the panes see the turn;
   * false when the device is not streaming or its driver cannot.
   */
  async orient(id: DeviceId, orientation: DeviceOrientation): Promise<boolean> {
    const live = this.live.get(id)
    if (!live?.driver.orient) return false
    await live.starting
    return live.driver.orient(orientation)
  }

  /** The frame of a device that is streaming, or null when it is not or has none of its own. */
  async frame(id: DeviceId, sessionId: string): Promise<DeviceFrame | null> {
    await this.restored
    this.checkHolder(id, sessionId)
    const live = this.live.get(id)
    if (!live) return null
    await live.starting
    return (await live.driver.frame?.()) ?? null
  }

  /** Who uses the device now. */
  control(id: DeviceId): SurfaceControl {
    return this.controls.state(id)
  }

  /**
   * An agent's call of `sessionId`'s turn starts on the device, which the turn uses from now until
   * it ends. While the user holds it, the call waits as `wait` says; it settles with the function
   * that ends the call, or throws a ControlWait.
   */
  begin(
    id: DeviceId,
    turn: { sessionId: string; agentName: string },
    wait: ControlWaitOptions,
  ): Promise<() => void> {
    if (this.controls.state(id).kind === 'idle') this.turns.set(id, { ...turn })
    return this.controls.begin(id, wait)
  }

  gate(id: DeviceId, wait: ControlWaitOptions): Promise<void> {
    return this.controls.gate(id, wait)
  }

  /**
   * The turn of `sessionId` ended, however it ended, or every turn when null: the devices they used
   * are nobody's now.
   */
  turnEnded(sessionId: string | null, deviceId?: DeviceId): void {
    for (const [id, turn] of [...this.turns]) {
      if (deviceId && deviceId !== id) continue
      if (sessionId === null || turn.sessionId === sessionId) this.controls.turnEnded(id)
    }
  }

  /** The user's Take over, from the label, the pill or the bubble; false when no turn has it. */
  takeOver(id: DeviceId, sessionId: string): boolean {
    this.checkHolder(id, sessionId)
    return this.controls.takeOver(id)
  }

  /** The user's Hand back: the turn goes on, and its waiting calls with it. */
  handBack(id: DeviceId, sessionId: string): boolean {
    this.checkHolder(id, sessionId)
    return this.controls.handBack(id)
  }

  /** The agent acted on the device: its watchers draw it, at a point of the screen or on all of it. */
  acted(id: DeviceId, at: ControlPoint | null): void {
    for (const port of this.portsOf(id)) {
      this.deps.emit(port, { type: 'device.act', deviceId: id, at })
    }
  }

  /**
   * Where a point the agent named in the device's own points lies on its screen as shown, from 0
   * to 1; null when the host cannot tell the device's size in points.
   */
  async pointOnScreen(id: DeviceId, x: number, y: number): Promise<ControlPoint | null> {
    const live = this.live.get(id)
    const found = this.found.get(id)
    if (!live?.screen || !found) return null
    const screen = live.screen
    const size = live.driver.nativeSize ? await live.driver.nativeSize() : screen
    if (!size || this.live.get(id)?.screen !== screen) return null
    const { width, height } = size
    const sideways = screen.orientation.startsWith('landscape')
    let scale: number | null = null
    // Android's tools speak the screen's own pixels; an iOS simulator's frame its points.
    if (found.platform === 'android') scale = 1
    else {
      const frame = await live.driver.frame?.().catch(() => null)
      const portraitWidth = Math.min(width, height)
      if (frame && frame.screen.width > 0) scale = portraitWidth / frame.screen.width
    }
    if (!scale) return null
    // The picture of a simulator stays portrait when it turns; the agent's points follow the turn.
    const shownWidth = (sideways ? Math.max(width, height) : Math.min(width, height)) / scale
    const shownHeight = (sideways ? Math.min(width, height) : Math.max(width, height)) / scale
    const fx = x / shownWidth
    const fy = y / shownHeight
    return fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 ? { x: fx, y: fy } : null
  }

  /** Stops any in-flight physical iOS runner probe so an agent call does not contend with it. */
  abortRunnerProbe(id: DeviceId): void {
    const controller = this.runnerProbes.get(id)
    if (controller) {
      this.runnerProbes.delete(id)
      controller.abort()
    }
    if (this.runnerStates.get(id)?.status === 'checking') {
      this.runnerStates.delete(id)
    }
  }

  /** Marks a physical iOS device's runner verified after a runner-backed agent action succeeds. */
  recordRunnerReady(id: DeviceId): void {
    const found = this.found.get(id)
    if (!found || found.platform !== 'ios' || found.kind !== 'physical') return
    if (this.iosSigningTeam === null) return
    this.abortRunnerProbe(id)
    this.runnerStates.set(id, { status: 'ready', team: this.iosSigningTeam })
    this.broadcastList()
  }

  /** Records a runner prerequisite failure observed while driving a physical iOS device. */
  recordRunnerProblem(id: DeviceId, problem: PhysicalIosRunnerProblem): void {
    const found = this.found.get(id)
    if (!found || found.platform !== 'ios' || found.kind !== 'physical') return
    this.abortRunnerProbe(id)
    this.runnerStates.set(id, {
      status: 'failed',
      problem,
      team: this.iosSigningTeam ?? '',
      at: Date.now(),
    })
    this.broadcastList()
  }

  async dispose(): Promise<void> {
    this.setPolling(false)
    for (const id of [...this.runnerProbes.keys()]) this.abortRunnerProbe(id)
    await Promise.all([
      ...[...this.live.keys()].map((id) => this.stopLive(id)),
      ...[...this.stoppingLive.values()],
      this.deps.disposeAgent?.().catch((error: unknown) => {
        this.deps.log(`Cannot dispose agent-device: ${String(error)}`)
      }),
    ])
    await this.pendingCleanup
    await this.saving
  }

  /** Where the tools are, which agent-device needs on its PATH as well. */
  toolPaths(): Promise<Tools> {
    return this.loadTools()
  }

  private loadTools(refreshAndroid = false): Promise<Tools> {
    if (this.tools && !this.toolsLoading && !refreshAndroid) return Promise.resolve(this.tools)
    if (!this.toolsLoading) {
      this.toolsLoading = (async () => {
        const tools = await findTools(await this.deps.env(), this.deps.platform, this.tools)
        this.tools = tools
        return tools
      })().finally(() => {
        this.toolsLoading = null
      })
    }
    return this.toolsLoading
  }

  /**
   * Polls a single discovery provider with per-provider exponential backoff.
   * Returns `null` when skipped during backoff or on transient failure so `refresh()` preserves
   * previously discovered devices instead of treating the error as an empty device list.
   */
  private async pollProvider(
    provider: DiscoveryProvider,
    what: string,
    fromPoll: boolean,
    discover: () => Promise<FoundDevice[]>,
  ): Promise<FoundDevice[] | null> {
    const state = this.providerStates[provider]
    if (fromPoll && state.failures > 0 && this.now() < state.nextAttemptAt) {
      return null
    }
    try {
      const devices = await discover()
      if (state.failures > 0) {
        const count = state.failures
        state.failures = 0
        state.nextAttemptAt = 0
        state.lastError = null
        this.deps.log(`Listed ${what} again after ${count} ${count === 1 ? 'failure' : 'failures'}`)
      }
      return devices
    } catch (error) {
      state.failures += 1
      const delay = Math.min(
        PROVIDER_BACKOFF_MAX_MS,
        PROVIDER_BACKOFF_INITIAL_MS * 2 ** (state.failures - 1),
      )
      state.nextAttemptAt = this.now() + delay
      const detail = String(error)
      if (state.lastError !== detail) {
        state.lastError = detail
        this.deps.log(`Cannot list ${what}: ${detail}`)
      }
      return null
    }
  }

  private async refresh(fromPoll: boolean): Promise<DeviceInfo[]> {
    const tools = await this.loadTools(!fromPoll)
    const env = await this.deps.env()
    let avds: ReadonlySet<string> | undefined
    const [simulators, physicalIos, listed] = await Promise.all([
      tools.xcrun
        ? this.pollProvider('simulators', 'simulators', fromPoll, () =>
            listSimulators(tools.xcrun!, env),
          )
        : Promise.resolve<FoundDevice[]>([]),
      tools.xcrun
        ? this.pollProvider('physicalIos', 'iOS devices', fromPoll, () =>
            listPhysicalIos(tools.xcrun!, env),
          )
        : Promise.resolve<FoundDevice[]>([]),
      tools.adb || tools.emulator
        ? this.pollProvider('android', 'Android devices', fromPoll, () =>
            listAndroid(tools, env, {
              avdsListed: (names) => {
                avds = names
              },
            }),
          )
        : Promise.resolve<FoundDevice[]>([]),
    ])
    const android =
      listed && tools.adb ? await this.confirmEmulators(listed, tools.adb, env) : listed
    const results: Record<DiscoveryProvider, FoundDevice[] | null> = {
      simulators,
      physicalIos,
      android,
    }
    if (physicalIos !== null) {
      if (physicalIos.length > 0) {
        const findTeam =
          this.deps.findIosSigningTeam ??
          (this.deps.platform === 'darwin' ? findDevelopmentTeam : null)
        this.iosSigningTeam = findTeam
          ? await findTeam(env).catch((error: unknown) => {
              this.deps.log(`Cannot inspect iOS signing team: ${reasonOf(error)}`)
              return null
            })
          : null
      } else {
        this.iosSigningTeam = null
      }
    }
    const next = new Map<DeviceId, FoundDevice>()
    for (const [id, existing] of this.found) {
      if (results[providerOf(existing)] === null) {
        next.set(id, this.unbooted.has(id) ? { ...existing, state: 'booting' } : existing)
      }
    }
    for (const list of [simulators, physicalIos, android]) {
      if (list === null) continue
      for (const device of list) {
        if (device.avdName) this.checkEmulatorIdentity(device.id, device.avdName)
        // adb can list the serial before boot completes. Keep the original AVD and lease visible
        // until bootEmulator verifies the name and moves the lease to the serial.
        const avd = device.avdName ? `avd:${device.avdName}` : device.id
        if (device.kind === 'emulator' && this.boots.has(avd) && this.leases.has(avd)) {
          const pending = this.found.get(avd)
          if (pending) {
            next.set(avd, { ...pending, state: 'booting' })
            continue
          }
        }
        next.set(device.id, this.unbooted.has(device.id) ? { ...device, state: 'booting' } : device)
      }
    }
    // The device may already be back online by the time a waiting turn regains control.
    for (const id of this.turns.keys()) {
      const before = this.found.get(id)
      const after = next.get(id)
      if (before?.state !== 'connected' && before?.state !== 'booted') continue
      if (after?.state !== before.state || after.transportId !== before.transportId) {
        this.deps.disconnected?.(id)
      }
    }
    let forgot = android !== null && this.releaseChangedWireless(next)
    this.found = next
    if (physicalIos !== null) {
      this.reconcilePhysicalIosRunners(next)
    }
    // A held emulator may be rebooting. Its lease handles a missing serial below.
    for (const [id, down] of this.booted) {
      if (id !== down && this.leases.has(id)) continue
      const downDevice = next.get(down)
      if (!downDevice || results[providerOf(downDevice)] === null) continue
      const shutDown = downDevice.state === 'shutdown' && (down === id || !next.has(id))
      if (shutDown && !this.booting.has(id)) {
        this.booted.delete(id)
        forgot = true
      }
    }
    const changed = this.reconcileLeases(results, avds)
    if (this.joinDesktopPhones() || changed || forgot) this.saveLeases()
    for (const id of [...this.live.keys()]) if (!next.has(id)) void this.stopLive(id)
    if (physicalIos !== null) {
      for (const device of physicalIos) this.maybeProbePhysicalIos(device)
    }
    return this.broadcastList()
  }

  /** Join a running inventory in one pass. Only a separate watch starts a video encoder. */
  private joinDesktopPhones(): boolean {
    if (!this.watchingDesktop) return false
    for (const [id, name] of this.seenOnDesktop) {
      const device = this.found.get(id)
      if (
        !device ||
        device.state === 'shutdown' ||
        (name && device.avdName && name !== device.avdName)
      ) {
        this.seenOnDesktop.delete(id)
      }
    }
    let room = SESSION_DEVICE_LIMIT
    for (const lease of this.leases.values()) if (lease.sessionId === DESKTOP_DEVICES) room--
    let joined = false
    for (const device of this.found.values()) {
      const { id } = device
      if (device.kind === 'physical' || device.state !== 'booted' || device.problems.length)
        continue
      if (this.seenOnDesktop.has(id) || this.leases.has(id) || this.shuttingDown.has(id)) continue
      if (this.booted.has(id) || (device.avdName && this.boots.has('avd:' + device.avdName)))
        continue
      this.seenOnDesktop.set(id, device.avdName)
      // Leave the next slot for the phone the user picks after disconnecting one.
      if (room <= 0) continue
      this.setLease(id, DESKTOP_DEVICES)
      this.bumpGeneration(id)
      room--
      joined = true
    }
    return joined
  }

  /** An online serial without readable properties cannot be assigned by port alone. */
  private async confirmEmulators(
    devices: FoundDevice[],
    adb: string,
    env: Env,
  ): Promise<FoundDevice[]> {
    const hidden = new Set<DeviceId>()
    const unknown = devices.filter(
      (device) => device.kind === 'emulator' && device.state === 'booted' && !device.avdName,
    )
    await Promise.all(
      unknown.map(async (device) => {
        const name = this.leases.get(device.id)?.avdName
        if (!name) return
        // Without the property, discovery lists the installed AVD separately as powered off.
        hidden.add(`avd:${name}`)
        if (!(await matchesAvd(adb, device.target, name, env))) {
          hidden.add(device.id)
          return
        }
        device.avdName = name
        device.name = name.replace(/_/g, ' ')
      }),
    )
    return hidden.size ? devices.filter((device) => !hidden.has(device.id)) : devices
  }

  /** A serial belongs to a port. A different AVD on that port cannot inherit its lease. */
  private checkEmulatorIdentity(id: DeviceId, name: string): void {
    const lease = this.leases.get(id)
    if (!lease || lease.avdName === name) return
    if (!lease.avdName) {
      lease.avdName = name
      this.saveLeases()
      return
    }
    this.booted.delete(id)
    this.release(id)
    void this.stopLive(id)
  }

  /** An IP:port lease lasts only for the observed adb connection. Transports can be recycled. */
  private releaseChangedWireless(next: ReadonlyMap<DeviceId, FoundDevice>): boolean {
    let changed = false
    for (const id of this.leases.keys()) {
      const before = this.found.get(id)
      const after = next.get(id)
      const phone = after ?? before
      if (phone?.platform !== 'android' || phone.connection !== 'network') continue
      if (
        before?.state === 'connected' &&
        after?.state === 'connected' &&
        before.transportId === after.transportId &&
        before.model === after.model
      )
        continue
      this.release(id, true)
      void this.stopLive(id)
      changed = true
    }
    return changed
  }

  /**
   * A missing emulator serial can be reused, whereas a phone may only be unplugged. A powered-off
   * AVD keeps its place in this run until the profile itself disappears from a complete inventory.
   */
  private reconcileLeases(
    results: Readonly<Record<DiscoveryProvider, FoundDevice[] | null>>,
    installed: ReadonlySet<string> | undefined,
  ): boolean {
    let changed = false
    const now = this.now()
    for (const [id, lease] of this.leases) {
      if (this.booting.has(id)) continue
      const required = this.requireRunning.has(id)
      if (id.startsWith('ios-sim:')) {
        if (!required || !this.tools?.xcrun || results.simulators === null) continue
      } else {
        if (!this.tools?.adb || results.android === null) continue
        if (!id.startsWith('android:emulator-') && !id.startsWith('avd:')) continue
      }
      const found = this.found.get(id)
      if (found) {
        delete lease.missingSince
        if (lease.rebooting && found.avdName && found.avdName === lease.avdName) {
          this.booted.set(id, lease.rebooting)
          delete lease.rebooting
          changed = true
        }
        if (lease.sessionId !== DESKTOP_DEVICES) this.requireRunning.delete(id)
        if (!required || found.state !== 'shutdown') continue
        void this.stopLive(id)
      } else {
        if (id.startsWith('avd:') && (!installed || installed.has(id.slice('avd:'.length))))
          continue
        // Keep shutdown ownership only in memory while the AVD is missing. A new host cannot
        // distinguish a brief reboot from an emulator the user started again on the same port.
        if (id.startsWith('android:emulator-') && this.booted.has(id)) {
          lease.rebooting = this.booted.get(id)
          this.booted.delete(id)
          changed = true
        }
        lease.missingSince ??= now
        if (now - lease.missingSince < UNLISTED_GRACE_MS) continue
      }
      if (id.startsWith('ios-sim:')) this.seenOnDesktop.delete(id)
      this.booted.delete(id)
      this.release(id, true)
      changed = true
    }
    return changed
  }

  private reconcilePhysicalIosRunners(next: Map<DeviceId, FoundDevice>): void {
    for (const id of [...this.runnerStates.keys()]) {
      const found = next.get(id)
      const reset =
        !found ||
        found.platform !== 'ios' ||
        found.kind !== 'physical' ||
        found.state !== 'connected' ||
        found.problems.includes('usb-required') ||
        found.problems.includes('not-paired') ||
        found.problems.includes('developer-mode-off') ||
        found.problems.includes('ddi-not-mounted')
      if (reset) {
        this.abortRunnerProbe(id)
        this.runnerStates.delete(id)
        continue
      }
      const state = this.runnerStates.get(id)
      if (
        (state?.status === 'ready' || state?.status === 'failed') &&
        state.team !== (this.iosSigningTeam ?? '')
      ) {
        this.abortRunnerProbe(id)
        this.runnerStates.delete(id)
      }
    }
    for (const id of [...this.runnerProbes.keys()]) {
      const found = next.get(id)
      if (
        !found ||
        found.state !== 'connected' ||
        found.problems.length > 0 ||
        this.iosSigningTeam === null
      ) {
        this.abortRunnerProbe(id)
      }
    }
  }

  private maybeProbePhysicalIos(found: FoundDevice): void {
    if (found.platform !== 'ios' || found.kind !== 'physical') return
    const probe = this.deps.probeIosRunner
    if (!probe) return
    if (!this.leases.has(found.id)) return
    if (found.state !== 'connected' || found.problems.length > 0) return
    const team = this.iosSigningTeam
    if (!team) return
    if (this.runnerProbes.has(found.id)) return
    const control = this.controls.state(found.id)
    if (control.kind === 'agent' && control.acting) return
    const current = this.runnerStates.get(found.id)
    if (current?.status === 'ready' && current.team === team) return
    if (current?.status === 'failed' && current.team === team) {
      const retryAfter =
        current.problem === null ? RUNNER_PROBE_UNKNOWN_RETRY_MS : RUNNER_PROBE_RETRY_MS
      if (Date.now() - current.at < retryAfter) return
    }
    const controller = new AbortController()
    this.runnerProbes.set(found.id, controller)
    if (!current || current.status === 'unverified') {
      this.runnerStates.set(found.id, { status: 'checking' })
    }
    void probe(found, controller.signal)
      .then((result) => {
        if (this.runnerProbes.get(found.id) !== controller || controller.signal.aborted) return
        if (result.ok) {
          this.runnerStates.set(found.id, { status: 'ready', team })
        } else {
          this.deps.log(
            `[${found.name}] Physical iOS runner check failed (${result.problem ?? 'unknown'}): ${result.message.slice(0, 300)}`,
          )
          this.runnerStates.set(found.id, {
            status: 'failed',
            problem: result.problem,
            team,
            at: Date.now(),
          })
        }
        this.broadcastList()
      })
      .catch((error: unknown) => {
        if (this.runnerProbes.get(found.id) !== controller || controller.signal.aborted) return
        this.deps.log(`[${found.name}] Physical iOS runner check failed: ${reasonOf(error)}`)
        this.runnerStates.set(found.id, {
          status: 'failed',
          problem: null,
          team,
          at: Date.now(),
        })
        this.broadcastList()
      })
      .finally(() => {
        if (this.runnerProbes.get(found.id) === controller) {
          this.runnerProbes.delete(found.id)
        }
      })
  }

  private setState(id: DeviceId, state: FoundDevice['state']): void {
    const found = this.found.get(id)
    if (!found) return
    this.found.set(id, { ...found, state })
    this.broadcastList()
  }

  private broadcastList(): DeviceInfo[] {
    const devices = [...this.found.values()].map((found) => this.toInfo(found))
    devices.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
    const signature = JSON.stringify(devices)
    if (signature !== this.lastList) {
      this.lastList = signature
      this.deps.emit(null, { type: 'devices.changed', devices })
    }
    return devices
  }

  private toInfo(found: FoundDevice): DeviceInfo {
    const live = this.live.get(found.id)
    const lease = this.leases.get(found.id)
    const problems =
      found.platform === 'ios' && found.kind === 'physical'
        ? physicalIosProblems(
            found.problems,
            this.iosSigningTeam !== null,
            this.runnerStates.get(found.id) ?? { status: 'unverified' },
          )
        : found.problems
    return {
      id: found.id,
      platform: found.platform,
      kind: found.kind,
      name: found.name,
      osVersion: found.osVersion,
      model: found.model,
      state: found.state,
      connection: found.connection,
      sessionId: lease?.sessionId === DESKTOP_DEVICES ? null : (lease?.sessionId ?? null),
      ...(lease?.sessionId === DESKTOP_DEVICES ? { desktop: true } : {}),
      leaseId: lease?.leaseId ?? null,
      operator: this.operatorOf(found.id),
      problems,
      input: live?.input ?? false,
      bootedByHost: this.booted.has(found.id),
    }
  }

  private operatorOf(id: DeviceId): DeviceOperator | null {
    const control = this.controls.state(id)
    const turn = this.turns.get(id)
    if (control.kind === 'idle' || !turn) return null
    return {
      sessionId: turn.sessionId,
      agentName: turn.agentName,
      user: control.kind === 'you',
      control,
    }
  }

  private createDriver(found: FoundDevice, tools: Tools, env: Env): DeviceDriver {
    const log = (message: string): void => this.deps.log(`[${found.name}] ${message}`)
    if (found.platform === 'ios' && found.kind === 'simulator') {
      if (!tools.xcrun) throw new DeviceError('unavailable', t('devices.noXcode'))
      if (process.arch !== 'arm64') {
        throw new DeviceError('unavailable', t('devices.needsAppleSilicon'))
      }
      return new IosSimulatorDriver(found.target, env, log)
    }
    if (found.platform === 'ios') {
      return new IosDeviceDriver(found.target, found.osVersion, this.deps.resourcesPath, env, log)
    }
    if (!tools.adb) throw new DeviceError('unavailable', t('devices.noAdb'))
    // Choose once per stream. Restarting an existing encoder would interrupt input and recording.
    const preview =
      found.kind === 'emulator' &&
      [...this.live.keys()].some(
        (id) =>
          this.found.get(id)?.kind === 'emulator' &&
          this.isWatched(id) &&
          this.holder(id) === this.holder(found.id),
      )
    return new AndroidDriver(found.target, tools.adb, this.deps.resourcesPath, env, log, {
      video: preview ? 'preview' : 'full',
    })
  }

  private liveGeneration(id: DeviceId): number {
    return this.liveGenerations.get(id) ?? 0
  }

  private bumpLiveGeneration(id: DeviceId): number {
    const next = this.liveGeneration(id) + 1
    this.liveGenerations.set(id, next)
    return next
  }

  /** The device's stream, started once however many ask for it at the same time. */
  private ensureLive(found: FoundDevice): Promise<Live> {
    let pending = this.ensuring.get(found.id)
    if (!pending) {
      const liveGen = this.liveGeneration(found.id)
      pending = this.startLive(found, liveGen).finally(() => {
        if (this.ensuring.get(found.id) === pending) this.ensuring.delete(found.id)
      })
      this.ensuring.set(found.id, pending)
    }
    return pending
  }

  private async startLive(found: FoundDevice, expectedLiveGen: number): Promise<Live> {
    const existing = this.live.get(found.id)
    if (existing) {
      await existing.starting
      return existing
    }
    if (found.state === 'shutdown' || found.state === 'booting') {
      throw new DeviceError('unavailable', t('devices.notRunning'))
    }
    const tools = await this.loadTools()
    const env = await this.deps.env()
    while (this.stoppingLive.has(found.id)) {
      await this.stoppingLive.get(found.id)
      if (this.liveGeneration(found.id) !== expectedLiveGen) {
        throw new DeviceError('unavailable', t('devices.notStreaming'))
      }
      if (!this.leases.has(found.id)) {
        throw new DeviceError('forbidden', t('devices.notOpenHere'))
      }
    }
    if (this.liveGeneration(found.id) !== expectedLiveGen) {
      throw new DeviceError('unavailable', t('devices.notStreaming'))
    }
    if (!this.leases.has(found.id)) {
      throw new DeviceError('forbidden', t('devices.notOpenHere'))
    }
    const already = this.live.get(found.id)
    if (already) {
      await already.starting
      return already
    }
    const driver = this.createDriver(found, tools, env)
    const id = found.id
    const live: Live = {
      driver,
      lastPicture: null,
      fanout: new FrameFanout(
        (port, frame) =>
          this.deps.emit(port, {
            type: 'device.frame',
            deviceId: id,
            seq: frame.seq,
            kind: frame.kind,
            // Ports carry ArrayBuffers as they are; a view would be serialized as JSON.
            data: frame.data.buffer.slice(
              frame.data.byteOffset,
              frame.data.byteOffset + frame.data.byteLength,
            ) as ArrayBuffer,
          }),
        () => this.wantKeyframe(id),
      ),
      screen: null,
      input: false,
      idle: null,
      wanted: null,
      starting: Promise.resolve(),
    }
    this.live.set(id, live)
    live.starting = driver
      .start({
        frame: (kind, data) => {
          if (kind !== 'description') live.lastPicture = performance.now()
          live.fanout.push(kind, data)
        },
        screen: (screen) => {
          live.screen = screen
          for (const port of this.portsOf(id))
            this.deps.emit(port, { type: 'device.screen', deviceId: id, screen })
          for (const port of this.portsOf(id))
            this.deps.emit(port, { type: 'device.stream', deviceId: id, state: 'live' })
        },
        input: (available) => {
          live.input = available
          this.broadcastList()
        },
        ended: (error) => {
          if (this.live.get(id) === live) {
            this.live.delete(id)
            void this.trackStopLive(id, live)
          }
          for (const port of this.portsOf(id)) {
            this.deps.emit(port, {
              type: 'device.stream',
              deviceId: id,
              state: error ? 'error' : 'stopped',
              ...(error ? { error } : {}),
            })
          }
        },
      })
      .catch(async (error: unknown) => {
        if (this.live.get(id) === live) this.live.delete(id)
        await this.trackStopLive(id, live)
        const message = error instanceof Error ? error.message : String(error)
        for (const port of this.portsOf(id)) {
          this.deps.emit(port, {
            type: 'device.stream',
            deviceId: id,
            state: 'error',
            error: message,
          })
        }
        throw error instanceof DriverError
          ? new DeviceError('unavailable', message, { reason: error.code })
          : error
      })
    await live.starting
    return live
  }

  private wantKeyframe(id: DeviceId): void {
    const live = this.live.get(id)
    if (!live || live.wanted) return
    // Many ports falling behind at once ask the encoder once. A port that asked in the meantime
    // and still waits is asked for again, or a still screen would leave it frozen.
    live.wanted = setTimeout(() => {
      live.wanted = null
      if (this.live.get(id) === live && live.fanout.starved) this.wantKeyframe(id)
    }, 1_000)
    live.driver.requestKeyframe()
  }

  /** A client sees and operates a device only for the session that holds it. */
  private checkHolder(id: DeviceId, sessionId: string): void {
    if (this.holder(id) !== sessionId) {
      throw new DeviceError('forbidden', t('devices.notOpenHere'))
    }
  }

  /** Stops sending a device to the ports that watched it for the session that let it go. */
  private dropWatchers(id: DeviceId): void {
    for (const port of this.portsOf(id)) {
      this.stopWatching(port, id)
      this.deps.emit(port, { type: 'device.stream', deviceId: id, state: 'stopped' })
    }
  }

  private portsOf(id: DeviceId): string[] {
    return [...this.watching].filter(([, ids]) => ids.has(id)).map(([port]) => port)
  }

  private trackStopLive(id: DeviceId, live: Live): Promise<void> {
    if (live.idle) {
      clearTimeout(live.idle)
      live.idle = null
    }
    if (live.wanted) {
      clearTimeout(live.wanted)
      live.wanted = null
    }
    const previous = this.stoppingLive.get(id)
    const stopCurrent = live.driver
      .stop()
      .catch((error: unknown) => this.deps.log(`Cannot stop a stream: ${String(error)}`))
    const pending = (
      previous ? Promise.all([previous, stopCurrent]).then(() => undefined) : stopCurrent
    ).finally(() => {
      if (this.stoppingLive.get(id) === pending) this.stoppingLive.delete(id)
    })
    this.stoppingLive.set(id, pending)
    return pending
  }

  private async stopLive(id: DeviceId): Promise<void> {
    this.bumpLiveGeneration(id)
    this.ensuring.delete(id)
    const live = this.live.get(id)
    if (!live) {
      await this.stoppingLive.get(id)
      return
    }
    this.live.delete(id)
    await this.trackStopLive(id, live)
    if (this.live.has(id)) return
    for (const port of this.portsOf(id)) {
      this.deps.emit(port, { type: 'device.stream', deviceId: id, state: 'stopped' })
    }
  }
}

function providerOf(device: FoundDevice): DiscoveryProvider {
  if (device.platform === 'android') return 'android'
  return device.kind === 'physical' ? 'physicalIos' : 'simulators'
}

function order(device: DeviceInfo): number {
  const platform = device.platform === 'ios' ? 0 : 2
  return platform + (device.kind === 'physical' ? 0 : 1)
}
