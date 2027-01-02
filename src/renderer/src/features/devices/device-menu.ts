import { createContext, useContext } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import {
  ArrowTurnBackwardIcon,
  DashboardSquare01Icon,
  Home01Icon,
  RotateClockwiseIcon,
  SquareLock02Icon,
  VolumeHighIcon,
  VolumeLowIcon,
} from '@hugeicons/core-free-icons'
import type { DeviceButton, DeviceInfo } from '@shared/device-host'
import { slotShows } from '@shared/plugin-slots'
import type { PluginEntry } from '@renderer/features/slots/entry'
import { isRunning } from './device-marks'

interface ExtensionActions {
  entries: readonly PluginEntry[]
  show: (entry: PluginEntry, target?: DeviceInfo | 'add') => void
}

export const DeviceExtensionContext = createContext<ExtensionActions | null>(null)

/** The same plugin actions are available in the tile's menu and the device window's title row. */
export function useDeviceMenuExtensions(device: DeviceInfo) {
  const actions = useContext(DeviceExtensionContext)
  if (device.platform !== 'android' || !actions) return []
  return actions.entries
    .filter((entry) => slotShows(entry.source.decl, { at: 'device' }))
    .map((entry) => ({
      key: entry.key,
      label: entry.label,
      icon: entry.icon,
      disabled: !device.leaseId || !isRunning(device),
      onSelect: () => actions.show(entry, device),
    }))
}

// The hardware buttons in groups: navigation, volume, then turning the device.
const BUTTONS: {
  button: DeviceButton
  platforms: DeviceInfo['platform'][]
  icon: IconSvgElement
}[][] = [
  [
    { button: 'back', platforms: ['android'], icon: ArrowTurnBackwardIcon },
    { button: 'home', platforms: ['ios', 'android'], icon: Home01Icon },
    { button: 'recents', platforms: ['android'], icon: DashboardSquare01Icon },
    { button: 'lock', platforms: ['ios', 'android'], icon: SquareLock02Icon },
  ],
  [
    { button: 'volumeDown', platforms: ['ios', 'android'], icon: VolumeLowIcon },
    { button: 'volumeUp', platforms: ['ios', 'android'], icon: VolumeHighIcon },
  ],
  [{ button: 'rotate', platforms: ['ios', 'android'], icon: RotateClockwiseIcon }],
]

export function deviceButtons(platform: DeviceInfo['platform']) {
  return BUTTONS.map((group) => group.filter((entry) => entry.platforms.includes(platform)))
}
