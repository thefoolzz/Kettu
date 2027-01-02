import { setTimeout as delay } from 'node:timers/promises'
import type { DeviceExpectation, DeviceStep } from '@shared/device-agent'

type AndroidClient = ReturnType<typeof import('agent-device').createAgentDeviceClient>
type Screen = Awaited<ReturnType<AndroidClient['capture']['snapshot']>>
type Node = Screen['nodes'][number]

export const ANDROID_QUIET_MS = 120
const FRAME_WAIT_MS = ANDROID_QUIET_MS * 2
const READBACK_MS = 3_500

export interface AndroidObservation {
  /** Monotonic arrival time of the last picture on this stream, null after a restart. */
  frame?: () => number | null
  expect?: DeviceExpectation
  next?: DeviceStep
  gate: () => Promise<void>
}

export class ReadbackError extends Error {}

function match(nodes: Node[], target: DeviceExpectation): Node[] {
  return nodes.filter((node) => {
    if (node.interactionBlocked) return false
    if ('id' in target) return node.identifier === target.id
    return (
      (!node.textClipped && node.label === target.label) || node.contentDescription === target.label
    )
  })
}

function inspect(
  screen: Screen,
  { expect, next }: AndroidObservation,
): string | { layout: string } {
  const nodes = screen.nodes.filter((node) => !node.systemBar && node.visibleToUser !== false)
  if (!nodes.length || screen.truncated) return 'The screen read was incomplete.'
  const target =
    next && (next.type === 'tap' || next.type === 'fill') && !('ref' in next) ? next : null
  const required = expect ? match(nodes, expect) : []
  const targets = target ? match(nodes, target) : []
  if (required.length > 1 || targets.length > 1) return 'The target is ambiguous.'
  if (expect && !required.length) return 'The expected element did not appear.'
  if (expect?.checked !== undefined && required[0]?.checked !== expect.checked)
    return 'The expected checked state was not observed.'
  const gone = expect?.goneLabel
  if (
    gone &&
    nodes.some(
      (node) =>
        node.label === gone ||
        node.contentDescription === gone ||
        (node.textClipped && gone.startsWith(node.label ?? '')),
    )
  )
    return 'The previous label has not been confirmed gone.'
  if (
    target &&
    (!targets.length || targets[0]?.enabled === false || targets[0]?.hittable === false)
  ) {
    return 'The next target is missing or disabled.'
  }
  if (
    next?.type === 'type' &&
    !nodes.some(
      (node) => node.focused && node.editable && node.enabled !== false && !node.interactionBlocked,
    )
  )
    return 'There is no focused editable field.'
  if (
    next &&
    !expect &&
    nodes.some(
      (node) =>
        /dialog|alert/i.test(node.role ?? '') ||
        /dialog|alert/i.test(node.type ?? '') ||
        node.bundleId === 'com.android.permissioncontroller' ||
        node.bundleId === 'com.google.android.permissioncontroller',
    )
  )
    return 'A dialog interrupted the plan.'
  if (nodes.some((node) => /(?:^|\.)progressbar$/i.test(node.type ?? '') && !node.value)) {
    return 'The screen is still loading.'
  }

  // Keep geometry and control state across the whole window. Once a target is known,
  // unrelated passive text (a timer, for example) need not stop the next action.
  const anchored = !!expect || !!target || next?.type === 'type'
  const layout = nodes.map((node) => {
    const relevant =
      !anchored ||
      node === required[0] ||
      node === targets[0] ||
      node.focused ||
      node.editable ||
      node.clickable ||
      node.checked !== undefined
    return [
      node.bundleId,
      node.type,
      node.identifier,
      relevant ? node.label : null,
      relevant ? node.contentDescription : null,
      node.rect,
      node.enabled,
      node.focused,
      node.checked,
      node.selected,
      node.hittable,
      node.interactionBlocked,
    ]
  })
  return { layout: JSON.stringify([screen.appBundleId, layout]) }
}

/** Frames schedule the read. Only accessibility evidence can allow the next input. */
export async function readBackAndroid(
  observation: AndroidObservation,
  before: number | null,
  capture: () => Promise<Screen | null>,
  signal: AbortSignal,
): Promise<void> {
  const { frame, gate } = observation
  const start = performance.now()
  const deadline = start + READBACK_MS
  // Wait for the first post-input burst to end, with a bound for continuously moving screens.
  while (frame && before !== null) {
    const last = frame()
    if (last === null) break
    const now = performance.now()
    const quiet = last > before ? now - last : 0
    const wait = Math.min(ANDROID_QUIET_MS - quiet, start + FRAME_WAIT_MS - now)
    if (wait <= 0) break
    await delay(wait, undefined, { signal })
  }

  let previous: string | undefined
  let reads = 0
  let confirming = false
  for (;;) {
    await gate()
    const picture = frame?.()
    const quiet =
      before !== null &&
      picture != null &&
      picture > before &&
      performance.now() - picture >= ANDROID_QUIET_MS
    const reading = performance.now()
    const screen = await capture()
    await gate()
    const result = screen ? inspect(screen, observation) : 'Unable to verify the new screen.'
    if (typeof result === 'string') {
      previous = undefined
    } else {
      if (quiet && frame?.() === picture) return
      if (previous === result.layout) return
      previous = result.layout
    }
    // A slow transition can use the whole polling budget before the first usable
    // tree arrives. Allow one last comparison, still subject to the sequence gate.
    reads += 1
    if (reads >= 2 && performance.now() >= deadline) {
      if (confirming || !previous)
        throw new ReadbackError(typeof result === 'string' ? result : 'The screen kept changing.')
      confirming = true
    }
    const pause = ANDROID_QUIET_MS - (performance.now() - reading)
    if (pause > 0) await delay(pause, undefined, { signal })
  }
}
