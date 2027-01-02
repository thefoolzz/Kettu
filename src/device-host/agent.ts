// Agents' actions on devices, carried out by agent-device (MIT): one of its sessions per Kettu
// session and device, its state in Kettu's data folder, its update notice off. Kettu runs only the
// commands it builds here from checked arguments.

import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { createHash } from 'node:crypto'
import { open, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { deleteEnv, getEnv, type Env } from '../agent-host/find-command'
import { raceAbort } from '../agent-host/race-abort'
import type {
  DeviceAction,
  DeviceActionResult,
  DeviceElement,
  DeviceStep,
} from '@shared/device-agent'
import { DESKTOP_DEVICES } from '@shared/device-host'
import type { Platform } from '@shared/platform'
import {
  classifyAndroidFailure,
  detectSilentAndroidActionFailure,
  extractAndroidDiagnosticLogPath,
} from './android-diagnostics'
import {
  ANDROID_QUIET_MS,
  readBackAndroid,
  ReadbackError,
  type AndroidObservation,
} from './android-readback'
import { run as runCommand, type FoundDevice, type Tools } from './discovery'
import {
  classifyPhysicalIosRunnerFailure,
  findDevelopmentTeam,
  parseAgentDeviceFailureJson,
  readRunnerLogTail,
  type PhysicalIosRunnerProbeResult,
  type PhysicalIosRunnerProblem,
} from './ios-physical-setup'
import { nodeCommand, packageRoot } from './runtime'
import {
  compressDeviceScreenshotFile,
  type CompressedDeviceScreenshot,
} from './screenshot-compress'

const COMMAND_TIMEOUT_MS = 180_000
// Android takes several accessibility captures per action. Keep the diff and its pinned refs,
// shortening only the time an unchanged tree must stay quiet between captures.
const ANDROID_SETTLE = ['--settle', '--settle-quiet', String(ANDROID_QUIET_MS)]
// After launch, require matching node positions across at least two fresh samples.
const ANDROID_LAUNCH_QUIET_MS = 25
const ANDROID_LAUNCH_TIMEOUT_MS = 3_500
const PROBE_TIMEOUT_MS = 120_000
const ABORT_KILL_GRACE_MS = 2_000
// Android close can wait up to 10 s for each of three process and foreground checks.
const SESSION_CLOSE_TIMEOUT_MS = 35_000
const DISPOSE_CLOSE_TIMEOUT_MS = 2_000
const DAEMON_STOP_TIMEOUT_MS = 4_000
const DAEMON_REAP_WAIT_MS = 1_500
const DAEMON_REAP_KILL_WAIT_MS = 500
const DAEMON_REAP_POLL_MS = 50
export const IDLE_DAEMON_MS = 60_000
const MAX_OUTPUT = 512 * 1024
export const LOG_TAIL_INITIAL_BYTES = 64 * 1024
export const LOG_TAIL_MAX_BYTES = MAX_OUTPUT
const SPRINGBOARD = 'com.apple.springboard'
const EMPTY_TOOLS: Pick<Tools, 'adb' | 'emulator'> = { adb: null, emulator: null }
const AGENT_DEVICE_DAEMON_CMD_RE =
  /(?:^|[\\/])dist[\\/]src[\\/](?:internal[\\/])?daemon\.js(?=$|[\s"'])|agent-device[^\n]*daemon\.js(?=$|[\s"'])/i

export class ActionError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly problem: PhysicalIosRunnerProblem | null = null,
  ) {
    super(message)
  }
}

export interface ActionResult extends DeviceActionResult {
  /** Native tap coordinates for the device overlay, before conversion to screen fractions. */
  point?: { x: number; y: number }
}

type DeviceSdk = typeof import('agent-device')
type ClientOptions = NonNullable<Parameters<DeviceSdk['createAgentDeviceClient']>[1]>
type ScreenInput = Extract<DeviceStep, { type: 'tap' | 'fill' | 'scroll' }>
type SettledInput = ScreenInput | { type: 'button'; button: 'back' }

function isScreenInput(action?: DeviceAction): action is ScreenInput {
  return (
    action?.type === 'fill' ||
    action?.type === 'scroll' ||
    (action?.type === 'tap' && !('x' in action))
  )
}

function needsSettle(action: DeviceAction): action is SettledInput {
  return isScreenInput(action) || (action.type === 'button' && action.button === 'back')
}

// A checked readback already waits for a stable screen, even without a video stream.
function needsReadback(context: CommandContext): boolean {
  const next = context.sequence?.next
  return (
    context.pictureBeforeInput != null ||
    !!context.sequence?.expect ||
    next?.type === 'tap' ||
    next?.type === 'fill' ||
    next?.type === 'type'
  )
}

interface SequenceStep extends AndroidObservation {
  first?: boolean
  afterLaunch?: boolean
  /** Preserve dispatch evidence even if the input or its screen check is interrupted. */
  dispatched?: (result: ActionResult | 'unknown') => void
}

/** A successful reply can race with Stop. Record the input before leaving the step. */
function checkAfterCommand(signal: AbortSignal, input?: SequenceStep): void {
  if (!signal.aborted) return
  input?.dispatched?.({ text: 'Done.' })
  throw new ActionError('stopped', 'The user stopped the agent')
}

interface CommandContext {
  device: FoundDevice
  signal: AbortSignal
  sequence?: SequenceStep
  opening?: { session: string; sessionId: string }
  /** Captured again right at SDK dispatch, after session lookup and control waits. */
  pictureBeforeInput?: number | null
}

interface OpenSession {
  sessionId: string
  device: FoundDevice
  /** Undefined while usable, null after an unconfirmed close that must be retried. */
  closing?: Promise<boolean> | null
}

interface InputEvidence {
  selector?: string
  message?: string
  warning?: string
  hint?: string
  x?: number
  y?: number
  verification?: unknown
  targetIdentity?: unknown
  settle?: { settled: boolean; hint?: string }
}

function sequenceInputResult(
  device: FoundDevice,
  action: DeviceAction,
  result: InputEvidence | undefined,
  stderr?: string,
  liveReadback = false,
): ActionResult {
  if (device.platform === 'android') {
    // The selector echoed by a successful tap and the screen diff can look like shell errors.
    const message = result?.selector
      ? result.message?.replace(result.selector, '')
      : result?.message
    const status = [message, result?.warning, result?.hint, result?.settle?.hint]
      .filter(Boolean)
      .join('\n')
    const silent = classifyAndroidFailure({ stdout: status, stderr })
    if (silent) throw new ActionError(silent.code, 'Android input failed.')
  }
  if (result?.verification === 'unconfirmed' || result?.targetIdentity === 'unverified') {
    throw new ActionError('unconfirmed_fill', 'The field or its contents could not be verified.')
  }
  if (!result || ((!liveReadback || result.settle) && result.settle?.settled !== true)) {
    throw new ActionError('unsettled', 'The screen did not settle after the action.')
  }
  if (action.type === 'tap' && typeof result.x === 'number' && typeof result.y === 'number') {
    return { text: 'Done.', point: { x: result.x, y: result.y } }
  }
  return { text: 'Done.' }
}

function commandErrorCode(code?: string | null, message?: string | null): string {
  // agent-device reports these as COMMAND_FAILED and includes the private selector in the text.
  if (message?.startsWith('Selector did not match')) return 'TARGET_NOT_FOUND'
  if (message?.startsWith('Selector did not resolve uniquely')) return 'AMBIGUOUS_MATCH'
  return code && /^[A-Z][A-Z_0-9]{0,63}$/.test(code) ? code : 'command_failed'
}

function cli(): string {
  return path.join(packageRoot('agent-device'), 'bin', 'agent-device.mjs')
}

function elementArgument(element: DeviceElement): string {
  if ('ref' in element) return element.ref
  // agent-device uses JSON escapes in quoted selector values. Keep operators like || literal.
  if ('label' in element) return `label=${JSON.stringify(element.label)}`
  return `id=${JSON.stringify(element.id)}`
}

function textArguments(text: string, ...options: string[]): string[] {
  // The CLI treats everything after -- as text, including the session option if it follows.
  return text.startsWith('-') ? [...options, '--', text] : [text, ...options]
}

interface Output {
  code: number | null
  stdout: string
  stderr: string
}

export interface AgentDeviceEnvInput {
  base: Env
  dataDir: string
  tools: Pick<Tools, 'adb' | 'emulator'>
  platform: Platform
  iosTeamId?: string | null
}

export interface AgentActionsOptions {
  /** Idle delay before stopping the background agent-device daemon after the last session closes. */
  idleDaemonMs?: number
  /** Injectable CLI runner for deterministic unit tests. */
  execCli?: (args: string[], signal: AbortSignal, env: Env, timeoutMs: number) => Promise<Output>
  /** Injectable transport for the daemon protocol, without starting any devices. */
  deviceTransport?: ClientOptions['transport']
  /** Injectable process spawner for CLI abort/exit lifecycle unit tests. */
  spawnCli?: (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess
  /** Grace period between SIGTERM and SIGKILL when aborting a CLI child process. */
  abortKillGraceMs?: number
  /** Injectable daemon state-file PID reader for unit tests. */
  readDaemonPid?: (stateDir: string) => Promise<number | null>
  /** Injectable fallback daemon reaper for unit tests. */
  reapDaemon?: (stateDir: string) => Promise<boolean>
  /** Injectable screenshot compressor for unit tests. */
  compressScreenshot?: (
    filePath: string,
    rawPng: Buffer,
    signal: AbortSignal,
  ) => Promise<CompressedDeviceScreenshot>
  /** Injectable UTF-8 log file reader for cross-platform unit tests. */
  readLogFile?: (filePath: string) => Promise<string>
}

interface ParsedLogsPath {
  file: string | null
  active: boolean | null
  failureMessage: string | null
  structured: boolean
}

const POSIX_LOG_PATH_RE = /(?:^|[\s"'=:])(\/[^\r\n"'`]*?\.log)(?=$|[\s"'`)\],;])/i
const WIN_DRIVE_LOG_PATH_RE = /(?:^|[\s"'=:])([A-Za-z]:[\\/][^\r\n"'`]*?\.log)(?=$|[\s"'`)\],;])/i
const WIN_UNC_LOG_PATH_RE = /(?:^|[\s"'=:])(\\\\[^\r\n"'`]*?\.log)(?=$|[\s"'`)\],;])/i

function nonEmptyTrimmed(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** Parses `agent-device logs path` output (JSON first, then space/Windows-aware plain text). */
function parseLogsPathOutput(stdout: string): ParsedLogsPath {
  const cleaned = stripVTControlCharacters(stdout).trim()
  if (cleaned.startsWith('{')) {
    try {
      const parsed = JSON.parse(cleaned) as Record<string, unknown>
      const data =
        parsed.data && typeof parsed.data === 'object'
          ? (parsed.data as Record<string, unknown>)
          : parsed
      return {
        file: nonEmptyTrimmed(data.path),
        active: typeof data.active === 'boolean' ? data.active : null,
        failureMessage: nonEmptyTrimmed(data.failureMessage) ?? nonEmptyTrimmed(data.failureReason),
        structured: true,
      }
    } catch {
      // Fall through to plain-text path extraction.
    }
  }
  for (const line of cleaned.split(/\r?\n/)) {
    const match =
      WIN_DRIVE_LOG_PATH_RE.exec(line) ??
      WIN_UNC_LOG_PATH_RE.exec(line) ??
      POSIX_LOG_PATH_RE.exec(line)
    if (match?.[1]) {
      return { file: match[1].trim(), active: null, failureMessage: null, structured: false }
    }
  }
  return { file: null, active: null, failureMessage: null, structured: false }
}

/** Strips user-specific paths from log error text before returning or logging it. */
function redactLogPaths(text: string, dataDir: string, extraPaths: readonly string[] = []): string {
  let out = text
  const targets = [...extraPaths, dataDir]
    .filter((entry) => entry.length > 0)
    .sort((a, b) => b.length - a.length)
  for (const target of targets) {
    out = out.split(target).join('<path>')
    const alt = target.includes('\\') ? target.replace(/\\/g, '/') : target.replace(/\//g, '\\')
    if (alt !== target) out = out.split(alt).join('<path>')
  }
  out = out.replace(/[A-Za-z]:[\\/][^\r\n"'`]*?\.log/gi, '<log-file>')
  out = out.replace(/\\\\[^\r\n"'`]*?\.log/gi, '<log-file>')
  out = out.replace(/\/[^\r\n"'`]*?\.log/gi, '<log-file>')
  return out.trim()
}

/** Formats an fs readFile error without leaking Node's embedded filesystem path. */
function formatLogReadReason(error: unknown, dataDir: string, file: string): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  switch (code) {
    case 'EACCES':
    case 'EPERM':
      return 'permission denied'
    case 'EISDIR':
      return 'log path points to a directory'
    case 'ENOENT':
      return 'log file not found'
    case 'EBUSY':
      return 'log file is busy'
    case 'ENOTDIR':
      return 'invalid log directory path'
    default:
      if (typeof code === 'string' && code.length > 0) return `filesystem error (${code})`
      return (
        redactLogPaths(error instanceof Error ? error.message : String(error), dataDir, [file]) ||
        'unknown read error'
      )
  }
}

export interface ReapDaemonDeps {
  platform?: Platform
  env?: Env
  readCommand?: (pid: number) => Promise<string | null>
  signal?: (pid: number, sig: NodeJS.Signals | 0) => boolean
  sleep?: (ms: number) => Promise<void>
  termWaitMs?: number
  killWaitMs?: number
}

export function agentDeviceStateDir(
  dataDir: string,
  platform: Platform = process.platform,
): string {
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  return pathApi.join(dataDir, 'agent-device')
}

export function isAgentDeviceDaemonCommand(command: string): boolean {
  return AGENT_DEVICE_DAEMON_CMD_RE.test(command.trim())
}

/** Reads the PID recorded in `<stateDir>/daemon.json`, or null when absent/unusable. */
export async function readAgentDeviceDaemonPid(stateDir: string): Promise<number | null> {
  const infoPath = path.join(stateDir, 'daemon.json')
  const raw = await readFile(infoPath, 'utf8').catch(() => null)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { pid?: unknown }
    const pid = parsed?.pid
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid) {
      return null
    }
    return pid
  } catch {
    return null
  }
}

function defaultSignal(pid: number, sig: NodeJS.Signals | 0): boolean {
  try {
    process.kill(pid, sig)
    return true
  } catch {
    return false
  }
}

async function defaultReadCommand(
  pid: number,
  platform: Platform,
  env: Env,
): Promise<string | null> {
  if (platform === 'win32') return null
  const psBin = platform === 'darwin' ? '/bin/ps' : 'ps'
  const out = await runCommand(psBin, ['-ww', '-o', 'command=', '-p', String(pid)], env).catch(
    () => null,
  )
  const trimmed = out?.trim()
  return trimmed ? trimmed : null
}

async function waitProcessExit(
  pid: number,
  waitMs: number,
  signal: (pid: number, sig: NodeJS.Signals | 0) => boolean,
  sleep: (ms: number) => Promise<void>,
): Promise<boolean> {
  for (let waited = 0; waited < waitMs; waited += DAEMON_REAP_POLL_MS) {
    if (!signal(pid, 0)) return true
    await sleep(Math.min(DAEMON_REAP_POLL_MS, waitMs - waited))
  }
  return !signal(pid, 0)
}

/**
 * Safety-net reaper for `<stateDir>/daemon.json`: removes stale records whose PID is gone, and
 * terminates a still-running `agent-device` `daemon.js` process only after verifying its command.
 */
export async function reapAgentDeviceDaemonByStateFile(
  stateDir: string,
  log: (message: string) => void,
  deps: ReapDaemonDeps = {},
): Promise<boolean> {
  const infoPath = path.join(stateDir, 'daemon.json')
  const pid = await readAgentDeviceDaemonPid(stateDir)
  if (pid === null) return false
  const signal = deps.signal ?? defaultSignal
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  if (!signal(pid, 0)) {
    await rm(infoPath, { force: true }).catch(() => undefined)
    return false
  }
  const platform = deps.platform ?? process.platform
  const command = deps.readCommand
    ? await deps.readCommand(pid)
    : await defaultReadCommand(pid, platform, deps.env ?? process.env)
  if (!command || !isAgentDeviceDaemonCommand(command)) {
    log(`Refused to signal pid ${pid} from agent-device daemon.json: command did not match daemon`)
    return false
  }
  log(`Stopping leftover agent-device daemon ${pid}`)
  const termWaitMs = deps.termWaitMs ?? DAEMON_REAP_WAIT_MS
  const killWaitMs = deps.killWaitMs ?? DAEMON_REAP_KILL_WAIT_MS
  if (signal(pid, 'SIGTERM')) {
    const exited = await waitProcessExit(pid, termWaitMs, signal, sleep)
    if (!exited && signal(pid, 'SIGKILL')) {
      await waitProcessExit(pid, killWaitMs, signal, sleep)
    }
  }
  if (signal(pid, 0)) return false
  await rm(infoPath, { force: true }).catch(() => undefined)
  return true
}

function setEnv(env: Env, name: string, value: string, platform: Platform): void {
  deleteEnv(env, name, platform)
  env[name] = value
}

function readPathEnv(env: Env, platform: Platform): string | undefined {
  const primary = getEnv(env, 'PATH', platform)
  if (platform !== 'win32') return primary
  const values: string[] = []
  if (primary) values.push(primary)
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === 'PATH' && value && !values.includes(value)) {
      values.push(value)
    }
  }
  return values.length > 0 ? values.join(path.win32.delimiter) : undefined
}

function uniqueToolDirs(dirs: string[], platform: Platform): string[] {
  const seen = new Set<string>()
  const unique: string[] = []
  for (const dir of dirs) {
    const key = platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(dir)
  }
  return unique
}

/**
 * Builds the environment for spawning `agent-device`, preserving case-insensitive variables such
 * as `Path` on Windows and isolating daemon state inside Kettu's data directory.
 */
export function buildAgentDeviceEnv(input: AgentDeviceEnvInput): Env {
  const { base, dataDir, tools, platform, iosTeamId } = input
  const pathApi = platform === 'win32' ? path.win32 : path.posix
  const stateDir = agentDeviceStateDir(dataDir, platform)
  const env: Env = { ...base }

  setEnv(env, 'AGENT_DEVICE_HOME', stateDir, platform)
  setEnv(env, 'AGENT_DEVICE_STATE_DIR', stateDir, platform)
  setEnv(env, 'AGENT_DEVICE_NO_UPDATE_NOTIFIER', '1', platform)
  // A device-only open has no app bundle. Our agent-device patch keeps its helper until
  // the daemon closes this device's session, just as it does for an app-bound session.
  setEnv(env, 'KETTU_ANDROID_DEVICE_SESSION', '1', platform)

  // agent-device looks for adb on PATH; an SDK Kettu found elsewhere, as Homebrew's, joins it.
  const dirs = uniqueToolDirs(
    [tools.adb, tools.emulator]
      .filter((file): file is string => !!file)
      .map((file) => pathApi.dirname(file)),
    platform,
  )
  if (dirs.length > 0) {
    const existingPath = readPathEnv(base, platform)
    setEnv(env, 'PATH', [...dirs, existingPath].filter(Boolean).join(pathApi.delimiter), platform)
    const sdk = tools.adb ? pathApi.dirname(pathApi.dirname(tools.adb)) : null
    if (
      sdk &&
      !getEnv(env, 'ANDROID_HOME', platform) &&
      !getEnv(env, 'ANDROID_SDK_ROOT', platform)
    ) {
      setEnv(env, 'ANDROID_HOME', sdk, platform)
    }
  }

  if (iosTeamId) {
    setEnv(env, 'AGENT_DEVICE_IOS_TEAM_ID', iosTeamId, platform)
  }

  return env
}

/** Decodes a tail slice starting mid-file without producing leading replacement characters. */
function decodeUtf8Tail(buffer: Buffer, fromMidFile: boolean): string {
  let start = 0
  if (fromMidFile) {
    // Skip any UTF-8 continuation bytes (10xxxxxx) left over from a split multi-byte character.
    while (start < buffer.length && (buffer[start]! & 0xc0) === 0x80) start += 1
  }
  return buffer.subarray(start).toString('utf8')
}

function countNewlines(text: string): number {
  let count = 0
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) count += 1
  return count
}

function formatBoundedTail(
  rawText: string,
  targetLines: number,
  fromMidFile: boolean,
  readBytes: number,
  totalBytes: number,
): { text: string; truncated: boolean; totalBytes: number } {
  if (rawText.length === 0) return { text: '', truncated: false, totalBytes }
  let body = rawText
  let truncated = false
  if (fromMidFile) {
    const firstNewline = body.indexOf('\n')
    if (firstNewline === -1) {
      truncated = true
    } else {
      body = body.slice(firstNewline + 1)
      if (countNewlines(body) + 1 < targetLines) truncated = true
    }
  }
  const lines = body.split('\n')
  const tail = lines.slice(-targetLines).join('\n')
  if (!truncated) return { text: tail, truncated: false, totalBytes }
  const notice = `[truncated: showing tail (${readBytes} of ${totalBytes} bytes)]`
  return { text: tail.length > 0 ? `${notice}\n${tail}` : notice, truncated: true, totalBytes }
}

/**
 * Reads at most `maxBytes` from the end of `filePath` to return the last `lines` lines without
 * loading multi-hundred-MB log files into memory.
 */
export async function readBoundedLogTail(
  filePath: string,
  lines: number,
  maxBytes = LOG_TAIL_MAX_BYTES,
): Promise<{ text: string; truncated: boolean; totalBytes: number }> {
  const targetLines = Math.max(1, Math.floor(lines))
  const byteCap = Math.max(1, Math.floor(maxBytes))
  const handle = await open(filePath, 'r')
  try {
    const stats = await handle.stat()
    if (stats.isDirectory()) {
      throw Object.assign(
        new Error(`EISDIR: illegal operation on a directory, read '${filePath}'`),
        {
          code: 'EISDIR',
        },
      )
    }
    const totalBytes = stats.size
    if (totalBytes <= 0) return { text: '', truncated: false, totalBytes: 0 }

    const maxReadable = Math.min(totalBytes, byteCap)
    let windowBytes = Math.min(maxReadable, Math.max(LOG_TAIL_INITIAL_BYTES, targetLines * 256))
    let decoded = ''
    let offset = 0
    let bytesRead = 0

    for (;;) {
      offset = totalBytes - windowBytes
      const buffer = Buffer.allocUnsafe(windowBytes)
      let filled = 0
      while (filled < windowBytes) {
        const res = await handle.read(buffer, filled, windowBytes - filled, offset + filled)
        if (res.bytesRead === 0) break
        filled += res.bytesRead
      }
      bytesRead = filled
      decoded = decodeUtf8Tail(buffer.subarray(0, filled), offset > 0)
      const neededNewlines = offset > 0 ? targetLines : targetLines - 1
      if (offset === 0 || windowBytes >= maxReadable || countNewlines(decoded) >= neededNewlines) {
        break
      }
      windowBytes = Math.min(maxReadable, windowBytes * 2)
    }

    return formatBoundedTail(decoded, targetLines, offset > 0, bytesRead, totalBytes)
  } finally {
    await handle.close()
  }
}

export class AgentActions {
  /** The sessions agent-device has open, so the first action on a device opens one. */
  private readonly opened = new Map<string, OpenSession>()
  private readonly closeController = new AbortController()
  /** Sessions where `logs start` has already been invoked so missing files do not loop forever. */
  private readonly logsStarted = new Set<string>()
  private readonly idleDaemonMs: number
  private readonly readDaemonPid: (stateDir: string) => Promise<number | null>
  private readonly reapDaemon: (stateDir: string) => Promise<boolean>
  private readonly compressScreenshot: (
    filePath: string,
    rawPng: Buffer,
    signal: AbortSignal,
  ) => Promise<CompressedDeviceScreenshot>
  private readonly readLogFileOverride?: (filePath: string) => Promise<string>
  private inFlight = 0
  private daemonUsed = false
  private disposed = false
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private staleCleanup: Promise<void> | null = null
  private stopping: Promise<void> | null = null

  constructor(
    private readonly dataDir: string,
    private readonly env: () => Promise<Env>,
    private readonly tools: () => Promise<Tools>,
    private readonly log: (message: string) => void,
    private readonly platform: Platform = process.platform,
    private readonly options: AgentActionsOptions = {},
  ) {
    this.idleDaemonMs = options.idleDaemonMs ?? IDLE_DAEMON_MS
    this.readDaemonPid = options.readDaemonPid ?? readAgentDeviceDaemonPid
    this.reapDaemon =
      options.reapDaemon ??
      (async (stateDir: string) => {
        const base = await this.env().catch(() => process.env)
        return reapAgentDeviceDaemonByStateFile(stateDir, this.log, {
          platform: this.platform,
          env: base,
        })
      })
    this.compressScreenshot =
      options.compressScreenshot ??
      ((filePath, rawPng, signal) =>
        compressDeviceScreenshotFile(filePath, rawPng, { platform: this.platform, signal }))
    this.readLogFileOverride = options.readLogFile
  }

  async run(
    sessionId: string,
    device: FoundDevice,
    action: DeviceAction,
    signal: AbortSignal,
    sequence?: SequenceStep,
  ): Promise<ActionResult> {
    this.clearIdleTimer()
    this.inFlight += 1
    this.daemonUsed = true
    try {
      await this.waitForDaemonTransitions()
      const session = this.sessionName(sessionId, device)
      // Consecutive turns can use the same desktop phone. Never carry refs or logs across chats.
      for (const [previous, entry] of this.opened) {
        if (entry.device.id !== device.id) continue
        if (entry.sessionId === sessionId && entry.closing === undefined) continue
        if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
        const closed = await raceAbort(this.closeEntry(previous, entry), signal).catch(() => false)
        if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
        if (!closed)
          throw new ActionError('DEVICE_IN_USE', 'The previous device session is still closing.')
      }
      const observe =
        device.platform === 'android' && action.type !== 'snapshot' ? sequence : undefined
      const context: CommandContext = {
        device,
        signal,
        sequence,
        pictureBeforeInput: observe?.frame?.(),
      }
      const result = await this.dispatch(session, sessionId, action, context)
      if (observe && needsReadback(context)) {
        observe.dispatched?.(result)
        try {
          await this.verifyAndroidScreen(session, context, observe)
        } catch (error) {
          if (error instanceof ActionError && error.code !== 'manual_input' && !signal.aborted) {
            throw new ReadbackError('Unable to verify the new screen.')
          }
          throw error
        }
      }
      return result
    } finally {
      this.inFlight -= 1
      this.maybeScheduleIdleStop()
    }
  }

  private async dispatch(
    session: string,
    sessionId: string,
    action: DeviceAction,
    context: CommandContext,
  ): Promise<ActionResult> {
    const { device, sequence, signal } = context
    const selector = this.selector(device)
    const open = (args: string[]) =>
      this.cli(['open', ...args], { ...context, opening: { session, sessionId } })
    if (action.type === 'launch') {
      // Only skip the initial tree when the next input will wait for stable targets.
      if (
        device.platform === 'android' &&
        this.opened.has(session) &&
        isScreenInput(sequence?.next)
      ) {
        return await this.androidStep(session, context, action)
      }
      const out = await open([action.app, ...selector, '--session', session, '--relaunch'])
      return { text: this.text(out) }
    }
    if (action.type === 'open_url') {
      const out = await open([action.url, ...selector, '--session', session])
      return { text: this.text(out) }
    }
    if (action.type === 'install') {
      const out = await this.cli(
        ['install', action.path, ...selector, '--session', session],
        context,
      )
      return { text: this.text(out) }
    }
    if (!this.opened.has(session)) await open([...selector, '--session', session])
    if (sequence && device.platform === 'android' && needsSettle(action)) {
      return await this.androidStep(session, context, action)
    }
    const settle = device.platform === 'android' ? ANDROID_SETTLE : ['--settle']
    switch (action.type) {
      case 'snapshot': {
        // The previous tree may have been discarded by a sequence or cut short in a batch.
        const args = ['snapshot', '-i', '--force-full', '--session', session]
        let out = await this.cli(args, context, true)
        // An iOS session follows one app; reading the screen with none open reads the home screen.
        if (
          out.code !== 0 &&
          /requires an active app session|No foreground app/.test(out.stdout + out.stderr)
        ) {
          await open([SPRINGBOARD, '--session', session])
          out = await this.cli(args, context)
        } else if (out.code !== 0) {
          throw await this.failure(out, device)
        }
        return { text: this.text(out) }
      }
      case 'tap': {
        const target =
          'x' in action ? [String(action.x), String(action.y)] : [elementArgument(action)]
        const verb = action.long ? 'longpress' : 'press'
        return await this.runInputAction(
          [verb, ...target, ...settle, '--session', session],
          action,
          context,
        )
      }
      case 'fill':
        return await this.runInputAction(
          [
            'fill',
            elementArgument(action),
            ...textArguments(action.text, ...settle, '--session', session),
          ],
          action,
          context,
        )
      case 'type':
        // Later steps have already checked focus during the previous action's readback.
        if (sequence?.first && device.platform === 'android') {
          await this.verifyAndroidScreen(
            session,
            { device, signal },
            {
              gate: sequence.gate,
              next: action,
            },
          )
        }
        return await this.runInputAction(
          ['type', ...textArguments(action.text, '--session', session)],
          action,
          context,
        )
      case 'scroll':
        return await this.runInputAction(
          ['scroll', action.direction, ...settle, '--session', session],
          action,
          context,
        )
      case 'swipe':
        return await this.runInputAction(
          [
            'gesture',
            'pan',
            String(action.from.x),
            String(action.from.y),
            String(action.to.x - action.from.x),
            String(action.to.y - action.from.y),
            '--session',
            session,
          ],
          action,
          context,
        )
      case 'button': {
        const args =
          action.button === 'home'
            ? ['home']
            : action.button === 'back'
              ? ['back']
              : action.button === 'recents'
                ? ['app-switcher']
                : [
                    'hardware-button',
                    action.button === 'lock'
                      ? 'power'
                      : action.button === 'volumeUp'
                        ? 'volume-up'
                        : 'volume-down',
                  ]
        if (sequence && action.button === 'back') args.push(...settle)
        return await this.runInputAction([...args, '--session', session], action, context)
      }
      case 'rotate':
        return {
          text: this.text(
            await this.cli(
              ['orientation', action.orientation.replace(/_/g, '-'), '--session', session],
              context,
            ),
          ),
        }
      case 'terminate':
        return {
          text: this.text(await this.cli(['close', action.app, '--session', session], context)),
        }
      case 'logs': {
        const out = await this.cli(['logs', 'path', '--session', session, '--json'], context, true)
        if (out.code !== 0) {
          const detail =
            redactLogPaths((out.stderr || out.stdout).trim(), this.dataDir) || 'command failed'
          throw new ActionError('logs', `Could not get device log path: ${detail}`)
        }
        const info = parseLogsPathOutput(out.stdout)
        const alreadyActive = info.active === true || this.logsStarted.has(session)
        if (info.file) {
          try {
            const text = this.readLogFileOverride
              ? await this.readLogFileOverride(info.file).then((raw) => {
                  if (raw.length === 0) return ''
                  const rawBytes = Buffer.byteLength(raw, 'utf8')
                  if (rawBytes <= LOG_TAIL_MAX_BYTES) {
                    return raw.split('\n').slice(-action.lines).join('\n')
                  }
                  const tailBuf = Buffer.from(raw, 'utf8').subarray(-LOG_TAIL_MAX_BYTES)
                  return formatBoundedTail(
                    decodeUtf8Tail(tailBuf, true),
                    Math.max(1, Math.floor(action.lines)),
                    true,
                    tailBuf.length,
                    rawBytes,
                  ).text
                })
              : (await readBoundedLogTail(info.file, action.lines)).text
            if (text.length > 0) {
              return { text }
            }
            if (alreadyActive) {
              if (info.failureMessage) {
                const detail = redactLogPaths(info.failureMessage, this.dataDir, [info.file])
                throw new ActionError('logs', `Could not read device logs: ${detail}`)
              }
              return { text: 'Log capture is active, but no log lines have been written yet.' }
            }
          } catch (error) {
            const errCode = (error as NodeJS.ErrnoException | null)?.code
            if (errCode !== 'ENOENT') {
              const reason = formatLogReadReason(error, this.dataDir, info.file)
              this.log(`Could not read device logs: ${reason}`)
              throw new ActionError('logs', `Could not read device logs: ${reason}.`)
            }
            if (alreadyActive) {
              const reason = info.failureMessage
                ? redactLogPaths(info.failureMessage, this.dataDir, [info.file])
                : 'log file was not created even though log capture was started'
              this.log(`Could not read device logs: ${reason}`)
              throw new ActionError('logs', `Could not read device logs: ${reason}.`)
            }
          }
        } else if (alreadyActive || (!info.structured && out.stdout.trim().length > 0)) {
          const reason = info.failureMessage
            ? redactLogPaths(info.failureMessage, this.dataDir)
            : 'could not determine the device log file path'
          this.log(`Could not read device logs: ${reason}`)
          throw new ActionError('logs', `Could not read device logs: ${reason}.`)
        }
        const started = await this.cli(['logs', 'start', '--session', session], context, true)
        if (started.code !== 0) {
          const detail =
            redactLogPaths(
              (started.stderr || started.stdout).trim(),
              this.dataDir,
              info.file ? [info.file] : [],
            ) || 'command failed'
          throw new ActionError('logs', `Could not start device log capture: ${detail}`)
        }
        this.logsStarted.add(session)
        return {
          text: 'Log capture started for the app open in this session. Read the logs again after the app has run.',
        }
      }
      case 'screenshot': {
        const out = await this.cli(['screenshot', '--session', session, '--json'], context)
        const file = (JSON.parse(out.stdout) as { data?: { path?: string } }).data?.path
        if (!file) throw new ActionError('screenshot', 'No screenshot was saved')
        try {
          const png = await readFile(file)
          const compressed = await this.compressScreenshot(file, png, signal)
          if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
          return {
            text: 'Screenshot of the device.',
            image: compressed.bytes.toString('base64'),
            imageMimeType: compressed.mimeType,
          }
        } finally {
          await rm(file, { force: true }).catch(() => undefined)
        }
      }
      case 'appearance':
        return {
          text: this.text(
            await this.cli(['settings', 'appearance', action.mode, '--session', session], context),
          ),
        }
      case 'location':
        return {
          text: this.text(
            await this.cli(
              [
                'settings',
                'location',
                'set',
                String(action.latitude),
                String(action.longitude),
                '--session',
                session,
              ],
              context,
            ),
          ),
        }
      case 'permission':
        return {
          text: this.text(
            await this.cli(
              [
                'settings',
                'permission',
                action.grant ? 'grant' : 'deny',
                action.permission,
                '--app',
                action.app,
                '--session',
                session,
              ],
              context,
            ),
          ),
        }
    }
  }

  /** Closes the agent-device session for one device when a session closes or hands it off. */
  closeDevice(sessionId: string, deviceId: string): Promise<void> {
    return this.closeSessions(
      (entry) =>
        entry.device.id === deviceId &&
        (sessionId === DESKTOP_DEVICES || entry.sessionId === sessionId),
    )
  }

  /** Ends the agent-device sessions of a Kettu session, leaving the devices as they are. */
  endSession(sessionId: string): Promise<void> {
    return this.endSessions([sessionId])
  }

  /** Ends agent-device sessions for every ended Kettu session. */
  async endSessions(sessionIds: readonly string[]): Promise<void> {
    const ended = new Set(sessionIds)
    await this.closeSessions((entry) => ended.has(entry.sessionId))
  }

  /**
   * Stops an orphaned `agent-device` daemon left behind by an earlier dead Kettu run in this data
   * folder. No-op when no `daemon.json` exists or the current instance already started using it.
   */
  cleanupStaleDaemon(): Promise<void> {
    if (this.disposed || this.daemonUsed || this.inFlight > 0 || this.opened.size > 0) {
      return Promise.resolve()
    }
    if (this.staleCleanup) return this.staleCleanup
    const run = (async () => {
      const stateDir = agentDeviceStateDir(this.dataDir, this.platform)
      const pid = await this.readDaemonPid(stateDir)
      if (pid === null) return
      this.log(`Cleaning up stale agent-device daemon (pid ${pid}) from previous run`)
      await this.stopDaemonProcess(stateDir)
    })().finally(() => {
      if (this.staleCleanup === run) this.staleCleanup = null
    })
    this.staleCleanup = run
    return run
  }

  /** Cleanly shuts down the background `agent-device` daemon in Kettu's state directory. */
  stopDaemon(): Promise<void> {
    this.clearIdleTimer()
    if (this.stopping) return this.stopping
    const run = (async () => {
      const stateDir = agentDeviceStateDir(this.dataDir, this.platform)
      const hasStateFile = (await this.readDaemonPid(stateDir)) !== null
      if (!this.daemonUsed && !hasStateFile) return
      if (!(await this.stopDaemonProcess(stateDir))) return
      for (const [session, entry] of this.opened) {
        if (entry.closing === null) this.forgetSession(session)
      }
      if (this.inFlight === 0 && this.opened.size === 0) this.daemonUsed = false
    })().finally(() => {
      if (this.stopping === run) this.stopping = null
    })
    this.stopping = run
    return run
  }

  /** Closes any remaining agent-device sessions and stops the background daemon. */
  async dispose(): Promise<void> {
    this.disposed = true
    this.clearIdleTimer()
    if (this.staleCleanup) await this.staleCleanup.catch(() => undefined)
    // An existing handoff can outlast the entire time the app gives this host to shut down.
    const timer = setTimeout(() => this.closeController.abort(), DISPOSE_CLOSE_TIMEOUT_MS)
    try {
      await this.closeSessions(() => true)
    } finally {
      clearTimeout(timer)
    }
    await this.stopDaemon()
  }

  /**
   * Prepares and health-checks the XCTest runner on a physical iOS device to verify signing,
   * developer trust and Enable UI Automation.
   */
  async probeIosRunner(
    device: FoundDevice,
    signal: AbortSignal,
  ): Promise<PhysicalIosRunnerProbeResult> {
    if (device.platform !== 'ios' || device.kind !== 'physical') return { ok: true }
    this.clearIdleTimer()
    this.inFlight += 1
    this.daemonUsed = true
    try {
      await this.waitForDaemonTransitions()
      const out = await this.cli(
        ['prepare', 'ios-runner', '--platform', 'ios', '--udid', device.target, '--json'],
        { signal, device },
        true,
        PROBE_TIMEOUT_MS,
      )
      if (out.code === 0) return { ok: true }
      const diagnostic = parseAgentDeviceFailureJson(out.stdout, out.stderr)
      if (diagnostic.logPath) {
        diagnostic.logTail = await readRunnerLogTail(diagnostic.logPath, this.dataDir)
      }
      const problem = classifyPhysicalIosRunnerFailure(diagnostic)
      const message =
        diagnostic.message || out.stderr.trim() || out.stdout.trim() || 'Runner check failed'
      return { ok: false, problem, message }
    } catch (error) {
      if (error instanceof ActionError && error.code === 'stopped') {
        return { ok: false, problem: null, message: error.message }
      }
      const message = error instanceof Error ? error.message : String(error)
      return {
        ok: false,
        problem: classifyPhysicalIosRunnerFailure({ message }),
        message,
      }
    } finally {
      this.inFlight -= 1
      this.maybeScheduleIdleStop()
    }
  }

  private forgetSession(session: string): void {
    this.opened.delete(session)
    this.logsStarted.delete(session)
  }

  private async closeSessions(matches: (entry: OpenSession) => boolean): Promise<void> {
    const pending: Promise<boolean>[] = []
    for (const [session, entry] of this.opened) {
      if (matches(entry)) pending.push(this.closeEntry(session, entry))
    }
    await Promise.all(pending)
  }

  private closeEntry(session: string, entry: OpenSession): Promise<boolean> {
    if (entry.closing) return entry.closing
    const { signal } = this.closeController
    if (signal.aborted) return Promise.resolve(false)
    this.inFlight += 1
    // The daemon retains the claim on a failed close. Share the attempt with a new owner,
    // even when the caller that started cleanup has already gone away.
    const close = this.cli(
      ['close', '--session', session, '--json'],
      { signal, device: entry.device },
      true,
      SESSION_CLOSE_TIMEOUT_MS,
    )
    entry.closing = raceAbort(close, signal)
      .then(
        (out) =>
          out.code === 0 ||
          parseAgentDeviceFailureJson(out.stdout, out.stderr).code === 'SESSION_NOT_FOUND',
        () => false,
      )
      .then((closed) => {
        if (this.opened.get(session) === entry) {
          if (closed) this.forgetSession(session)
          else entry.closing = null
        }
        this.inFlight -= 1
        this.maybeScheduleIdleStop()
        return closed
      })
    return entry.closing
  }

  private canStopDaemon(): boolean {
    return (
      !this.disposed &&
      this.daemonUsed &&
      this.inFlight === 0 &&
      [...this.opened.values()].every((entry) => entry.closing === null)
    )
  }

  private async waitForDaemonTransitions(): Promise<void> {
    if (this.staleCleanup) await this.staleCleanup.catch(() => undefined)
    if (this.stopping) await this.stopping.catch(() => undefined)
  }

  private clearIdleTimer(): void {
    if (!this.idleTimer) return
    clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private maybeScheduleIdleStop(): void {
    if (this.idleTimer || !this.canStopDaemon()) return
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null
      if (!this.canStopDaemon()) return
      void this.stopDaemon().catch((error: unknown) => {
        this.log(`Cannot stop idle agent-device daemon: ${String(error)}`)
      })
    }, this.idleDaemonMs)
    this.idleTimer.unref?.()
  }

  private async stopDaemonProcess(stateDir: string): Promise<boolean> {
    const base = await this.env().catch(() => process.env)
    const env = buildAgentDeviceEnv({
      base,
      dataDir: this.dataDir,
      tools: EMPTY_TOOLS,
      platform: this.platform,
    })
    const out = await this.execCli(
      ['daemon', 'stop', '--clean', '--state-dir', stateDir, '--json'],
      new AbortController().signal,
      env,
      DAEMON_STOP_TIMEOUT_MS,
    ).catch((error: unknown) => {
      this.log(`agent-device daemon stop failed: ${String(error)}`)
      return null
    })
    const reaped = await this.reapDaemon(stateDir).catch((error: unknown) => {
      this.log(`agent-device fallback daemon reap failed: ${String(error)}`)
      return false
    })
    return reaped || (out?.code === 0 && (await this.readDaemonPid(stateDir)) === null)
  }

  private selector(device: FoundDevice): string[] {
    return device.platform === 'ios'
      ? ['--platform', 'ios', '--udid', device.target]
      : ['--platform', 'android', '--serial', device.target]
  }

  private sessionName(sessionId: string, device: FoundDevice): string {
    const hash = createHash('sha256')
      .update(`${sessionId}\0${device.id}`)
      .digest('hex')
      .slice(0, 12)
    return `kettu-${hash}`
  }

  /** Reuse the daemon opened by the CLI without spawning another process for each step. */
  private async androidClient(session: string, { device, signal }: CommandContext) {
    // Load the same unpacked package as the CLI in both Electron and the standalone daemon.
    const entry = path.join(packageRoot('agent-device'), 'dist', 'src', 'index.js')
    const sdk = (await import(pathToFileURL(entry).href)) as DeviceSdk
    const stateDir = agentDeviceStateDir(this.dataDir, this.platform)
    const client = sdk.createAgentDeviceClient(
      { session, stateDir, daemonLifecycle: 'attach' },
      {
        host: {
          cwd: stateDir,
          env: { AGENT_DEVICE_HOME: stateDir, AGENT_DEVICE_STATE_DIR: stateDir },
        },
        transport: this.options.deviceTransport,
      },
    )
    const selection = { platform: 'android' as const, serial: device.target, signal }
    const failed = async (error: unknown, input?: SequenceStep): Promise<never> => {
      const { code, message, cause, logPath, details } = sdk.normalizeAgentDeviceError(error)
      if (details?.dispatched === 'unknown' || (code === 'UNKNOWN' && details?.dispatched !== 'no'))
        input?.dispatched?.('unknown')
      if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
      // Reopen on the next call. A failed input might already have reached the phone.
      if (details?.reason === 'daemon-not-running' || details?.reason === 'daemon-incompatible') {
        this.forgetSession(session)
      }
      const failure = classifyAndroidFailure({
        stderr: message,
        stdout: cause?.message,
        logTail: logPath ? await readRunnerLogTail(logPath, this.dataDir) : null,
      })
      throw new ActionError(
        failure?.code ?? commandErrorCode(code, message),
        'Android command failed.',
      )
    }
    const sessions = await client.sessions.list({ signal }).catch(failed)
    const bound = sessions.find((item) => (item.address ?? item.name) === session)?.device
    if (bound?.platform !== 'android' || bound.android?.serial !== device.target) {
      this.forgetSession(session)
      throw new ActionError('session_mismatch', 'The Android session changed.')
    }
    return { client, selection, failed }
  }

  private async verifyAndroidScreen(
    session: string,
    context: CommandContext,
    observe: AndroidObservation,
  ): Promise<void> {
    await observe.gate()
    let reader = await this.androidClient(session, context)
    let retried = false
    const capture = async () => {
      const { client, selection, failed } = reader
      try {
        return await client.capture.snapshot({ ...selection, forceFull: true }).catch(failed)
      } catch (error) {
        // A window transition can interrupt a tree dump. Rebind once, within the same
        // readback deadline. No input command is part of the retry.
        if (
          retried ||
          !(error instanceof ActionError) ||
          (error.code !== 'COMMAND_FAILED' && error.code !== 'UNKNOWN') ||
          !this.opened.has(session)
        ) {
          throw error
        }
        retried = true
        await observe.gate()
        reader = await this.androidClient(session, context)
        return null
      }
    }
    await readBackAndroid(observe, context.pictureBeforeInput ?? null, capture, context.signal)
  }

  private async androidStep(
    session: string,
    context: CommandContext,
    action: SettledInput | Extract<DeviceStep, { type: 'launch' }>,
  ): Promise<ActionResult> {
    const { device, signal, sequence } = context
    const { client, selection, failed } = await this.androidClient(session, context)
    const inputFailed = (error: unknown) => failed(error, sequence)
    if (action.type === 'launch') {
      await sequence?.gate()
      context.pictureBeforeInput = sequence?.frame?.()
      await client.apps
        .open({ ...selection, app: action.app, relaunch: true, snapshot: false })
        .catch(inputFailed)
      checkAfterCommand(signal, sequence)
      return { text: 'Done.' }
    }
    if (sequence?.afterLaunch && isScreenInput(action)) {
      await sequence.gate()
      await client.command
        .wait({
          ...selection,
          stable: true,
          quietMs: ANDROID_LAUNCH_QUIET_MS,
          timeoutMs: ANDROID_LAUNCH_TIMEOUT_MS,
        })
        .catch(failed)
    }
    await sequence?.gate()
    context.pictureBeforeInput = sequence?.frame?.()
    const liveReadback = needsReadback(context)
    const options = liveReadback
      ? selection
      : { ...selection, settle: true, settleQuietMs: ANDROID_QUIET_MS }
    const send = () => {
      if (action.type === 'button') return client.command.back(options)
      if (action.type === 'scroll') {
        return client.interactions.scroll({ ...options, direction: action.direction })
      }
      const target = 'ref' in action ? { ref: action.ref } : { selector: elementArgument(action) }
      if (action.type === 'fill') {
        return client.interactions.fill({
          ...options,
          ...target,
          text: action.text,
          textStdin: true,
        })
      }
      if (action.long) return client.interactions.longPress({ ...options, ...target })
      return client.interactions.press({ ...options, ...target })
    }
    const result = await send().catch(inputFailed)
    checkAfterCommand(signal, sequence)
    return sequenceInputResult(device, action, result, undefined, liveReadback)
  }

  private async runInputAction(
    args: string[],
    action: DeviceAction,
    context: CommandContext,
  ): Promise<ActionResult> {
    // --settle is best effort. A zero exit code alone cannot authorize the next input.
    const verify = context.sequence && needsSettle(action)
    if (verify) args.splice(1, 0, '--json')
    const out = await this.cli(args, context)
    if (verify) {
      const result = JSON.parse(out.stdout) as { data?: InputEvidence }
      return sequenceInputResult(context.device, action, result.data, out.stderr)
    }
    if (context.device.platform === 'android') {
      const silent = detectSilentAndroidActionFailure(action, out.stdout, out.stderr)
      if (silent) throw new ActionError(silent.code, silent.message)
    }
    return { text: this.text(out) }
  }

  private text(out: Output): string {
    const text = out.stdout.trim()
    return text.length > 0 ? text : 'Done.'
  }

  private async failure(out: Output, device: FoundDevice): Promise<ActionError> {
    const text = `${out.stdout}\n${out.stderr}`.trim()
    const diagnostic = parseAgentDeviceFailureJson(out.stdout, out.stderr)
    const code = commandErrorCode(
      diagnostic.code ?? /Error \(([A-Z_]+)\)/.exec(text)?.[1],
      diagnostic.message,
    )
    let problem: PhysicalIosRunnerProblem | null = null
    if (device.platform === 'ios' && device.kind === 'physical') {
      const { logPath } = diagnostic
      const logTail = logPath ? await readRunnerLogTail(logPath, this.dataDir) : null
      problem = classifyPhysicalIosRunnerFailure({ ...diagnostic, code, logTail })
    } else if (device.platform === 'android') {
      let androidFailure = classifyAndroidFailure({ stdout: out.stdout, stderr: out.stderr })
      if (!androidFailure) {
        const logPath = extractAndroidDiagnosticLogPath(text)
        const logTail = logPath ? await readRunnerLogTail(logPath, this.dataDir) : null
        if (logTail) {
          androidFailure = classifyAndroidFailure({
            stdout: out.stdout,
            stderr: out.stderr,
            logTail,
          })
        }
      }
      if (androidFailure) {
        return new ActionError(androidFailure.code, androidFailure.message, null)
      }
    }
    // The diagnostics lines point at agent-device's own files; the agent needs only the error.
    const message = text
      .split('\n')
      .filter((line) => !/^Diagnostic|^Diagnostics Log/.test(line))
      .join('\n')
      .slice(0, 4_000)
    return new ActionError(code, message || 'The device command failed', problem)
  }

  private async cli(
    args: string[],
    { signal, device, sequence, opening }: CommandContext,
    allowFailure = false,
    timeoutMs = COMMAND_TIMEOUT_MS,
  ): Promise<Output> {
    if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
    const base = await this.env()
    const tools = await this.tools()
    const iosTeamId =
      device.platform === 'ios' && device.kind === 'physical'
        ? await findDevelopmentTeam(base)
        : null
    if (sequence) await sequence.gate()
    if (signal.aborted) throw new ActionError('stopped', 'The user stopped the agent')
    const env = buildAgentDeviceEnv({
      base,
      dataDir: this.dataDir,
      tools,
      platform: this.platform,
      iosTeamId,
    })
    const out = await this.execCli(args, signal, env, timeoutMs)
    // The daemon can claim the phone before cancellation reaches the CLI. Keep its address
    // for cleanup, but never use an interrupted open for input.
    if (opening && (out.code === 0 || out.code === null)) {
      const entry: OpenSession = { sessionId: opening.sessionId, device }
      if (signal.aborted || out.code === null) entry.closing = null
      this.opened.set(opening.session, entry)
    }
    // Opening a device without launching an app only binds the session.
    const input = opening ? args.includes('--relaunch') : args[0] !== 'snapshot'
    if (sequence && input && out.code !== 0) {
      const diagnostic = parseAgentDeviceFailureJson(out.stdout, out.stderr)
      if (out.code === null || diagnostic.dispatched === 'unknown') sequence.dispatched?.('unknown')
    }
    checkAfterCommand(signal, input && out.code === 0 ? sequence : undefined)
    if (out.code !== 0) {
      // A CLI error can echo the selector or the text entered into a field.
      const command = args[0] || 'unknown'
      const snippet =
        sequence || ['press', 'longpress', 'fill', 'type'].includes(command)
          ? `exit code ${out.code ?? 'unknown'}`
          : (out.stderr || out.stdout).slice(0, 500)
      const safeSnippet = command === 'logs' ? redactLogPaths(snippet, this.dataDir) : snippet
      this.log(`agent-device ${command} failed: ${safeSnippet}`)
      if (!allowFailure) throw await this.failure(out, device)
    }
    return out
  }

  private execCli(
    args: string[],
    signal: AbortSignal,
    env: Env,
    timeoutMs: number,
  ): Promise<Output> {
    if (signal.aborted) return Promise.resolve({ code: null, stdout: '', stderr: '' })
    if (this.options.execCli) return this.options.execCli(args, signal, env, timeoutMs)
    const node = nodeCommand(env as NodeJS.ProcessEnv, { platform: this.platform })
    const spawnProcess = this.options.spawnCli ?? spawn
    const killGraceMs = this.options.abortKillGraceMs ?? ABORT_KILL_GRACE_MS
    return new Promise<Output>((resolve, reject) => {
      const child = spawnProcess(node.file, [cli(), ...args], {
        env: node.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      let stdout = ''
      let stderr = ''
      let killTimer: ReturnType<typeof setTimeout> | null = null
      child.stdout!.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_OUTPUT) stdout += chunk.toString()
      })
      child.stderr!.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_OUTPUT) stderr += chunk.toString()
      })
      const terminate = (): void => {
        if (typeof child.exitCode === 'number' || typeof child.signalCode === 'string') return
        try {
          child.kill('SIGTERM')
        } catch {
          return
        }
        if (killTimer) return
        killTimer = setTimeout(() => {
          if (typeof child.exitCode === 'number' || typeof child.signalCode === 'string') return
          try {
            child.kill('SIGKILL')
          } catch {
            // Child already exited.
          }
        }, killGraceMs)
        killTimer.unref?.()
      }
      const cleanup = (): void => {
        clearTimeout(timer)
        if (killTimer) {
          clearTimeout(killTimer)
          killTimer = null
        }
        signal.removeEventListener('abort', terminate)
      }
      const timer = setTimeout(terminate, timeoutMs)
      signal.addEventListener('abort', terminate, { once: true })
      child.once('error', (error) => {
        cleanup()
        reject(error)
      })
      child.once('exit', (code) => {
        cleanup()
        resolve({ code, stdout, stderr })
      })
    })
  }
}
