import type { IconSvgElement } from '@hugeicons/react'
import { ComputerPhoneSyncIcon, SmartPhone01Icon, Tablet01Icon } from '@hugeicons/core-free-icons'
import type { TFunction } from 'i18next'
import type { DeviceInfo } from '@shared/device-host'
import { moveDevice, openDevice, type DeviceStream } from '@renderer/stores/devices'

/** A device's mark: one for simulators and emulators, the device's form for a physical one. */
export function markOf(device: DeviceInfo): IconSvgElement {
  if (device.kind !== 'physical') return ComputerPhoneSyncIcon
  return /ipad|tablet|tab\b/i.test(`${device.name} ${device.model ?? ''}`)
    ? Tablet01Icon
    : SmartPhone01Icon
}

export function systemOf(device: DeviceInfo): string {
  const os = device.platform === 'ios' ? 'iOS' : 'Android'
  return device.osVersion ? os + ' ' + device.osVersion : os
}

/** What becomes of the device itself once the session disconnects it. */
export function disconnectHint(t: TFunction<'devices'>, device: DeviceInfo): string {
  if (device.bootedByHost && !device.desktop) return t('more.disconnectShutsDown')
  return device.kind === 'physical'
    ? t('more.disconnectStaysConnected')
    : t('more.disconnectStaysOn')
}

export function isRunning(device: DeviceInfo): boolean {
  return device.problems.length === 0 && (device.state === 'booted' || device.state === 'connected')
}

/** The status after a phone's name and OS in its tooltip. */
export function statusOf(
  t: TFunction<'devices'>,
  device: DeviceInfo,
  stream: DeviceStream | undefined,
  opening: boolean,
): string | null {
  if (device.problems.length > 0) return t('state.notReady')
  if (device.state === 'booting' || opening) return t('state.starting')
  if (device.state === 'shutdown') return t('state.shutdown')
  if (device.state === 'unavailable') return t('state.unavailable')
  if (stream?.state !== 'stopped' && stream?.state !== 'error') return null
  return stream.drawn ? t('state.lost') : t('state.error')
}

/** The action available on a device outside the current session. */
export function rowOf(device: DeviceInfo): {
  state: 'shutdown' | 'unavailable' | 'plugIn' | 'notAllowed' | 'elsewhere' | 'running' | null
  act: (sessionId: string) => Promise<void>
} {
  if (device.sessionId !== null) {
    return { state: 'elsewhere', act: (sessionId) => moveDevice(sessionId, device.id) }
  }
  const state = device.problems.includes('usb-required')
    ? 'plugIn'
    : device.problems.includes('usb-debugging-unauthorized')
      ? 'notAllowed'
      : device.state === 'shutdown' || device.state === 'unavailable'
        ? device.state
        : device.state === 'booted'
          ? 'running'
          : null
  return { state, act: (sessionId) => openDevice(sessionId, device.id) }
}
