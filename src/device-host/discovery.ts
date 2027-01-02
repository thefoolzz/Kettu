// Finding the tools and the devices: Xcode's `simctl` and `devicectl` on macOS, the Android SDK's
// `adb` and `emulator` anywhere.

import { execFile } from 'node:child_process'
import { access, readlink, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  deleteEnv,
  findCommand,
  getEnv,
  isExecutableFile,
  type Env,
} from '../agent-host/find-command'
import { canonicalizePath, isInside } from '../agent-host/paths'
import { chosenFolder } from '../agent-host/plugin-runtime/chosen-place'
import type { DeviceKind, DevicePlatform, DeviceProblem, DeviceState } from '@shared/device-host'
import type { AndroidSdkChoice } from '@shared/host-control'
import type { Platform } from '@shared/platform'
import { prepareAdbServer } from './adb-server'

export interface Tools {
  xcrun: string | null
  adb: string | null
  emulator: string | null
}

/** A device as a tool lists it, before the host adds who holds it. */
export interface FoundDevice {
  id: string
  platform: DevicePlatform
  kind: DeviceKind
  name: string
  osVersion: string | null
  model: string | null
  state: DeviceState
  connection: 'usb' | 'network' | null
  problems: DeviceProblem[]
  /** The UDID or adb serial the tools take; an AVD's name while it is not running. */
  target: string
  /** A new adb connection can reuse an address or serial between polls. */
  transportId?: string
  /** The exact AVD name of a running emulator, before formatting it for display. */
  avdName?: string
}

const LIST_TIMEOUT_MS = 15_000

export function run(
  file: string,
  args: string[],
  env: Env,
  timeout = LIST_TIMEOUT_MS,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { env, timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) reject(Object.assign(error, { stderr: String(stderr) }))
        else resolve(String(stdout))
      },
    )
  })
}

// Keep an explicit choice separate from shell defaults without adding a variable to child processes.
const selectedSdk = Symbol('selected Android SDK')
type DeviceEnv = Env & { [selectedSdk]?: string }

export async function androidSdkEnvironment(
  base: Env,
  choice: AndroidSdkChoice,
  platform: Platform,
): Promise<Env> {
  const folder = await chosenFolder(
    'androidSdk',
    { ...choice, type: 'folder' },
    os.homedir(),
    platform,
  ).catch(() => null)
  if (!folder) return base
  const env: DeviceEnv = { ...base, [selectedSdk]: folder.root }
  for (const key of ['ANDROID_HOME', 'ANDROID_SDK_ROOT']) {
    deleteEnv(env, key, platform)
    env[key] = folder.root
  }
  return env
}

/** The SDK folders Android Studio, the command-line tools and Homebrew install to. */
function sdkCandidates(env: Env, platform: Platform): string[] {
  const home = os.homedir()
  const fromEnv = ['ANDROID_HOME', 'ANDROID_SDK_ROOT']
    .map((name) => getEnv(env, name, platform))
    .filter((value): value is string => !!value)
  if (platform === 'darwin') {
    return [
      ...fromEnv,
      path.join(home, 'Library/Android/sdk'),
      '/opt/homebrew/share/android-commandlinetools',
      '/usr/local/share/android-commandlinetools',
    ]
  }
  if (platform === 'win32') {
    const local = getEnv(env, 'LOCALAPPDATA', platform)
    return [...fromEnv, ...(local ? [path.win32.join(local, 'Android', 'Sdk')] : [])]
  }
  return [...fromEnv, path.join(home, 'Android/Sdk'), path.join(home, 'Android/sdk')]
}

export async function findTools(
  env: Env,
  platform: Platform,
  previous?: Tools | null,
): Promise<Tools> {
  // Android tools can be installed from the devices pane. Keep the costlier Xcode probe cached.
  const xcrun = previous ? previous.xcrun : platform === 'darwin' ? await hasXcode(env) : null
  return { xcrun, ...(await findAndroid(env, platform)) }
}

async function findAndroid(
  env: DeviceEnv,
  platform: Platform,
): Promise<Pick<Tools, 'adb' | 'emulator'>> {
  const isExecutable = (file: string): Promise<boolean> => isExecutableFile(file, platform)
  const chosen = env[selectedSdk]
  const roots = chosen ? [chosen] : sdkCandidates(env, platform)
  const find = async (folder: string, command: string): Promise<string | null> => {
    const exe = platform === 'win32' ? command + '.exe' : command
    for (const root of roots) {
      const file = path.join(root, folder, exe)
      if (chosen) {
        const target = await canonicalizePath(file, platform, realpath).catch(() => null)
        if (!target || !isInside(target, chosen, platform)) return null
      }
      if (await isExecutable(file)) return file
    }
    return chosen ? null : findCommand(command, { platform, env, isExecutable })
  }
  const adb = await find('platform-tools', 'adb')
  const emulator = await find('emulator', 'emulator')
  return { adb, emulator }
}

/**
 * 主机上是否可能有设备工具：Android SDK 的 adb 或 emulator，或 macOS 上选中的 Xcode 里的 simctl。
 * 只查文件、不运行任何程序：没装开发者工具的 Mac 上运行 xcrun 会弹出安装提示，所以按 xcrun
 * 的查找顺序（DEVELOPER_DIR、xcode-select 的链接、默认的 Xcode.app）读文件。拿不准时宁可算有。
 */
export async function hasDeviceTools(env: Env, platform: Platform): Promise<boolean> {
  if (platform === 'darwin' && (await hasSelectedSimctl(env))) return true
  const { adb, emulator } = await findAndroid(env, platform)
  return adb !== null || emulator !== null
}

const XCODE_SELECT_LINK = '/var/db/xcode_select_link'
const DEFAULT_DEVELOPER_DIR = '/Applications/Xcode.app/Contents/Developer'
const XCRUN_PATH = '/usr/bin/xcrun'
const XCODEBUILD_PATH = '/usr/bin/xcodebuild'

export interface XcodeProbeDeps {
  hasSelectedSimctl?: (env: Env) => Promise<boolean>
  access?: (file: string) => Promise<void>
  run?: (file: string, args: string[], env: Env, timeout?: number) => Promise<string>
}

export async function hasSelectedSimctl(env: Env): Promise<boolean> {
  const given = env.DEVELOPER_DIR
  const selected =
    given !== undefined && given !== ''
      ? given.endsWith('.app')
        ? path.join(given, 'Contents/Developer')
        : given
      : await readlink(XCODE_SELECT_LINK).catch(() => DEFAULT_DEVELOPER_DIR)
  return isExecutableFile(path.join(selected, 'usr/bin/simctl'), 'darwin')
}

/**
 * `xcrun` when Xcode itself is installed and its first-launch components are ready.
 * Pre-checks the selected `simctl` binary on disk and runs the non-prompting
 * `xcodebuild -checkFirstLaunchStatus` (exits 0 when ready, 69 when components or license
 * acceptance are missing) before invoking `xcrun simctl help`, so probing never triggers
 * `xcodebuild -runFirstLaunch` or administrator authentication dialogs.
 */
export async function hasXcode(env: Env, deps: XcodeProbeDeps = {}): Promise<string | null> {
  const checkSimctl = deps.hasSelectedSimctl ?? hasSelectedSimctl
  const checkAccess = deps.access ?? ((file: string) => access(file))
  const runCommand = deps.run ?? run
  try {
    if (!(await checkSimctl(env))) return null
    await checkAccess(XCRUN_PATH)
    await checkAccess(XCODEBUILD_PATH)
    await runCommand(XCODEBUILD_PATH, ['-checkFirstLaunchStatus'], env, 10_000)
    await runCommand(XCRUN_PATH, ['simctl', 'help'], env, 10_000)
    return XCRUN_PATH
  } catch {
    return null
  }
}

interface SimctlDevice {
  udid: string
  name: string
  state: string
  isAvailable?: boolean
  deviceTypeIdentifier?: string
}

const IOS_RUNTIME = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-(\d+)-(\d+)(?:-(\d+))?$/

export function parseSimctl(json: string): FoundDevice[] {
  const parsed = JSON.parse(json) as { devices?: Record<string, SimctlDevice[]> }
  const found: FoundDevice[] = []
  for (const [runtime, devices] of Object.entries(parsed.devices ?? {})) {
    const match = IOS_RUNTIME.exec(runtime)
    if (!match) continue
    const osVersion = [match[1], match[2], match[3]].filter(Boolean).join('.')
    for (const device of devices) {
      if (device.isAvailable === false) continue
      const state: DeviceState =
        device.state === 'Booted' ? 'booted' : device.state === 'Booting' ? 'booting' : 'shutdown'
      found.push({
        id: `ios-sim:${device.udid}`,
        platform: 'ios',
        kind: 'simulator',
        name: device.name,
        osVersion,
        model: device.deviceTypeIdentifier?.split('.').pop()?.replace(/-/g, ' ') ?? null,
        state,
        connection: null,
        problems: [],
        target: device.udid,
      })
    }
  }
  return found
}

export async function listSimulators(xcrun: string, env: Env): Promise<FoundDevice[]> {
  return parseSimctl(await run(xcrun, ['simctl', 'list', '-j', 'devices', 'available'], env))
}

interface DevicectlDevice {
  identifier?: string
  connectionProperties?: { transportType?: string; pairingState?: string; tunnelState?: string }
  deviceProperties?: {
    name?: string
    osVersionNumber?: string
    developerModeStatus?: string
    ddiServicesAvailable?: boolean
    bootState?: string
  }
  hardwareProperties?: {
    udid?: string
    reality?: string
    platform?: string
    marketingName?: string
    productType?: string
  }
}

export function parseDevicectl(json: string): FoundDevice[] {
  const parsed = JSON.parse(json) as { result?: { devices?: DevicectlDevice[] } }
  const found: FoundDevice[] = []
  for (const device of parsed.result?.devices ?? []) {
    const hardware = device.hardwareProperties ?? {}
    if (
      hardware.reality !== 'physical' ||
      (hardware.platform !== 'iOS' && hardware.platform !== 'iPadOS') ||
      !hardware.udid
    ) {
      continue
    }
    const connection = device.connectionProperties ?? {}
    const properties = device.deviceProperties ?? {}
    const problems: DeviceProblem[] = []
    if (connection.pairingState && connection.pairingState !== 'paired') problems.push('not-paired')
    if (properties.developerModeStatus === 'disabled') problems.push('developer-mode-off')
    if (properties.ddiServicesAvailable === false) problems.push('ddi-not-mounted')
    const transport = connection.transportType
    const usb = transport === 'wired'
    if (!usb) problems.push('usb-required')
    found.push({
      id: `ios:${hardware.udid}`,
      platform: 'ios',
      kind: 'physical',
      name: properties.name ?? hardware.marketingName ?? hardware.udid,
      osVersion: properties.osVersionNumber ?? null,
      model: hardware.marketingName ?? hardware.productType ?? null,
      state: transport ? 'connected' : 'unavailable',
      connection: usb ? 'usb' : transport ? 'network' : null,
      problems,
      target: hardware.udid,
    })
  }
  return found
}

export async function listPhysicalIos(xcrun: string, env: Env): Promise<FoundDevice[]> {
  return parseDevicectl(
    await run(xcrun, ['devicectl', 'list', 'devices', '--quiet', '--json-output', '-'], env),
  )
}

interface AdbDevice {
  serial: string
  state: string
  model: string | null
  transportId?: string
}

/** `adb devices -l`: a serial, its state and `key:value` details per line. */
export function parseAdbDevices(text: string): AdbDevice[] {
  const rows: AdbDevice[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^(\S+)\s+(device|unauthorized|offline|authorizing|connecting)\b(.*)$/.exec(line)
    if (!match) continue
    const model = /\bmodel:(\S+)/.exec(match[3]!)?.[1]?.replace(/_/g, ' ') ?? null
    const transportId = /\btransport_id:(\d+)/.exec(match[3]!)?.[1]
    rows.push({ serial: match[1]!, state: match[2]!, model, transportId })
  }
  return rows
}

export interface CachedAndroidProps {
  model: string | null
  transportId?: string
  osVersion: string | null
  avd: string | null
}

export interface ListAndroidOptions {
  run?: (file: string, args: string[], env: Env, timeout?: number) => Promise<string>
  prepareAdb?: (adb: string, env: Env) => Promise<void>
  propsCache?: Map<string, CachedAndroidProps>
  /** The installed profiles, including running ones. Only reported after both listings succeed. */
  avdsListed?(names: ReadonlySet<string>): void
}

const defaultAndroidPropsCache = new Map<string, CachedAndroidProps>()
const ANDROID_PROP_CONCURRENCY = 4

/** Clears cached per-serial Android `getprop` readings. */
export function clearAndroidPropsCache(): void {
  defaultAndroidPropsCache.clear()
}

export async function listAndroid(
  tools: Tools,
  env: Env,
  options: ListAndroidOptions = {},
): Promise<FoundDevice[]> {
  const runCommand = options.run ?? run
  const prepareAdb = options.prepareAdb ?? prepareAdbServer
  const propsCache = options.propsCache ?? defaultAndroidPropsCache
  const found: FoundDevice[] = []
  const runningAvds = new Set<string>()
  if (tools.adb) {
    const adb = tools.adb
    await prepareAdb(adb, env)
    // A failed adb probe must keep the previous listing and its live streams.
    const rows = parseAdbDevices(await runCommand(adb, ['devices', '-l'], env))

    // Drop cached props for disconnected devices or devices whose state left `device`.
    const onlineSerials = new Set<string>()
    for (const row of rows) {
      if (row.state === 'device') onlineSerials.add(row.serial)
    }
    for (const serial of [...propsCache.keys()]) {
      if (!onlineSerials.has(serial)) propsCache.delete(serial)
    }

    const toProbe = rows.filter((row) => {
      if (row.state !== 'device') return false
      const cached = propsCache.get(row.serial)
      // A different emulator or wireless phone can reuse the same port and model between polls.
      return !cached || cached.model !== row.model || cached.transportId !== row.transportId
    })

    const probed = new Map<string, { osVersion: string | null; avd: string | null }>()
    let cursor = 0
    const workers = Array.from(
      { length: Math.min(ANDROID_PROP_CONCURRENCY, toProbe.length) },
      async () => {
        while (cursor < toProbe.length) {
          const row = toProbe[cursor++]!
          const emulator = row.serial.startsWith('emulator-')
          const props = await runCommand(
            adb,
            [
              '-s',
              row.serial,
              'shell',
              'getprop ro.build.version.release; getprop ro.boot.qemu.avd_name; getprop sys.boot_completed',
            ],
            env,
            5_000,
          ).catch(() => '')
          const [release, rawAvd, booted] = props.split(/\r?\n/).map((value) => value.trim())
          const osVersion = release || null
          const avd = emulator && rawAvd ? rawAvd : null
          probed.set(row.serial, { osVersion, avd })
          // The AVD name may only become available after the first boot-time reading.
          if (avd !== null || (osVersion !== null && (!emulator || booted === '1'))) {
            propsCache.set(row.serial, {
              model: row.model,
              transportId: row.transportId,
              osVersion,
              avd,
            })
          }
        }
      },
    )
    await Promise.all(workers)

    for (const row of rows) {
      const emulator = row.serial.startsWith('emulator-')
      const wireless = !emulator && row.serial.includes(':')
      let name = row.model ?? row.serial
      const entry = probed.get(row.serial) ?? propsCache.get(row.serial)
      if (entry?.avd) {
        runningAvds.add(entry.avd)
        name = entry.avd.replace(/_/g, ' ')
      }
      const problems: DeviceProblem[] = []
      if (row.state === 'unauthorized') problems.push('usb-debugging-unauthorized')
      if (row.state === 'offline') problems.push('offline')
      found.push({
        id: `android:${row.serial}`,
        platform: 'android',
        kind: emulator ? 'emulator' : 'physical',
        name,
        osVersion: entry?.osVersion ?? null,
        model: row.model,
        state: row.state === 'device' ? (emulator ? 'booted' : 'connected') : 'unavailable',
        connection: emulator ? null : wireless ? 'network' : 'usb',
        problems,
        target: row.serial,
        ...(row.transportId ? { transportId: row.transportId } : {}),
        ...(entry?.avd ? { avdName: entry.avd } : {}),
      })
    }
  } else {
    propsCache.clear()
  }
  if (tools.emulator) {
    const output = await runCommand(tools.emulator, ['-list-avds'], env).catch(() => null)
    if (output === null) return found
    const avds = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[\w.-]+$/.test(line))
    if (tools.adb) options.avdsListed?.(new Set(avds))
    for (const avd of avds) {
      if (runningAvds.has(avd)) continue
      found.push({
        id: `avd:${avd}`,
        platform: 'android',
        kind: 'emulator',
        name: avd.replace(/_/g, ' '),
        osVersion: null,
        model: null,
        state: 'shutdown',
        connection: null,
        problems: [],
        target: avd,
      })
    }
  }
  return found
}
