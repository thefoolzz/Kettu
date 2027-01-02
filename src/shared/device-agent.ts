// Agents' device tools: their names, the actions the device host carries out for them, and the
// messages that carry a call from the agent host to the device host and back.

import type { DeviceButton, DeviceOrientation } from './device-host'
import type { SessionStatus } from './thread'

export const DEVICE_SCRIPT_TOOLS = [
  'device_list_scripts',
  'device_save_script',
  'device_run_script',
  'device_delete_script',
] as const

export type DeviceScriptTool = (typeof DEVICE_SCRIPT_TOOLS)[number]

export const DEVICE_TOOL_NAMES = [
  'device_list',
  'device_open',
  'device_close',
  'device_snapshot',
  'device_sequence',
  ...DEVICE_SCRIPT_TOOLS,
  'device_tap',
  'device_fill',
  'device_type',
  'device_scroll',
  'device_swipe',
  'device_press_button',
  'device_rotate',
  'device_screenshot',
  'device_install_app',
  'device_launch_app',
  'device_terminate_app',
  'device_open_url',
  'device_logs',
  'device_set_appearance',
  'device_set_location',
  'device_set_permission',
] as const

export type DeviceToolName = (typeof DEVICE_TOOL_NAMES)[number]

export type DeviceElement = { ref: string } | { label: string } | { id: string }
export type DeviceExpectation = Exclude<DeviceElement, { ref: string }> & {
  checked?: boolean
  /** A label visible before the action that must now be absent. */
  goneLabel?: string
}

/** Inputs that can be planned ahead. Only the first step may refer to a previous snapshot. */
export type DeviceStep =
  | { type: 'launch'; app: string }
  | ({ type: 'tap'; long?: boolean } & DeviceElement)
  | ({ type: 'fill'; text: string } & DeviceElement)
  | { type: 'type'; text: string }
  | { type: 'scroll'; direction: 'up' | 'down' | 'left' | 'right' }
  | { type: 'button'; button: Exclude<DeviceButton, 'rotate'> }

export interface DeviceSequence {
  type: 'sequence'
  /** Assigned by the agent host, independent of the transport's per-process call ids. */
  sequenceId: string
  deadline: number
  steps: (DeviceStep & { expect?: DeviceExpectation })[]
}

export interface DeviceSequenceProgress {
  completedSteps: number
  totalSteps: number
  /** One-based index, or the screen read after all inputs succeeded. */
  failedStep?: number | 'snapshot'
  /** An acknowledged input, or a request interrupted before dispatch could be confirmed. */
  inputSent?: true | 'unknown'
}

export type DeviceAction =
  | DeviceStep
  | { type: 'snapshot' }
  | { type: 'tap'; x: number; y: number; long?: boolean }
  | { type: 'swipe'; from: { x: number; y: number }; to: { x: number; y: number } }
  | { type: 'rotate'; orientation: DeviceOrientation }
  | { type: 'screenshot' }
  | { type: 'install'; path: string }
  | { type: 'terminate'; app: string }
  | { type: 'open_url'; url: string }
  | { type: 'logs'; lines: number }
  | { type: 'appearance'; mode: 'light' | 'dark' }
  | { type: 'location'; latitude: number; longitude: number }
  | { type: 'permission'; app: string; permission: string; grant: boolean }

export interface DeviceActionResult {
  text: string
  /** A base64-encoded screenshot (JPEG or PNG; defaults to PNG when `imageMimeType` is omitted). */
  image?: string
  /** Media type of `image` when present. */
  imageMimeType?: 'image/jpeg' | 'image/png'
}

export type DeviceLeaseHolderStatus = SessionStatus | 'archived' | 'missing' | 'external'

export interface DeviceLeaseHolder {
  sessionId: string
  title: string | null
  status: DeviceLeaseHolderStatus
  /** True when the session is actively starting, running, awaiting permission, or doing background work. */
  running: boolean
  /** True when any window or paired client currently displays this session in front. */
  showing: boolean
  /** True when the session is archived, deleted/missing, or a disconnected external MCP session. */
  ended: boolean
}

export interface DeviceLeaseReclaim {
  /** Expected current lease holder session ID (atomic compare-and-swap guard). */
  sessionId: string
  /**
   * `ended`: holder session is archived, deleted, or disconnected (orphan lease; any device kind).
   * `idle_virtual`: holder is an unarchived, non-running, unwatched session holding a simulator or emulator.
   */
  reason: 'ended' | 'idle_virtual'
}

/** What the agent host asks of the device host for one tool call. */
export type DeviceCall =
  | { kind: 'list'; sessionId: string }
  | {
      kind: 'open'
      sessionId: string
      agentName: string
      deviceId: string
      /** The attachment an agent saw when asking to use a running virtual phone. */
      leaseId?: string
      /** Optional atomic lease reclamation when the expected holder is ended or idle/unwatched. */
      reclaimFrom?: DeviceLeaseReclaim
    }
  | { kind: 'close'; sessionId: string; deviceId: string; shutdown: boolean; leaseId?: string }
  | { kind: 'reclaim_ended'; sessionIds: string[] }
  | { kind: 'cancel_sequence'; sessionId: string; deviceId: string; sequenceId: string }
  | {
      kind: 'action'
      sessionId: string
      agentName: string
      deviceId: string
      /** An AVD or desktop grant applies only to the attachment the user approved. */
      leaseId?: string
      action: DeviceAction | DeviceSequence
      /** The agent's own folder, where relative app paths are resolved. */
      projectPath: string | null
    }

export type DeviceCallAnswer = (
  | { result: DeviceActionResult & { value?: unknown } }
  | { error: { code: DeviceCallErrorCode; message: string; data?: unknown; screen?: string } }
) & { progress?: DeviceSequenceProgress }

export type DeviceCallErrorCode =
  | 'invalid_params'
  | 'not_found'
  | 'busy'
  | 'not_open'
  | 'user_has_control'
  | 'stopped'
  | 'unavailable'
  | 'failed'

export type DeviceAccessDecision = 'session' | 'always' | 'deny'
export type DeviceAccessAnswer = DeviceAccessDecision | 'timeout'

/** Seconds an agent's device call may run before it fails, long enough for an app's first build. */
export const DEVICE_CALL_TIMEOUT_MS = 240_000
/** Leaves room to stop the active command before a 30-second MCP transport timeout. */
export const DEVICE_SEQUENCE_TIMEOUT_MS = 25_000
/** How long the user has to answer a device access request. */
export const DEVICE_ACCESS_WAIT_MS = 120_000
/** Longest-side pixel cap for `device_screenshot` tool payloads. */
export const DEVICE_SCREENSHOT_MAX_SIDE = 1600
/** JPEG encoding quality (0-100) for `device_screenshot` tool payloads. */
export const DEVICE_SCREENSHOT_JPEG_QUALITY = 85
