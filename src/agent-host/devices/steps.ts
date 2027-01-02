// The sequence and saved script tools share the same checked operations and screen conditions.

import { randomUUID } from 'node:crypto'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  DEVICE_SEQUENCE_TIMEOUT_MS,
  type DeviceElement,
  type DeviceExpectation,
  type DeviceSequence,
  type DeviceStep,
  type DeviceToolName,
} from '@shared/device-agent'

type Schema = Record<string, unknown>

export function object(
  properties: Record<string, Schema>,
  required: string[] = [],
): Tool['inputSchema'] {
  return { type: 'object', properties, required, additionalProperties: false }
}

export const REF: Schema = {
  type: 'string',
  description:
    'The full element reference from the latest snapshot or settled screen changes, such as @e3 or @e3-s42.',
}
export const DIRECTIONS = ['up', 'down', 'left', 'right'] as const
export const BUTTONS = ['home', 'back', 'recents', 'lock', 'volumeUp', 'volumeDown'] as const
export const MAX_STEPS = 8
export const STEP_TOOLS = {
  launch: 'device_launch_app',
  tap: 'device_tap',
  fill: 'device_fill',
  type: 'device_type',
  scroll: 'device_scroll',
  button: 'device_press_button',
} as const satisfies Record<DeviceStep['type'], DeviceToolName>

export const STEP_FIELDS = {
  app: { type: 'string', description: 'Bundle id or Android package to relaunch.' },
  label: { type: 'string', description: 'Full visible label on the current screen.' },
  id: { type: 'string', description: 'Resource id or accessibility identifier.' },
  long: { type: 'boolean' },
  direction: { type: 'string', enum: DIRECTIONS },
  button: { type: 'string', enum: BUTTONS },
  expect: {
    ...object({
      label: { type: 'string' },
      id: { type: 'string' },
      checked: { type: 'boolean', description: 'Required state of a checkable control.' },
      goneLabel: { type: 'string', description: 'An exact previous label that must disappear.' },
    }),
    description:
      'Android only. Require one unique label or resource id after the action. Prefer evidence of the outcome over a permanent navigation control.',
  },
}

export const STEP_OPTIONS = { ...STEP_FIELDS, ref: REF, text: { type: 'string' } }

export class DeviceToolError extends Error {
  constructor(
    readonly code:
      'invalid_params' | 'disabled' | 'unavailable' | 'not_found' | 'conflict' | 'limit',
    message: string,
  ) {
    super(message)
  }
}

export class DeviceArgsError extends DeviceToolError {
  constructor(message: string) {
    super('invalid_params', message)
  }
}

const MAX_TEXT = 4096
const MAX_NAME = 512

export function args(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return {}
  return input as Record<string, unknown>
}

export function text(value: unknown, key: string, max = MAX_TEXT): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw new DeviceArgsError(`"${key}" must be a non-empty string of at most ${max} characters`)
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(value))
    throw new DeviceArgsError(`"${key}" has control characters`)
  return value
}

export function oneOf<T extends string>(value: unknown, key: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T))
    throw new DeviceArgsError(`"${key}" must be one of ${allowed.join(', ')}`)
  return value as T
}

/** An app is named by its bundle id or package, never a path or a flag. */
export function appId(value: unknown): string {
  const app = text(value, 'app', MAX_NAME)
  if (!/^[A-Za-z0-9][\w.-]*$/.test(app))
    throw new DeviceArgsError('"app" must be a bundle id or package name')
  return app
}

/** Keep the snapshot generation that agent-device checks before acting on a settled element. */
export function elementRef(ref: string): string {
  if (!/^@?e\d+(?:[-~]s\d+)?$/.test(ref))
    throw new DeviceArgsError('"ref" must be a reference such as @e3')
  return ref.startsWith('@') ? ref : `@${ref}`
}

export function only(input: Record<string, unknown>, keys: string[]): void {
  if (Object.keys(input).some((key) => !keys.includes(key))) {
    throw new DeviceArgsError(`Only these fields are allowed: ${keys.join(', ')}`)
  }
}

function stepElement(input: Record<string, unknown>, index: number): DeviceElement {
  const targets = ['label', 'id', 'ref'].filter((key) => Object.hasOwn(input, key))
  if (targets.length !== 1) throw new DeviceArgsError('Use exactly one of label, id or ref')
  const key = targets[0]!
  if (key === 'ref') {
    if (index !== 0) throw new DeviceArgsError('Only the first step can use a snapshot reference')
    return { ref: elementRef(text(input.ref, 'ref', 32)) }
  }
  const target = text(input[key], key, MAX_NAME).trim()
  if (!target) throw new DeviceArgsError('The element target must contain text')
  return key === 'label' ? { label: target } : { id: target }
}

function expectationOf(value: unknown): DeviceExpectation {
  const input = args(value)
  only(input, ['label', 'id', 'checked', 'goneLabel'])
  const keys = (['label', 'id'] as const).filter((key) => input[key] != null)
  const key = keys[0]
  if (!key || keys.length !== 1) throw new DeviceArgsError('Use one expected label or id')
  const target = text(input[key], key, MAX_NAME).trim()
  if (!target) throw new DeviceArgsError('The expected element must contain text')
  const result: DeviceExpectation = key === 'label' ? { label: target } : { id: target }
  if (input.checked != null) {
    if (typeof input.checked !== 'boolean') throw new DeviceArgsError('"checked" must be a boolean')
    result.checked = input.checked
  }
  if (input.goneLabel != null) {
    const gone = text(input.goneLabel, 'goneLabel', MAX_NAME).trim()
    if (!gone || (key === 'label' && gone === target))
      throw new DeviceArgsError('Use a distinct previous label for "goneLabel"')
    result.goneLabel = gone
  }
  return result
}

export function stepOf(raw: Record<string, unknown>, index: number): DeviceStep {
  // Strict-schema models may pad unused step options with null. Keep unknown keys for validation.
  const input = { ...raw }
  for (const key of Object.keys(STEP_OPTIONS)) {
    if (input[key] === null) delete input[key]
  }
  switch (input.type) {
    case 'launch':
      only(input, ['type', 'app'])
      return { type: 'launch', app: appId(input.app) }
    case 'tap':
      only(input, ['type', 'label', 'id', 'ref', 'long'])
      if (input.long !== undefined && typeof input.long !== 'boolean')
        throw new DeviceArgsError('"long" must be a boolean')
      return { type: 'tap', ...stepElement(input, index), long: input.long === true }
    case 'fill':
      only(input, ['type', 'label', 'id', 'ref', 'text'])
      return { type: 'fill', ...stepElement(input, index), text: text(input.text, 'text') }
    case 'type':
      only(input, ['type', 'text'])
      return { type: 'type', text: text(input.text, 'text') }
    case 'scroll':
      only(input, ['type', 'direction'])
      return { type: 'scroll', direction: oneOf(input.direction, 'direction', DIRECTIONS) }
    case 'button':
      only(input, ['type', 'button'])
      return { type: 'button', button: oneOf(input.button, 'button', BUTTONS) }
    default:
      throw new DeviceArgsError(`"type" must be one of ${Object.keys(STEP_TOOLS).join(', ')}`)
  }
}

export function stepsOf<T extends object>(
  steps: unknown,
  parse: (step: Record<string, unknown>, index: number) => T,
): (T & { expect?: DeviceExpectation })[] {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) {
    throw new DeviceArgsError(`"steps" must contain 1 to ${MAX_STEPS} operations`)
  }
  return Array.from(steps, (step, index) => {
    try {
      const { expect, ...input } = args(step)
      const action = parse(input, index)
      return expect == null ? action : { ...action, expect: expectationOf(expect) }
    } catch (error) {
      if (error instanceof DeviceArgsError) {
        throw new DeviceArgsError(`Step ${index + 1}: ${error.message}`)
      }
      throw error
    }
  })
}

export function sequenceOf(input: Record<string, unknown>): DeviceSequence {
  only(input, ['deviceId', 'steps'])
  return {
    type: 'sequence',
    sequenceId: randomUUID(),
    deadline: Date.now() + DEVICE_SEQUENCE_TIMEOUT_MS,
    steps: stepsOf(input.steps, stepOf),
  }
}
