// The `device_*` tools on Kettu's MCP service: an agent lists, opens and drives the mobile devices
// of its host. Kettu checks every argument and builds the action itself, asks the user before a
// session first uses a device, and the device host carries the action out.

import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  DEVICE_ACCESS_WAIT_MS,
  DEVICE_CALL_TIMEOUT_MS,
  DEVICE_SEQUENCE_TIMEOUT_MS,
  DEVICE_TOOL_NAMES,
  type DeviceAccessAnswer,
  type DeviceAction,
  type DeviceCall,
  type DeviceCallAnswer,
  type DeviceLeaseHolder,
  type DeviceLeaseReclaim,
  type DeviceSequence,
  type DeviceToolName,
} from '@shared/device-agent'
import { SESSION_DEVICE_LIMIT, type DeviceInfo, type DeviceKind } from '@shared/device-host'
import type { Caller } from '../artifacts/tools'
import { imageType } from '../media'
import { raceAbort } from '../race-abort'
import type { DeviceMentions } from './access'
import { isDeviceScriptTool, manageScript, runScriptBatch, scriptPlans } from './scripts'
import {
  appId,
  args,
  BUTTONS,
  DeviceArgsError,
  DeviceToolError,
  DIRECTIONS,
  elementRef,
  MAX_STEPS,
  object,
  oneOf,
  REF,
  sequenceOf,
  STEP_FIELDS,
  STEP_OPTIONS,
  STEP_TOOLS,
  text,
} from './steps'

export { DeviceArgsError } from './steps'

type Schema = Record<string, unknown>

const DEVICE_ID: Schema = {
  type: 'string',
  description: 'The device id that device_list gives, such as ios-sim:<udid> or android:<serial>.',
}
const SCRIPT_ID: Schema = { type: 'string', description: 'The id of a saved device script.' }
const INPUT_NAME: Schema = {
  type: 'string',
  maxLength: 40,
  description: 'A name like query. Start with a letter and use letters, digits and underscores.',
}
const SCRIPT_INPUTS = {
  type: 'array',
  maxItems: MAX_STEPS,
  items: object({ name: INPUT_NAME, value: { type: 'string' } }, ['name', 'value']),
}
const READ_ONLY = { readOnlyHint: true } as const
const ACTS = { readOnlyHint: false, openWorldHint: false } as const

export const DEVICE_TOOLS: Tool[] = [
  {
    name: 'device_list',
    title: 'List mobile devices',
    description:
      'Lists the iOS simulators, Android emulators and connected phones on this host, with their ids, state and anything they still need.',
    inputSchema: object({}),
    annotations: { ...READ_ONLY },
  },
  {
    name: 'device_open',
    title: 'Open a mobile device',
    description:
      'Opens a device, booting it if needed. Desktop virtual phones stay running across sessions. May ask for access. Use the returned device id for later calls.',
    inputSchema: object({ deviceId: DEVICE_ID }, ['deviceId']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_close',
    title: 'Close a mobile device',
    description:
      'Lets go of a device this session opened. `shutdown` also shuts a simulator or emulator down.',
    inputSchema: object({ deviceId: DEVICE_ID, shutdown: { type: 'boolean', default: false } }, [
      'deviceId',
    ]),
    annotations: { ...ACTS },
  },
  {
    name: 'device_snapshot',
    title: 'Read the device screen',
    description:
      'Returns the screen accessibility tree and references for actionable elements. After a change, use the references on added or unchanged elements in the latest result. Read again if the target is missing or stale.',
    inputSchema: object({ deviceId: DEVICE_ID }, ['deviceId']),
    annotations: { ...READ_ONLY },
  },
  {
    name: 'device_sequence',
    title: 'Run a sequence on a device',
    description: `Run known steps once without saving a script, one open device per call (${DEVICE_SEQUENCE_TIMEOUT_MS / 1000} s total). Run independent calls on different devices in parallel. Use exact, unique labels or ids. On Android, add expect to check the outcome of a step. Stop at decisions. If inputSent is true or "unknown", replan from the current screen before retrying.`,
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STEPS,
          description:
            'Launch takes app. Tap and fill require exactly one of label, id or ref (ref only on step one). Tap accepts long. Fill replaces field text. Type appends text to the focused field. Scroll takes direction. Button takes button.',
          items: object(
            { type: { type: 'string', enum: Object.keys(STEP_TOOLS) }, ...STEP_OPTIONS },
            ['type'],
          ),
        },
      },
      ['deviceId', 'steps'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_list_scripts',
    title: 'List device scripts',
    description:
      'List reusable phone scripts on this host. Omit scriptId for names, ids and input names. Pass a scriptId to inspect its steps.',
    inputSchema: object({ scriptId: SCRIPT_ID }),
    annotations: { ...READ_ONLY },
  },
  {
    name: 'device_save_script',
    title: 'Save a device script',
    description:
      'Only when the user explicitly asks to save a reusable script. Never save for ordinary, repeated or parallel actions, a draft, or a replay. Saving does not run the steps. Scripts are reusable across sessions, Bots and Routines on this host. Choose a new name for changed steps. Keep private values out of names, labels and ids.',
    inputSchema: object(
      {
        name: { type: 'string', maxLength: 80 },
        steps: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_STEPS,
          description:
            'Launch takes app. Tap and fill use one exact label or id. Tap accepts long. For fill and type, name a runtime input, e.g. query. Scroll takes direction. Button takes button. Stop at decisions.',
          items: object(
            {
              type: { type: 'string', enum: Object.keys(STEP_TOOLS) },
              ...STEP_FIELDS,
              input: INPUT_NAME,
            },
            ['type'],
          ),
        },
      },
      ['name', 'steps'],
    ),
    annotations: { ...ACTS, idempotentHint: true },
  },
  {
    name: 'device_run_script',
    title: 'Run a device script',
    description: `When asked to replay a saved script, use its existing id after device_open. Supply deviceId and inputs for one phone, or targets for up to ${SESSION_DEVICE_LIMIT} independent phones in parallel (${DEVICE_SEQUENCE_TIMEOUT_MS / 1000} s per phone). Check each result. Read the affected screen before retrying any unfinished work. Never replay a successful target.`,
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        scriptId: SCRIPT_ID,
        inputs: SCRIPT_INPUTS,
        targets: {
          type: 'array',
          minItems: 1,
          maxItems: SESSION_DEVICE_LIMIT,
          description: 'One entry per open phone. Supply each named input once per target.',
          items: object({ deviceId: DEVICE_ID, inputs: SCRIPT_INPUTS }, ['deviceId']),
        },
      },
      ['scriptId'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_delete_script',
    title: 'Delete a device script',
    description:
      'Delete a saved phone script by id when the user asks. Future runs using this id will fail.',
    inputSchema: object({ scriptId: SCRIPT_ID }, ['scriptId']),
    annotations: { ...ACTS, destructiveHint: true },
  },
  {
    name: 'device_tap',
    title: 'Tap on the device',
    description:
      'Taps an element by reference, or a point in device points when no element fits. `long` holds it. Returns the screen changes once they settle.',
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        ref: REF,
        x: { type: 'number', minimum: 0 },
        y: { type: 'number', minimum: 0 },
        long: { type: 'boolean', default: false },
      },
      ['deviceId'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_fill',
    title: 'Fill a field on the device',
    description: 'Replaces the text of an input element.',
    inputSchema: object({ deviceId: DEVICE_ID, ref: REF, text: { type: 'string' } }, [
      'deviceId',
      'ref',
      'text',
    ]),
    annotations: { ...ACTS },
  },
  {
    name: 'device_type',
    title: 'Type on the device',
    description: 'Types text into the focused field, after what it holds.',
    inputSchema: object({ deviceId: DEVICE_ID, text: { type: 'string' } }, ['deviceId', 'text']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_scroll',
    title: 'Scroll on the device',
    description: 'Scrolls the screen one page in a direction.',
    inputSchema: object({ deviceId: DEVICE_ID, direction: { type: 'string', enum: DIRECTIONS } }, [
      'deviceId',
      'direction',
    ]),
    annotations: { ...ACTS },
  },
  {
    name: 'device_swipe',
    title: 'Swipe on the device',
    description: 'Drags a finger from one point to another, in device points.',
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        fromX: { type: 'number', minimum: 0 },
        fromY: { type: 'number', minimum: 0 },
        toX: { type: 'number', minimum: 0 },
        toY: { type: 'number', minimum: 0 },
      },
      ['deviceId', 'fromX', 'fromY', 'toX', 'toY'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_press_button',
    title: 'Press a device button',
    description:
      'Presses a hardware or system button: home, back (Android), recents, lock, volumeUp or volumeDown.',
    inputSchema: object({ deviceId: DEVICE_ID, button: { type: 'string', enum: BUTTONS } }, [
      'deviceId',
      'button',
    ]),
    annotations: { ...ACTS },
  },
  {
    name: 'device_rotate',
    title: 'Rotate the device',
    description: 'Sets the orientation.',
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        orientation: {
          type: 'string',
          enum: ['portrait', 'portrait_upside_down', 'landscape_left', 'landscape_right'],
        },
      },
      ['deviceId', 'orientation'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_screenshot',
    title: 'Take a device screenshot',
    description: 'A picture of the screen. Prefer device_snapshot to find what to tap.',
    inputSchema: object({ deviceId: DEVICE_ID }, ['deviceId']),
    annotations: { ...READ_ONLY },
  },
  {
    name: 'device_install_app',
    title: 'Install an app on the device',
    description:
      'Installs an app the project built: a .app for a simulator, an .ipa for an iPhone, an .apk for Android. Build it with the project’s own commands first.',
    inputSchema: object({ deviceId: DEVICE_ID, path: { type: 'string' } }, ['deviceId', 'path']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_launch_app',
    title: 'Launch an app on the device',
    description:
      'Launches an installed app by bundle id or Android package, restarting it if it runs, and follows it for later snapshots and logs.',
    inputSchema: object({ deviceId: DEVICE_ID, app: { type: 'string' } }, ['deviceId', 'app']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_terminate_app',
    title: 'Quit an app on the device',
    description: 'Stops a running app by bundle id or Android package.',
    inputSchema: object({ deviceId: DEVICE_ID, app: { type: 'string' } }, ['deviceId', 'app']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_open_url',
    title: 'Open a URL on the device',
    description: 'Opens a web address or a deep link, which the app registered for it handles.',
    inputSchema: object({ deviceId: DEVICE_ID, url: { type: 'string' } }, ['deviceId', 'url']),
    annotations: { ...ACTS },
  },
  {
    name: 'device_logs',
    title: 'Read device logs',
    description: 'The latest log lines of the app open in this session.',
    inputSchema: object(
      { deviceId: DEVICE_ID, lines: { type: 'integer', minimum: 1, maximum: 2000, default: 200 } },
      ['deviceId'],
    ),
    annotations: { ...READ_ONLY },
  },
  {
    name: 'device_set_appearance',
    title: 'Set light or dark mode',
    description: 'Switches the device between light and dark appearance.',
    inputSchema: object(
      { deviceId: DEVICE_ID, mode: { type: 'string', enum: ['light', 'dark'] } },
      ['deviceId', 'mode'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_set_location',
    title: 'Set the device location',
    description: 'Moves a simulator or emulator to a coordinate.',
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
      },
      ['deviceId', 'latitude', 'longitude'],
    ),
    annotations: { ...ACTS },
  },
  {
    name: 'device_set_permission',
    title: 'Grant or deny an app permission',
    description:
      'Grants or denies a permission, such as camera, photos, location or notifications, to an app.',
    inputSchema: object(
      {
        deviceId: DEVICE_ID,
        app: { type: 'string' },
        permission: {
          type: 'string',
          enum: [
            'camera',
            'microphone',
            'photos',
            'contacts',
            'notifications',
            'calendar',
            'location',
            'reminders',
          ],
        },
        grant: { type: 'boolean' },
      },
      ['deviceId', 'app', 'permission', 'grant'],
    ),
    annotations: { ...ACTS },
  },
]

export function isDeviceToolName(name: string): name is DeviceToolName {
  return (DEVICE_TOOL_NAMES as readonly string[]).includes(name)
}

export function hasSequenceTools(disabled: readonly string[] = []): boolean {
  return (
    !disabled.includes('device_sequence') &&
    !disabled.includes('device_snapshot') &&
    Object.values(STEP_TOOLS).some((tool) => !disabled.includes(tool))
  )
}

/** 仅列出和读取移动设备状态的工具，未授权设备仍由 Kettu 首次设备授权卡把关。 */
export const DEVICE_READ_TOOLS: readonly DeviceToolName[] = [
  'device_list',
  'device_list_scripts',
  'device_snapshot',
  'device_screenshot',
  'device_logs',
]

/** 仅在 Auto 模式下自动放行的设备调试交互工具（首次接入设备仍由 Kettu 授权卡把关）。 */
export const DEVICE_AUTO_MODE_TOOLS: readonly DeviceToolName[] = [
  'device_open',
  'device_close',
  'device_sequence',
  'device_save_script',
  'device_run_script',
  'device_delete_script',
  'device_tap',
  'device_fill',
  'device_type',
  'device_scroll',
  'device_swipe',
  'device_press_button',
  'device_rotate',
  'device_install_app',
  'device_launch_app',
  'device_terminate_app',
  'device_open_url',
  'device_set_appearance',
  'device_set_location',
  'device_set_permission',
]

export interface DeviceToolDeps {
  call(call: DeviceCall): Promise<DeviceCallAnswer>
  scriptFile?: string
  isDisabled?(name: DeviceToolName, sessionId: string): boolean
  /** The session whose devices a call uses: a subagent's, the session it runs under. */
  sessionOf(sessionId: string): string
  agentName(sessionId: string): string
  projectOf(sessionId: string): string | null
  /** Asks the user in the session's thread whether its agent may use the device. */
  ask(
    sessionId: string,
    deviceId: string,
    deviceName: string,
    signal: AbortSignal,
  ): Promise<DeviceAccessAnswer>
  /** Devices the user always allows, kept on the host. */
  alwaysAllowed(deviceId: string): boolean
  allowAlways(deviceId: string): void
  /** Full access (or relaxed surface access) uses a simulator/emulator without asking. */
  fullAccess?(sessionId: string): boolean
  /** Whether Kettu's shared gate lets the session use a physical device without asking (Full access and Auto). */
  physicalDirect?(sessionId: string): boolean
  /** Full access let the agent use a device without asking: the thread says so. */
  used?(sessionId: string, name: string): void
  mentions?: DeviceMentions
  /** 主机上是否找到了设备工具；还不知道时为 true，为 false 时服务不列 device_* 工具。 */
  found?(): boolean
  /** Inspects metadata and live state for a session currently holding a device lease. */
  inspectHolder?(sessionId: string): DeviceLeaseHolder
}

function number(value: unknown, key: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new DeviceArgsError(`"${key}" must be a number from ${min} to ${max}`)
  }
  return value
}

/** The action a tool's checked arguments ask for; list, open and close are not actions. */
export function actionOf(
  tool: DeviceToolName,
  input: Record<string, unknown>,
): DeviceAction | DeviceSequence | null {
  switch (tool) {
    case 'device_snapshot':
      return { type: 'snapshot' }
    case 'device_sequence':
      return sequenceOf(input)
    case 'device_tap': {
      const long = input.long === true
      if (typeof input.ref === 'string') {
        return { type: 'tap', ref: elementRef(input.ref), long }
      }
      return {
        type: 'tap',
        x: number(input.x, 'x', 0, 100_000),
        y: number(input.y, 'y', 0, 100_000),
        long,
      }
    }
    case 'device_fill':
      return {
        type: 'fill',
        ref: elementRef(text(input.ref, 'ref', 32)),
        text: text(input.text, 'text'),
      }
    case 'device_type':
      return { type: 'type', text: text(input.text, 'text') }
    case 'device_scroll':
      return { type: 'scroll', direction: oneOf(input.direction, 'direction', DIRECTIONS) }
    case 'device_swipe':
      return {
        type: 'swipe',
        from: {
          x: number(input.fromX, 'fromX', 0, 100_000),
          y: number(input.fromY, 'fromY', 0, 100_000),
        },
        to: { x: number(input.toX, 'toX', 0, 100_000), y: number(input.toY, 'toY', 0, 100_000) },
      }
    case 'device_press_button':
      return { type: 'button', button: oneOf(input.button, 'button', BUTTONS) }
    case 'device_rotate':
      return {
        type: 'rotate',
        orientation: oneOf(input.orientation, 'orientation', [
          'portrait',
          'portrait_upside_down',
          'landscape_left',
          'landscape_right',
        ]),
      }
    case 'device_screenshot':
      return { type: 'screenshot' }
    case 'device_install_app': {
      const path = text(input.path, 'path')
      if (!/\.(app|ipa|apk)\/?$/i.test(path))
        throw new DeviceArgsError('"path" must be a .app, .ipa or .apk')
      return { type: 'install', path }
    }
    case 'device_launch_app':
      return { type: 'launch', app: appId(input.app) }
    case 'device_terminate_app':
      return { type: 'terminate', app: appId(input.app) }
    case 'device_open_url': {
      const url = text(input.url, 'url')
      // A scheme and something after it: a web address or an app's deep link, never a flag.
      if (!/^[a-z][a-z0-9+.-]*:\S+$/i.test(url)) throw new DeviceArgsError('"url" must be a URL')
      return { type: 'open_url', url }
    }
    case 'device_logs':
      return {
        type: 'logs',
        lines:
          input.lines === undefined || input.lines === null
            ? 200
            : number(input.lines, 'lines', 1, 2000),
      }
    case 'device_set_appearance':
      return { type: 'appearance', mode: oneOf(input.mode, 'mode', ['light', 'dark']) }
    case 'device_set_location':
      return {
        type: 'location',
        latitude: number(input.latitude, 'latitude', -90, 90),
        longitude: number(input.longitude, 'longitude', -180, 180),
      }
    case 'device_set_permission':
      return {
        type: 'permission',
        app: appId(input.app),
        permission: oneOf(input.permission, 'permission', [
          'camera',
          'microphone',
          'photos',
          'contacts',
          'notifications',
          'calendar',
          'location',
          'reminders',
        ]),
        grant: input.grant === true,
      }
    default:
      return null
  }
}

function failure(code: string, message: string, extra?: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: message }],
    structuredContent: { code, message, ...extra },
    isError: true,
  }
}

interface BusyErrorMeta {
  sessionId: string | null
  watched: boolean
  activeTurn: boolean
  kind: DeviceKind | null
}

function parseBusyMeta(data: unknown): BusyErrorMeta {
  if (typeof data !== 'object' || data === null) {
    return { sessionId: null, watched: false, activeTurn: false, kind: null }
  }
  const record = data as Record<string, unknown>
  const sessionId =
    typeof record.sessionId === 'string' && record.sessionId.length > 0 ? record.sessionId : null
  const kind =
    record.kind === 'simulator' || record.kind === 'emulator' || record.kind === 'physical'
      ? record.kind
      : null
  return {
    sessionId,
    watched: record.watched === true,
    activeTurn: record.activeTurn === true,
    kind,
  }
}

function holderTitle(holder: DeviceLeaseHolder): string {
  const trimmed = holder.title?.trim()
  if (trimmed) return trimmed
  if (holder.status === 'external') return 'External MCP'
  if (holder.status === 'missing') return 'Unknown session'
  return 'Untitled'
}

function formatListHolder(holder: DeviceLeaseHolder, watched: boolean): string {
  const flags = [`id: ${holder.sessionId}`, `status: ${holder.status}`]
  if (holder.showing || watched) flags.push('watched')
  if (holder.status === 'missing' && !holder.title?.trim()) {
    return `, in use by missing session [${flags.join(', ')}]`
  }
  return `, in use by session "${holderTitle(holder)}" [${flags.join(', ')}]`
}

function formatReclaimedNote(
  holder: DeviceLeaseHolder,
  reason: DeviceLeaseReclaim['reason'],
): string {
  if (holder.status === 'missing' && !holder.title?.trim()) {
    return `Reclaimed from missing session (id: ${holder.sessionId}, status: ${holder.status}).`
  }
  const label = reason === 'ended' ? 'ended' : 'idle'
  return `Reclaimed from ${label} session "${holderTitle(holder)}" (id: ${holder.sessionId}, status: ${holder.status}).`
}

function formatBusyDiagnostic(
  sessionId: string,
  holder: DeviceLeaseHolder | null,
  meta: BusyErrorMeta,
): { message: string; extra: Record<string, unknown> } {
  const isPhysical = meta.kind === 'physical'
  const isWatched = meta.watched || holder?.showing === true
  const isRunning = meta.activeTurn || holder?.running === true
  const subject = isPhysical ? 'Physical device' : 'Device'
  const holderText = holder
    ? holder.status === 'missing' && !holder.title?.trim()
      ? `missing session (id: ${sessionId}, status: ${holder.status}${isWatched ? ', currently viewed' : ''})`
      : `session "${holderTitle(holder)}" (id: ${sessionId}, status: ${holder.status}${isWatched ? ', currently viewed' : ''})`
    : `another session (id: ${sessionId}${isWatched ? ', currently viewed' : ''})`
  const guidance = isPhysical
    ? 'Physical devices are not automatically reclaimed; close the device in that session, archive it, or move it in the Devices panel.'
    : isRunning
      ? 'Wait for that session to finish, close the device there, or move it in the Devices panel.'
      : isWatched
        ? 'It is currently being viewed; close the device there or move it in the Devices panel.'
        : 'Close the device in that session or move it in the Devices panel.'
  const message = `${subject} is in use by ${holderText}. ${guidance}`
  const extra: Record<string, unknown> = {
    sessionId,
    ...(holder
      ? {
          holder: {
            sessionId: holder.sessionId,
            title: holder.title,
            status: holder.status,
            running: isRunning,
            watched: isWatched,
          },
        }
      : {}),
  }
  return { message, extra }
}

function parseListValue(value: unknown): { devices: DeviceInfo[] | null; watchedIds: Set<string> } {
  if (typeof value !== 'object' || value === null) return { devices: null, watchedIds: new Set() }
  const record = value as { devices?: unknown; watchedIds?: unknown }
  const devices = Array.isArray(record.devices) ? (record.devices as DeviceInfo[]) : null
  const watchedIds = new Set(
    Array.isArray(record.watchedIds)
      ? record.watchedIds.filter((id): id is string => typeof id === 'string')
      : [],
  )
  return { devices, watchedIds }
}

/** Management views need stable ids and occupancy without parsing names or receiving holder details. */
function pluginDeviceList(devices: DeviceInfo[]): CallToolResult {
  const entries = devices.map(
    ({ id, platform, kind, state, name, osVersion, sessionId, leaseId, desktop }) => ({
      id,
      platform,
      kind,
      state,
      name,
      osVersion,
      held: !!sessionId || !!desktop,
      leaseId: sessionId || desktop ? (leaseId ?? null) : null,
    }),
  )
  const lines = entries.map(
    (device) =>
      `- ${device.id}: ${device.name} (${device.platform} ${device.kind}, ${device.state}${device.held ? ', in use' : ''})`,
  )
  return {
    content: [{ type: 'text', text: lines.join('\n') || 'No devices found.' }],
    structuredContent: { devices: entries },
  }
}

export class DeviceTools {
  /** A session grant is null. An emulator serial inherited from a boot is bound to its lease. */
  private readonly allowed = new Map<string, Map<string, string | null>>()
  /** A parent and its subagents can wait on the same device access card. */
  private readonly asking = new Map<
    string,
    { result: Promise<CallToolResult | null>; controller: AbortController; waiters: number }
  >()
  private readonly pending = new Set<{
    callerId: string
    sessionId: string
    deviceId: string | null
    controller: AbortController
  }>()

  constructor(private readonly deps: DeviceToolDeps) {}

  async call(
    caller: Caller,
    name: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    if (!isDeviceToolName(name)) throw new Error(`Unknown tool ${name}`)
    const sessionId = this.deps.sessionOf(caller.sessionId)
    const plugin = caller.external?.transport === 'plugin'
    const given = args(input)
    try {
      if (name === 'device_list') return await this.listDevices(sessionId, plugin)
      if (isDeviceScriptTool(name)) {
        const file = this.deps.scriptFile
        if (caller.external || !file)
          return failure('unavailable', 'Device scripts require a Kettu session on this host.')
        this.requireTools(caller.sessionId, [name])
        if (name === 'device_run_script') {
          const plans = scriptPlans(file, given)
          if (given.targets == null) {
            const { deviceId, prepare } = plans[0]!
            return await this.sequence(caller.sessionId, sessionId, deviceId, prepare, signal)
          }
          let listed: Promise<DeviceCallAnswer> | undefined
          const inventory = () => (listed ??= this.forward({ kind: 'list', sessionId }))
          return await runScriptBatch(plans, ({ deviceId, prepare }) =>
            this.sequence(caller.sessionId, sessionId, deviceId, prepare, signal, inventory),
          )
        }
        return await this.whileActive(caller.sessionId, sessionId, null, signal, async (active) => {
          const result = await manageScript(file, name, given, () => {
            active.throwIfAborted()
            this.requireTools(caller.sessionId, [name])
          })
          return {
            content: [{ type: 'text', text: JSON.stringify(result) }],
            structuredContent: result,
          }
        })
      }
      const deviceId = text(given.deviceId, 'deviceId', 256)
      if (name === 'device_close') {
        const leaseId = this.allowed.get(sessionId)?.get(deviceId)
        return this.answer(
          await this.forward({
            kind: 'close',
            sessionId,
            deviceId,
            ...(leaseId ? { leaseId } : {}),
            shutdown: given.shutdown === true,
          }),
        )
      }
      const action = name === 'device_open' ? null : actionOf(name, given)
      if (action?.type === 'sequence') {
        return await this.sequence(caller.sessionId, sessionId, deviceId, action, signal)
      }
      const refused = await this.access(sessionId, deviceId, !action, signal)
      signal?.throwIfAborted()
      if (refused) return refused
      if (!action)
        return await this.openDevice(sessionId, this.deps.agentName(sessionId), deviceId, plugin)
      return await this.act(sessionId, deviceId, action)
    } catch (error) {
      if (error instanceof DeviceToolError) return failure(error.code, error.message)
      if (signal?.aborted && error === signal.reason)
        return failure('stopped', 'Device call cancelled.')
      throw error
    }
  }

  /** Forgets the user's allow for this session; a device always allowed stays so. */
  revoke(sessionId: string, deviceId: string): void {
    this.deps.mentions?.take(sessionId, deviceId)
    this.allowed.get(sessionId)?.delete(deviceId)
    this.cancelAccess(`${sessionId}\0${deviceId}`)
    for (const call of this.pending) {
      if (call.sessionId === sessionId && call.deviceId === deviceId) call.controller.abort()
    }
  }

  /** A child turn can end while its parent and siblings still use other devices. */
  turnEnded(sessionId: string): void {
    for (const call of this.pending) {
      if (call.sessionId === sessionId || call.callerId === sessionId) {
        call.controller.abort()
      }
    }
  }

  forget(sessionId: string): void {
    this.allowed.delete(sessionId)
    for (const key of this.asking.keys()) {
      if (key.startsWith(`${sessionId}\0`)) this.cancelAccess(key)
    }
    this.turnEnded(sessionId)
  }

  private async act(
    sessionId: string,
    deviceId: string,
    action: DeviceAction | DeviceSequence,
    selected?: DeviceInfo,
  ): Promise<CallToolResult> {
    const grants = this.allowed.get(sessionId)
    const grantedLease = grants?.get(deviceId)
    const leaseId = grantedLease ?? (selected?.desktop ? null : selected?.leaseId)
    if (selected && leaseId !== selected.leaseId) {
      return failure('not_open', 'This device was reattached. Open it again with device_open.')
    }
    const answer = await this.forward({
      kind: 'action',
      sessionId,
      agentName: this.deps.agentName(sessionId),
      deviceId,
      ...(leaseId ? { leaseId } : {}),
      action,
      projectPath: this.deps.projectOf(sessionId),
    })
    if (
      leaseId &&
      'error' in answer &&
      (answer.error.code === 'not_open' || answer.error.code === 'not_found') &&
      grants?.get(deviceId) === leaseId
    ) {
      grants.delete(deviceId)
    }
    return this.answer(answer)
  }

  private requireTools(callerId: string, required: DeviceToolName[]): void {
    const name = required.find((tool) => this.deps.isDisabled?.(tool, callerId))
    if (name)
      throw new DeviceToolError(
        'disabled',
        `Tool "${name}" is disabled in Kettu built-in MCP settings.`,
      )
  }

  /** Register before lookup so turn end also reaches calls waiting for a script or a write lock. */
  private async whileActive(
    callerId: string,
    sessionId: string,
    deviceId: string | null,
    requestSignal: AbortSignal | undefined,
    run: (signal: AbortSignal) => Promise<CallToolResult>,
  ): Promise<CallToolResult> {
    const call = { callerId, sessionId, deviceId, controller: new AbortController() }
    const timeout = deviceId ? AbortSignal.timeout(DEVICE_SEQUENCE_TIMEOUT_MS) : null
    const signal = AbortSignal.any([
      call.controller.signal,
      ...(timeout ? [timeout] : []),
      ...(requestSignal ? [requestSignal] : []),
    ])
    this.pending.add(call)
    try {
      signal.throwIfAborted()
      return await run(signal)
    } catch (error) {
      if (signal.aborted) {
        return failure(
          'stopped',
          timeout?.aborted ? 'Device sequence timed out.' : 'Device call cancelled.',
        )
      }
      throw error
    } finally {
      this.pending.delete(call)
    }
  }

  private sequence(
    callerId: string,
    sessionId: string,
    deviceId: string,
    plan: DeviceSequence | (() => Promise<DeviceSequence>),
    requestSignal?: AbortSignal,
    inventory?: () => Promise<DeviceCallAnswer>,
  ): Promise<CallToolResult> {
    return this.whileActive(callerId, sessionId, deviceId, requestSignal, async (signal) => {
      const action = typeof plan === 'function' ? await raceAbort(plan(), signal) : plan
      signal.throwIfAborted()
      const required: DeviceToolName[] = [
        'device_sequence',
        'device_snapshot',
        ...action.steps.map((step) => STEP_TOOLS[step.type]),
      ]
      if (typeof plan === 'function') required.push('device_run_script')
      this.requireTools(callerId, required)
      // All targets use the same inventory. Pin each attachment across its own access wait.
      let selected: DeviceInfo | undefined
      if (inventory) {
        const listed = await raceAbort(inventory(), signal)
        if ('error' in listed) return this.answer(listed)
        selected = parseListValue(listed.result.value).devices?.find(
          (device) => device.id === deviceId,
        )
        if (!selected)
          return failure('not_found', 'No such device on this host. Call device_list for the ids.')
        if (!selected.leaseId || (!selected.desktop && selected.sessionId !== sessionId)) {
          return failure('not_open', 'Open the device in this session with device_open first.')
        }
        if (selected.platform !== 'android' && action.steps.some((step) => step.expect)) {
          return failure('invalid_params', 'Step expectations require an Android device.')
        }
      }
      const refused = await this.access(sessionId, deviceId, false, signal, selected)
      if (refused) return refused
      signal.throwIfAborted()
      this.requireTools(callerId, required)
      // The device host returns the count of steps completed before cancellation.
      const cancel = () => {
        void this.deps
          .call({ kind: 'cancel_sequence', sessionId, deviceId, sequenceId: action.sequenceId })
          .catch(() => undefined)
      }
      signal.addEventListener('abort', cancel, { once: true })
      try {
        return await this.act(sessionId, deviceId, action, selected)
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    })
  }

  private cancelAccess(key: string): void {
    const pending = this.asking.get(key)
    this.asking.delete(key)
    pending?.controller.abort()
  }

  /**
   * Null when the session may use the device; otherwise the refusal to return. A simulator or
   * emulator the agent connects itself (`opening`) is its own; one the user connected to the
   * session, and every physical device, which holds the user's own things, needs their allow.
   */
  private access(
    sessionId: string,
    deviceId: string,
    opening: boolean,
    signal?: AbortSignal,
    selected?: DeviceInfo,
  ): Promise<CallToolResult | null> {
    signal?.throwIfAborted()
    const grant = this.allowed.get(sessionId)?.get(deviceId)
    const mentioned = this.deps.mentions?.take(sessionId, deviceId) ?? false
    const canBeShared = /^(?:android:emulator-|ios-sim:)/.test(deviceId)
    const needsAttachment = selected?.desktop && grant === null
    if (!mentioned && grant !== undefined && !needsAttachment && (!opening || !canBeShared)) {
      return Promise.resolve(null)
    }
    // A desktop phone needs its current attachment id even if access is already allowed.
    if (!canBeShared) {
      if (mentioned) return Promise.resolve(this.allow(sessionId, deviceId))
      if (this.deps.alwaysAllowed(deviceId)) return Promise.resolve(null)
    }
    const key = `${sessionId}\0${deviceId}`
    let pending = this.asking.get(key)
    if (!pending) {
      const controller = new AbortController()
      const result = this.resolveAccess(
        sessionId,
        deviceId,
        opening,
        mentioned,
        controller.signal,
        selected,
      ).finally(() => {
        if (this.asking.get(key) === pending) this.asking.delete(key)
      })
      pending = { result, controller, waiters: 0 }
      this.asking.set(key, pending)
    }
    pending.waiters += 1
    if (!signal) return pending.result
    const cancel = () => {
      pending.waiters -= 1
      if (pending.waiters === 0 && this.asking.get(key) === pending) this.cancelAccess(key)
    }
    signal.addEventListener('abort', cancel, { once: true })
    return raceAbort(pending.result, signal).finally(() =>
      signal.removeEventListener('abort', cancel),
    )
  }

  private async resolveAccess(
    sessionId: string,
    deviceId: string,
    opening: boolean,
    mentioned: boolean,
    signal: AbortSignal,
    selected?: DeviceInfo,
  ): Promise<CallToolResult | null> {
    let device = selected
    if (!device) {
      const listed = await this.forward({ kind: 'list', sessionId })
      if (signal.aborted) return failure('stopped', 'Device access was revoked.')
      if ('result' in listed) {
        device = parseListValue(listed.result.value).devices?.find((entry) => entry.id === deviceId)
      }
    }
    if (!device) {
      return failure('not_found', 'No such device on this host. Call device_list for the ids.')
    }
    if (
      device.leaseId &&
      (device.sessionId === sessionId || device.desktop) &&
      this.allowed.get(sessionId)?.get(deviceId) === device.leaseId
    )
      return null
    const leaseId = device.desktop ? device.leaseId : null
    if (mentioned || this.deps.alwaysAllowed(deviceId)) {
      return this.allow(sessionId, deviceId, leaseId)
    }
    if (
      opening &&
      !device.desktop &&
      device.kind !== 'physical' &&
      device.sessionId !== sessionId
    ) {
      return this.allow(sessionId, deviceId)
    }
    if (
      this.deps.physicalDirect?.(sessionId) ||
      (device.kind !== 'physical' && this.deps.fullAccess?.(sessionId))
    ) {
      this.deps.used?.(sessionId, device.name)
      return this.allow(sessionId, deviceId, leaseId)
    }
    const answer = await this.deps.ask(sessionId, deviceId, device.name, signal)
    if (signal.aborted) return failure('stopped', 'Device access was revoked.')
    if (answer === 'always') this.deps.allowAlways(deviceId)
    if (answer === 'session' || answer === 'always') return this.allow(sessionId, deviceId, leaseId)
    return failure(
      'not_allowed',
      answer === 'timeout'
        ? 'The user did not answer in time, so the device was not used.'
        : 'The user did not allow this session to use the device.',
    )
  }

  private allow(sessionId: string, deviceId: string, leaseId: string | null = null): null {
    let grants = this.allowed.get(sessionId)
    if (!grants) this.allowed.set(sessionId, (grants = new Map()))
    grants.set(deviceId, leaseId)
    return null
  }

  private async listDevices(sessionId: string, plugin: boolean): Promise<CallToolResult> {
    let answer = await this.forward({ kind: 'list', sessionId })
    if ('error' in answer) return this.answer(answer)
    const inspectHolder = this.deps.inspectHolder
    let { devices, watchedIds } = parseListValue(answer.result.value)
    if (plugin && devices) return pluginDeviceList(devices)
    if (!devices || !inspectHolder) return this.answer(answer)
    const endedIds = new Set<string>()
    for (const device of devices) {
      if (!device.sessionId || device.sessionId === sessionId) continue
      if (inspectHolder(device.sessionId).ended) endedIds.add(device.sessionId)
    }
    if (endedIds.size > 0) {
      await this.forward({ kind: 'reclaim_ended', sessionIds: [...endedIds] })
      answer = await this.forward({ kind: 'list', sessionId })
      if ('error' in answer) return this.answer(answer)
      const refreshed = parseListValue(answer.result.value)
      if (!refreshed.devices) return this.answer(answer)
      devices = refreshed.devices
      watchedIds = refreshed.watchedIds
    }
    if (devices.length === 0) {
      return {
        content: [
          { type: 'text', text: 'No simulators, emulators or devices were found on this host.' },
        ],
      }
    }
    const lines = devices.map((device) => {
      const held =
        device.sessionId === sessionId
          ? ', open in this session'
          : device.sessionId
            ? formatListHolder(inspectHolder(device.sessionId), watchedIds.has(device.id))
            : device.desktop
              ? ', open on this computer'
              : ''
      const problems = device.problems.length ? `, needs: ${device.problems.join(', ')}` : ''
      return `- ${device.id}: ${device.name} (${device.platform} ${device.kind}${device.osVersion ? ` ${device.osVersion}` : ''}, ${device.state}${held}${problems})`
    })
    return { content: [{ type: 'text', text: lines.join('\n') }] }
  }

  private async openDevice(
    sessionId: string,
    agentName: string,
    deviceId: string,
    plugin: boolean,
  ): Promise<CallToolResult> {
    const grants = this.allowed.get(sessionId)
    const leaseId = grants?.get(deviceId)
    const open = async (reclaimFrom?: DeviceLeaseReclaim) => {
      const answer = await this.forward({
        kind: 'open',
        sessionId,
        agentName,
        deviceId,
        ...(leaseId ? { leaseId } : {}),
        ...(reclaimFrom ? { reclaimFrom } : {}),
      })
      if ('result' in answer) {
        const device = (answer.result.value as { device?: DeviceInfo } | undefined)?.device
        // Access can be withdrawn while the emulator is booting.
        if (grants !== this.allowed.get(sessionId) || grants?.get(deviceId) !== leaseId)
          return answer
        if (device?.desktop && device.leaseId) {
          this.allow(sessionId, device.id, device.leaseId)
          return answer
        }
        // The AVD moves to an Android serial on boot. Another AVD can reuse that serial later.
        if (
          deviceId.startsWith('avd:') &&
          grants?.has(deviceId) &&
          device?.kind === 'emulator' &&
          device.sessionId === sessionId &&
          device.id.startsWith('android:') &&
          device.leaseId
        ) {
          grants.set(device.id, device.leaseId)
        }
      }
      return answer
    }
    const first = await open()
    // A management plugin can prepare its own AVD but cannot take one from a session.
    if (plugin) {
      if ('error' in first) return this.answer(first)
      const device = (first.result.value as { device?: DeviceInfo } | undefined)?.device
      if (device?.sessionId !== sessionId || !device.leaseId) return this.answer(first)
      return {
        ...this.answer(first),
        structuredContent: { deviceId: device.id, leaseId: device.leaseId },
      }
    }
    if ('result' in first || first.error.code !== 'busy') return this.answer(first)
    const busy = parseBusyMeta(first.error.data)
    if (!busy.sessionId) return this.answer(first)
    const inspectHolder = this.deps.inspectHolder
    const holder = inspectHolder ? inspectHolder(busy.sessionId) : null
    const reclaimReason: DeviceLeaseReclaim['reason'] | null = holder?.ended
      ? 'ended'
      : holder !== null &&
          (busy.kind === 'simulator' || busy.kind === 'emulator') &&
          !holder.running &&
          !holder.showing &&
          !busy.watched &&
          !busy.activeTurn
        ? 'idle_virtual'
        : null
    if (reclaimReason && holder) {
      const retry = await open({ sessionId: holder.sessionId, reason: reclaimReason })
      if ('result' in retry) {
        const value = retry.result.value as
          { reclaimedFrom?: unknown; reclaimReason?: unknown } | undefined
        const reclaimedFrom = typeof value?.reclaimedFrom === 'string' ? value.reclaimedFrom : null
        const resolvedReason =
          value?.reclaimReason === 'ended' || value?.reclaimReason === 'idle_virtual'
            ? value.reclaimReason
            : reclaimReason
        const text =
          reclaimedFrom === holder.sessionId
            ? `${retry.result.text} ${formatReclaimedNote(holder, resolvedReason)}`
            : retry.result.text
        return { content: [{ type: 'text', text }] }
      }
      if (retry.error.code === 'busy') {
        const latestBusy = parseBusyMeta(retry.error.data)
        if (latestBusy.sessionId) {
          const latestHolder = inspectHolder ? inspectHolder(latestBusy.sessionId) : null
          const { message, extra } = formatBusyDiagnostic(
            latestBusy.sessionId,
            latestHolder,
            latestBusy,
          )
          return failure('busy', message, extra)
        }
      }
      return this.answer(retry)
    }
    const { message, extra } = formatBusyDiagnostic(busy.sessionId, holder, busy)
    return failure('busy', message, extra)
  }

  private forward(call: DeviceCall): Promise<DeviceCallAnswer> {
    const timeout =
      call.kind === 'action' && call.action.type === 'sequence'
        ? Math.max(0, call.action.deadline - Date.now()) + 4_000
        : DEVICE_CALL_TIMEOUT_MS + 5_000
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => resolve({ error: { code: 'failed', message: 'The device did not answer in time.' } }),
        timeout,
      )
      void this.deps
        .call(call)
        .then(resolve, reject)
        .finally(() => clearTimeout(timer))
    })
  }

  private answer(answer: DeviceCallAnswer): CallToolResult {
    const progress = answer.progress ? { ...answer.progress } : undefined
    if ('error' in answer) {
      const error = failure(answer.error.code, answer.error.message, progress)
      if (answer.error.screen) error.content.push({ type: 'text', text: answer.error.screen })
      return error
    }
    const content: CallToolResult['content'] = [{ type: 'text', text: answer.result.text }]
    if (answer.result.image) {
      const sniffed = imageType(Buffer.from(answer.result.image.trimStart().slice(0, 24), 'base64'))
      const mimeType =
        sniffed === 'image/jpeg' || sniffed === 'image/png'
          ? sniffed
          : (answer.result.imageMimeType ?? 'image/png')
      content.push({ type: 'image', data: answer.result.image, mimeType })
    }
    return progress ? { content, structuredContent: progress } : { content }
  }
}

export { DEVICE_ACCESS_WAIT_MS }
