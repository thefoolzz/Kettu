import { readAndroidSdk, type AndroidSdkChoice } from '@shared/host-control'
import { samePath } from '../paths'
import { wholePath, type SettingTargets } from './setting-targets'
import type { PluginsFile } from './store'

export interface DeviceManagerState {
  available: boolean
  androidSdk: AndroidSdkChoice | null
}

/** Only a folder the user saved may supply executables. A manifest default cannot. */
export function deviceManagerState(
  plugins: PluginsFile['plugins'],
  targets?: SettingTargets,
): DeviceManagerState {
  let available = false
  let androidSdk: AndroidSdkChoice | null = null
  for (const record of Object.values(plugins)) {
    const { script, slots, settings, permissions } = record.contents
    if (!record.enabled || !script || !permissions.includes('devices.control')) continue
    if (!slots?.some((entry) => entry.slot === 'devices.action')) continue
    available = true
    if (!targets || !permissions.includes('process.run')) continue
    const value = record.values.androidSdk
    if (typeof value !== 'string' || !value) continue
    if (!settings.some(({ key, type }) => key === 'androidSdk' && type === 'folder')) continue
    const choice = readAndroidSdk(
      { path: wholePath(value, targets.homeDir), real: record.chosen?.androidSdk },
      targets.platform,
    )
    if (!choice) continue
    // Conflicting choices fall back to automatic discovery regardless of installation order.
    if (androidSdk && !samePath(androidSdk.real, choice.real, targets.platform)) {
      return { available, androidSdk: null }
    }
    androidSdk = choice
  }
  return { available, androidSdk }
}
