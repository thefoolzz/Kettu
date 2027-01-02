import { useEffect } from 'react'
import { create } from 'zustand'
import type {
  DeviceButton,
  DeviceEnvironment,
  DeviceEvent,
  DeviceInfo,
  DeviceOperator,
} from '@shared/device-host'
import { DESKTOP_DEVICES } from '@shared/device-host'
import { isExternalStarter } from '@shared/external-mcp'
import {
  beginSessionDeviceMove,
  beginSessionDeviceOpen,
  completeSessionDeviceOpen,
  finishSessionDeviceOpen,
  selectSessionDevice,
  type DeviceStreamSnapshot,
} from '@shared/device-pane-state'
import { toast } from '@renderer/components/ui/toast'
import { isNarrowWindow } from '@renderer/features/shell/narrow'
import { errorMessage } from '@renderer/lib/host'
import { i18n } from '@renderer/lib/i18n'
import { isWeb } from '@renderer/lib/platform'
import { ownTab } from '@renderer/lib/window-role'
import { isSummaryBotWorkReadOnly } from '@renderer/stores/bots'
import { pluginNameOf } from '@renderer/stores/plugin-names'
import { useProjectsStore } from '@renderer/stores/projects'
import { hostOfSession, useSessionsStore } from '@renderer/stores/sessions'
import { isSurfaceKind } from '@renderer/stores/surface-tabs'
import { awayTabs } from '@renderer/stores/tab-windows'
import {
  addSideTab,
  closeSidePanel,
  isNewSessionPanel,
  newSessionPanelHost,
  sessionsShown,
  shownPanel,
  showPanelSidePane,
  toggleSidePane,
  useViewStore,
} from '@renderer/stores/view'

interface DevicesStore {
  environment: DeviceEnvironment | null
  /** Every device of this computer, as the device host last listed them. */
  devices: DeviceInfo[]
  loaded: boolean
  error: string | null
  /** The device each session's pane shows. */
  selected: Record<string, string>
  /** Monotonic selection version per session so late boots cannot steal focus. */
  selectionVersion: Record<string, number>
  /** Sessions whose agent opened a device while the panel showed another pane. */
  unseen: Record<string, true>
  /** A device the pane is opening, booting it first when it is off. */
  opening: Record<string, string>
  /** Ownership token for each session's active `opening` entry. */
  openingToken: Record<string, number>
  /** How the stream of each device a pane shows is doing, as its screen last heard. */
  streams: Record<string, DeviceStream>
  /** The device whose screen is being recorded, and since when. */
  recording: { deviceId: string; since: number } | null
}

export type DeviceStream = DeviceStreamSnapshot

export const useDevicesStore = create<DevicesStore>()(() => ({
  environment: null,
  devices: [],
  loaded: false,
  error: null,
  selected: {},
  selectionVersion: {},
  unseen: {},
  opening: {},
  openingToken: {},
  streams: {},
  recording: null,
}))

/** Why the host refused: its own words, the room limit, or the holding session's details. */
function refusal(error: unknown): string {
  const data = (error as { data?: { limit?: unknown; sessionId?: unknown } } | null)?.data
  if (typeof data?.limit === 'number') {
    return i18n.t('devices:add.full', { count: data.limit })
  }
  if (typeof data?.sessionId === 'string' && data.sessionId.length > 0) {
    const holderId = data.sessionId
    const summary = useSessionsStore.getState().byId[holderId]
    const statusKey = summary
      ? summary.archivedAt !== null
        ? 'archived'
        : summary.status
      : isExternalStarter(holderId)
        ? 'external'
        : 'unknown'
    const title = summary
      ? summary.title?.trim() || i18n.t('devices:row.holderUntitled')
      : isExternalStarter(holderId)
        ? i18n.t('devices:row.holderExternal')
        : (pluginNameOf(holderId, null) ?? i18n.t('devices:row.holderUnknown'))
    return i18n.t('devices:row.holderBusy', {
      title,
      status: i18n.t(`devices:row.holderStatus.${statusKey}`),
      id: holderId,
    })
  }
  return errorMessage(error)
}

// Number of mounted views needing live device list updates in this window.
let pollConsumers = 0
let desktopConsumers = 0
let hostPolling: 'list' | 'desktop' | null = null

function isWebPageVisible(): boolean {
  return !isWeb || typeof document === 'undefined' || document.visibilityState === 'visible'
}

function syncHostPolling(active: boolean, force = false): void {
  const mode = !active ? null : desktopConsumers > 0 ? 'desktop' : 'list'
  if (!force && mode === hostPolling) return
  hostPolling = mode
  const method = active ? 'devices.watchList' : 'devices.unwatchList'
  // Ignore unknown_method from older remote hosts that predate devices.watchList.
  void window.kettu.devices
    .request(method, mode === 'desktop' ? { sessionId: DESKTOP_DEVICES } : {})
    .catch(() => undefined)
}

/** Retains on-demand device list polling while a device list view is visible. */
export function retainDevicePolling(desktop = false): () => void {
  let released = false
  pollConsumers += 1
  if (desktop && !isWeb) desktopConsumers += 1
  if (isWebPageVisible()) {
    syncHostPolling(true)
    void loadDevices()
  }
  return () => {
    if (released) return
    released = true
    pollConsumers -= 1
    if (desktop && !isWeb) desktopConsumers -= 1
    syncHostPolling(pollConsumers > 0 && isWebPageVisible())
  }
}

/** Declares that the mounted component needs periodic device list updates while active. */
export function useDevicePolling(desktop: boolean): void {
  useEffect(() => retainDevicePolling(desktop), [desktop])
}

/** Lists the devices and what this computer can run, once the pane or the toggle needs them. */
export async function loadDevices(): Promise<void> {
  try {
    const [environment, devices] = await Promise.all([
      window.kettu.devices.request('devices.environment', {}),
      window.kettu.devices.request('devices.list', {}),
    ])
    useDevicesStore.setState({ environment, devices, loaded: true, error: null })
  } catch (error) {
    useDevicesStore.setState({ loaded: true, error: errorMessage(error) })
  }
}

export function inDevicePane(device: DeviceInfo, panel: string, readOnly = false): boolean {
  return device.sessionId === panel || (!readOnly && !isWeb && !!device.desktop)
}

/** Shared virtual phones and the session's own devices in inventory order. */
export function devicesOf(devices: DeviceInfo[], panel: string, readOnly = false): DeviceInfo[] {
  return devices.filter((device) => inDevicePane(device, panel, readOnly))
}

/** Pop-out windows belong to a session even when the desktop owns the device. */
export function deviceOwner(device: DeviceInfo, panel: string): string {
  return device.desktop ? DESKTOP_DEVICES : panel
}

function openOwner(panel: string, id: string): string {
  if (isWeb) return panel
  const device = useDevicesStore.getState().devices.find((item) => item.id === id)
  return id.startsWith('avd:') || (device && device.kind !== 'physical') ? DESKTOP_DEVICES : panel
}

/** A shared phone can be selected in several grids. Each keeps its remaining screens in place. */
export function leaveAwayDevices(): void {
  const { devices, selected } = useDevicesStore.getState()
  const away = new Set(awayTabs('devices'))
  if (!away.size) return
  for (const [panel, id] of Object.entries(selected)) {
    if (!away.has(id)) continue
    const readOnly = isSummaryBotWorkReadOnly(useSessionsStore.getState().byId[panel])
    const next = devices.find(
      (device) => inDevicePane(device, panel, readOnly) && !away.has(device.id),
    )
    if (next) selectDevice(panel, next.id)
  }
}

export async function openDevice(sessionId: string, deviceId: string): Promise<void> {
  let startVersion = 0
  let token = 0
  useDevicesStore.setState((s) => {
    const started = beginSessionDeviceOpen(s, sessionId, deviceId)
    startVersion = started.startVersion
    token = started.token
    const existingStream = s.streams[deviceId]
    let streams = s.streams
    if (existingStream && existingStream.state !== 'live') {
      streams = { ...s.streams }
      delete streams[deviceId]
    }
    return {
      ...started.patch,
      streams,
      error: null,
    }
  })
  try {
    const info = await window.kettu.devices.request('devices.open', {
      deviceId,
      sessionId: openOwner(sessionId, deviceId),
    })
    useDevicesStore.setState((s) =>
      completeSessionDeviceOpen(s, sessionId, deviceId, info, startVersion),
    )
  } catch (error) {
    // The user closed it themselves while it booted.
    if ((error as { data?: { reason?: unknown } } | null)?.data?.reason === 'closed') return
    toast(refusal(error))
  } finally {
    useDevicesStore.setState((s) => finishSessionDeviceOpen(s, sessionId, token) ?? s)
  }
}

export async function closeDevice(
  sessionId: string,
  deviceId: string,
  shutdown = false,
): Promise<void> {
  try {
    await window.kettu.devices.request('devices.close', { deviceId, sessionId, shutdown })
  } catch (error) {
    toast(errorMessage(error))
  }
}

/** Takes a device another session holds into this one. */
export async function moveDevice(sessionId: string, deviceId: string): Promise<void> {
  let startVersion = 0
  useDevicesStore.setState((s) => {
    const started = beginSessionDeviceMove(s, sessionId)
    startVersion = started.startVersion
    return started.patch
  })
  try {
    const info = await window.kettu.devices.request('devices.move', {
      deviceId,
      sessionId: openOwner(sessionId, deviceId),
    })
    useDevicesStore.setState((s) =>
      completeSessionDeviceOpen(s, sessionId, deviceId, info, startVersion),
    )
  } catch (error) {
    toast(refusal(error))
  }
}

/** Take over or Hand back a device a turn uses, from the session's pane or its composer's label. */
export function controlDevice(
  method: 'devices.takeOver' | 'devices.handBack',
  deviceId: string,
  sessionId: string,
): void {
  void window.kettu.devices
    .request(method, { deviceId, sessionId })
    .catch((error: unknown) => toast(errorMessage(error)))
}

/** Presses a hardware button of the device. */
export function pressDeviceButton(sessionId: string, deviceId: string, button: DeviceButton): void {
  void window.kettu.devices
    .request('devices.input', { deviceId, sessionId, input: { type: 'button', button } })
    .catch((error: unknown) => toast(errorMessage(error)))
}

/** Shuts a simulator or emulator down; its tab stays, to start it again. */
export async function shutDownDevice(sessionId: string, deviceId: string): Promise<void> {
  try {
    await window.kettu.devices.request('devices.shutdown', { deviceId, sessionId })
  } catch (error) {
    toast(errorMessage(error))
  }
}

export function setDeviceStream(deviceId: string, stream: DeviceStream | null): void {
  useDevicesStore.setState((s) => {
    const streams = { ...s.streams }
    if (stream) streams[deviceId] = stream
    else delete streams[deviceId]
    return { streams }
  })
}

export function selectDevice(sessionId: string, deviceId: string): void {
  useDevicesStore.setState((s) => selectSessionDevice(s, sessionId, deviceId))
}

export function seenDevices(sessionId: string): void {
  useDevicesStore.setState((s) => {
    if (!s.unseen[sessionId]) return s
    const unseen = { ...s.unseen }
    delete unseen[sessionId]
    return { unseen }
  })
}

type DeviceListener = (event: DeviceEvent) => void
const deviceListeners = new Map<string | null, Set<DeviceListener>>()
let stopDeviceEvents: (() => void) | null = null

// Cross the desktop bridge or decode a web frame once, regardless of how many screens are open.
function dispatchDeviceEvent(event: DeviceEvent): void {
  const id = 'deviceId' in event && event.type !== 'device.opened' ? event.deviceId : null
  const listeners = deviceListeners.get(id)
  if (!listeners) return
  for (const listener of listeners) {
    try {
      listener(event)
    } catch (error) {
      console.error('A device event listener failed', error)
    }
  }
}

/** Listen for one screen's events, or pass null for list changes, opens and host restarts. */
export function onDeviceEvent(deviceId: string | null, listener: DeviceListener): () => void {
  stopDeviceEvents ??= window.kettu.devices.onEvent(dispatchDeviceEvent)
  const listeners = deviceListeners.get(deviceId) ?? new Set<DeviceListener>()
  listeners.add(listener)
  deviceListeners.set(deviceId, listeners)
  return () => {
    if (!listeners.delete(listener) || listeners.size > 0) return
    deviceListeners.delete(deviceId)
    if (deviceListeners.size === 0) {
      stopDeviceEvents?.()
      stopDeviceEvents = null
    }
  }
}

/**
 * Follows the device list the host sends. A device an agent opens shows in its session's panel
 * when that panel shows nothing else; one showing another pane keeps it, and the toggle gets a dot.
 */
export function initDevices(): void {
  // Carry a visible grid between local conversations when the next side panel is free.
  // A closed panel stays closed and the device host keeps the phones running either way.
  if (!isWeb && !ownTab()) {
    useViewStore.subscribe((view, previous) => {
      if (
        view.layout === previous.layout ||
        !sessionsShown(previous.main) ||
        !sessionsShown(view.main)
      )
        return
      const { devices, selected } = useDevicesStore.getState()
      if (!devices.some((device) => device.kind !== 'physical') || isNarrowWindow()) return
      const projects = useProjectsStore.getState().projects
      const from = shownPanel(previous, projects)
      if (!from || previous.sidePane[from] !== 'devices') return
      const to = shownPanel(view, projects)
      if (!to || to === from || (view.sidePane[to] && view.sidePane[to] !== 'devices')) return
      if (isNewSessionPanel(to)) {
        if (newSessionPanelHost(to) !== null) return
      } else {
        const session = useSessionsStore.getState().byId[to]
        if (!session || hostOfSession(session) !== null || isSummaryBotWorkReadOnly(session)) return
      }
      const active = selected[from]
      if (active && devices.some((device) => device.id === active && device.desktop)) {
        selectDevice(to, active)
      }
      if (view.sidePane[from] === 'devices') closeSidePanel(from)
      if (!view.sidePane[to]) toggleSidePane(to, 'devices', true)
    })
  }
  // From main, so a window that never opened the pane still hears it; a web page hears it from
  // the device host itself.
  const opened = ({ sessionId, deviceId }: { sessionId: string; deviceId: string }): void => {
    // The window of a tab stays on that tab, and a device in one of its own shows there.
    if (ownTab() || !useSessionsStore.getState().byId[sessionId]) return
    void loadDevices()
    if (awayTabs('devices').includes(deviceId)) return
    selectDevice(sessionId, deviceId)
    addSideTab(sessionId, 'devices')
    const view = useViewStore.getState()
    const shown = view.sidePane[sessionId]
    const folded = !isWeb && view.sideLast[sessionId] === 'devices'
    if ((shown === undefined && !folded) || shown === 'surfaces') {
      showPanelSidePane(sessionId, 'devices')
    } else if (shown !== 'devices' && !isSurfaceKind(shown)) {
      // A terminal or a page showing has the device's tab beside its own in the row.
      useDevicesStore.setState((s) => ({ unseen: { ...s.unseen, [sessionId]: true } }))
    }
  }
  window.kettu.devices.onOpened(opened)
  const refreshAfterReconnect = (): void => {
    if (pollConsumers > 0) {
      if (isWebPageVisible()) {
        syncHostPolling(true, true)
        void loadDevices()
      } else {
        hostPolling = null
      }
      return
    }
    if (
      useDevicesStore
        .getState()
        .devices.some((device) => device.desktop || device.sessionId !== null)
    ) {
      void loadDevices()
    }
  }
  onDeviceEvent(null, (event) => {
    if (event.type === 'devices.changed') {
      useDevicesStore.setState({ devices: event.devices, loaded: true })
    }
    if (event.type === 'device.opened' && isWeb) opened(event)
    if (event.type === 'devices.restarted') refreshAfterReconnect()
  })
  window.kettu.devices.onConnection((state) => {
    if (state !== 'connected') return
    refreshAfterReconnect()
  })
  if (isWeb && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (pollConsumers === 0) return
      if (document.visibilityState === 'visible') {
        syncHostPolling(true)
        void loadDevices()
      } else {
        syncHostPolling(false)
      }
    })
  }
}

/**
 * The device the status line names: the one the user holds first, then the one the agent acts on,
 * then any device the turn uses; null when none is used.
 */
export function deviceInUse(
  devices: DeviceInfo[],
  sessionId: string,
  kind?: DeviceInfo['kind'],
): (DeviceInfo & { operator: DeviceOperator }) | null {
  let found: (DeviceInfo & { operator: DeviceOperator }) | null = null
  const rank = (operator: DeviceOperator): number =>
    operator.control.kind === 'you'
      ? 2
      : operator.control.kind === 'agent' && operator.control.acting
        ? 1
        : 0
  for (const device of devices) {
    const operator = device.operator
    if (!operator || device.sessionId !== sessionId || (kind && device.kind !== kind)) continue
    if (!found || rank(operator) > rank(found.operator)) found = { ...device, operator }
  }
  return found
}
