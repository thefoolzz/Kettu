import { DESKTOP_DEVICES, SESSION_DEVICE_LIMIT, type DeviceId } from '@shared/device-host'
import { isExternalStarter } from '@shared/external-mcp'
import { pluginOfCaller } from '@shared/plugin-caller'

export interface DeviceLease {
  sessionId: string
  /** A restart invalidates actions from an earlier device view. */
  leaseId: string
  avdName?: string
  missingSince?: number
  /** A reboot can briefly remove a running emulator from adb's list. */
  rebooting?: DeviceId
}

// Plugin preparation boots and external MCP connections have their own cleanup lifetimes.
export function isLocalConversation(sessionId: string): boolean {
  return (
    sessionId !== DESKTOP_DEVICES && !isExternalStarter(sessionId) && !pluginOfCaller(sessionId)
  )
}

export function readDeviceLeases(text: string, desktop: boolean) {
  const saved = JSON.parse(text) as {
    desktop?: unknown[]
    leases?: Record<string, unknown>
    booted?: Record<string, unknown>
    avdNames?: Record<string, unknown>
  }
  const booted = new Map<DeviceId, DeviceId>()
  for (const [id, down] of Object.entries(saved.booted ?? {})) {
    if (id.length <= 256 && typeof down === 'string' && down.length <= 256) booted.set(id, down)
  }

  const owners = new Map(Object.entries(saved.leases ?? {}))
  if (desktop && Array.isArray(saved.desktop)) {
    for (const id of saved.desktop) if (typeof id === 'string') owners.set(id, DESKTOP_DEVICES)
  }
  const leases: Array<{ id: DeviceId; sessionId: string; avdName?: string }> = []
  let local = 0
  let upgraded = false
  for (const [id, sessionId] of owners) {
    if (id.length > 256 || typeof sessionId !== 'string' || sessionId.length > 256) continue
    // Older builds stored local virtual devices by conversation. A USB or wireless phone
    // must never acquire desktop access as a side effect of restoring an old session.
    const virtual = /^(?:avd:|android:emulator-\d+$|ios-sim:)/.test(id)
    const eligible = desktop && virtual && local < SESSION_DEVICE_LIMIT
    if (sessionId === DESKTOP_DEVICES && !eligible) continue
    const upgrade = eligible && saved.desktop === undefined && isLocalConversation(sessionId)
    if (upgrade) upgraded = true
    if (upgrade || sessionId === DESKTOP_DEVICES) local++
    const down = booted.get(id)
    const name = down?.startsWith('avd:') ? down.slice('avd:'.length) : saved.avdNames?.[id]
    leases.push({
      id,
      sessionId: upgrade ? DESKTOP_DEVICES : sessionId,
      avdName: typeof name === 'string' && name.length <= 256 ? name : undefined,
    })
  }
  return { leases, booted, upgraded }
}

export function encodeDeviceLeases(
  leases: [DeviceId, DeviceLease][],
  booted: ReadonlyMap<DeviceId, DeviceId>,
): string {
  return JSON.stringify({
    desktop: leases.filter(([, lease]) => lease.sessionId === DESKTOP_DEVICES).map(([id]) => id),
    leases: Object.fromEntries(
      leases
        .filter(([, lease]) => lease.sessionId !== DESKTOP_DEVICES)
        .map(([id, lease]) => [id, lease.sessionId]),
    ),
    avdNames: Object.fromEntries(leases.map(([id, lease]) => [id, lease.avdName])),
    booted: Object.fromEntries(booted),
  })
}
