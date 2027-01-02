import type { Platform } from './platform'
import { PLUGIN_PATH_SETTING_CHARS } from './plugin-settings'

/** Local to the hosts. The device host rechecks the saved target before using the SDK. */
export interface AndroidSdkChoice {
  path: string
  real: string
}

export function readAndroidSdk(value: unknown, platform: Platform): AndroidSdkChoice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { path, real } = value as Partial<AndroidSdkChoice>
  const absolute = platform === 'win32' ? /^[A-Za-z]:[\\/]/ : /^\/(?!\/)/
  const local = (folder: unknown): folder is string =>
    typeof folder === 'string' &&
    folder.length <= PLUGIN_PATH_SETTING_CHARS &&
    absolute.test(folder) &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f]/.test(folder)
  if (!local(path) || !local(real)) return null
  // agent-device adds the tool folders beneath the real SDK root to PATH.
  if (real.includes(platform === 'win32' ? ';' : ':')) return null
  return { path, real }
}
