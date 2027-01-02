// A saved phone script is a checked sequence template. Every run gets new values, scope and timing.

import { randomUUID } from 'node:crypto'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { SESSION_DEVICE_LIMIT } from '@shared/device-host'
import {
  DEVICE_SCRIPT_TOOLS,
  type DeviceScriptTool,
  type DeviceSequence,
} from '@shared/device-agent'
import { withFileLock } from '../../main/atomic-write'
import { readJsonFile, writeFileAtomic } from '../../main/json-file'
import {
  args,
  DeviceArgsError,
  DeviceToolError,
  MAX_STEPS,
  only,
  sequenceOf,
  stepOf,
  stepsOf,
  text,
} from './steps'

const MAX_SCRIPTS = 100
const SCRIPT_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

export function isDeviceScriptTool(name: string): name is DeviceScriptTool {
  return DEVICE_SCRIPT_TOOLS.some((tool) => tool === name)
}

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !SCRIPT_ID.test(value))
    throw new DeviceArgsError('Use the scriptId returned when saving or listing scripts.')
  return value
}

function inputName(value: unknown): string {
  const name = text(value, 'input', 40)
  if (!/^\p{L}[\p{L}\p{N}_]*$/u.test(name) || name === 'constructor' || name === 'prototype')
    throw new DeviceArgsError('Use a short input name like "query" starting with a letter.')
  return name
}

function scriptStep(raw: Record<string, unknown>, index: number) {
  const { input, ...options } = raw
  if (Object.hasOwn(raw, 'text')) throw new DeviceArgsError('Use a named input instead of text.')
  if (Object.hasOwn(raw, 'ref'))
    throw new DeviceArgsError('Use a stable label or id instead of ref.')
  // Check the parameter in exactly the slot where the live action accepts typed text.
  if (input != null) options.text = inputName(input)
  const action = stepOf(options, index)
  if (!('text' in action)) return action
  const { text: name, ...step } = action
  return { ...step, input: name }
}

function scriptOf(scriptId: string, input: Record<string, unknown>) {
  only(input, ['name', 'steps'])
  const name = text(input.name, 'name', 80).trim().normalize('NFC')
  if (!name || name.length > 80 || /[\n\t\u2028\u2029]/.test(name))
    throw new DeviceArgsError('Give the script a name on one line.')
  return { scriptId, name, steps: stepsOf(input.steps, scriptStep) }
}

type Script = ReturnType<typeof scriptOf>

function summary({ scriptId, name, steps }: Script) {
  const inputs = new Set(steps.flatMap((step) => ('input' in step ? [step.input] : [])))
  return { scriptId, name, inputs: [...inputs], stepCount: steps.length }
}

async function load(file: string): Promise<Script[]> {
  const result = await readJsonFile(file)
  if (result.kind === 'missing') return []
  const data = result.kind === 'ok' ? args(result.value) : {}
  const invalid = new DeviceToolError('unavailable', 'Could not read the device script library.')
  if (data.version !== 1 || !Array.isArray(data.scripts) || data.scripts.length > MAX_SCRIPTS)
    throw invalid
  const ids = new Set<string>()
  const names = new Set<string>()
  try {
    only(data, ['version', 'scripts'])
    return data.scripts.map((entry) => {
      const { scriptId, ...input } = args(entry)
      const script = scriptOf(idOf(scriptId), input)
      if (ids.has(script.scriptId) || names.has(script.name)) throw invalid
      ids.add(script.scriptId)
      names.add(script.name)
      return script
    })
  } catch (error) {
    if (error instanceof DeviceArgsError) throw invalid
    throw error
  }
}

function find(scripts: Script[], scriptId: string): Script {
  const script = scripts.find((item) => item.scriptId === scriptId)
  if (!script) throw new DeviceToolError('not_found', 'No saved device script has this id.')
  return script
}

export async function manageScript(
  file: string,
  tool: Exclude<DeviceScriptTool, 'device_run_script'>,
  input: Record<string, unknown>,
  checkActive: () => void,
): Promise<Record<string, unknown>> {
  if (tool === 'device_list_scripts') {
    only(input, ['scriptId'])
    const scripts = await load(file)
    checkActive()
    if (input.scriptId == null) return { scripts: scripts.map(summary) }
    const script = find(scripts, idOf(input.scriptId))
    return { ...summary(script), steps: script.steps }
  }

  const draft = tool === 'device_save_script' ? scriptOf(randomUUID(), input) : null
  if (!draft) only(input, ['scriptId'])
  return withFileLock(file, async () => {
    const scripts = await load(file)
    checkActive()
    let result: Record<string, unknown>
    if (draft) {
      const existing = scripts.find((item) => item.name === draft.name)
      if (existing) {
        if (JSON.stringify(existing.steps) === JSON.stringify(draft.steps)) return summary(existing)
        throw new DeviceToolError(
          'conflict',
          'That name is in use. Save the new steps under a different name.',
        )
      }
      if (scripts.length >= MAX_SCRIPTS)
        throw new DeviceToolError('limit', 'The device script library is full.')
      scripts.push(draft)
      result = summary(draft)
    } else {
      const script = find(scripts, idOf(input.scriptId))
      scripts.splice(scripts.indexOf(script), 1)
      result = { scriptId: script.scriptId, deleted: true }
    }
    await writeFileAtomic(file, JSON.stringify({ version: 1, scripts }) + '\n', 0o600)
    return result
  })
}

function bind(script: Script, inputs: unknown): DeviceSequence {
  if (!Array.isArray(inputs) || inputs.length > MAX_STEPS)
    throw new DeviceArgsError('Provide one name and value pair per script input.')
  const values = new Map<string, string>()
  for (const item of inputs) {
    const entry = args(item)
    only(entry, ['name', 'value'])
    const name = inputName(entry.name)
    if (values.has(name)) throw new DeviceArgsError('Each input name must appear only once.')
    values.set(name, text(entry.value, 'value'))
  }
  const required = summary(script).inputs
  if (values.size !== required.length || required.some((name) => !values.has(name))) {
    throw new DeviceArgsError('Expected script inputs: ' + (required.join(', ') || 'none'))
  }
  const steps = script.steps.map((step) => {
    if (!('input' in step)) return step
    const { input: name, ...action } = step
    return { ...action, text: values.get(name) }
  })
  return sequenceOf({ steps })
}

interface ScriptPlan {
  deviceId: string
  prepare(): Promise<DeviceSequence>
}

/** Register each device for cancellation before I/O, then check the entire request in one read. */
export function scriptPlans(file: string, input: Record<string, unknown>): ScriptPlan[] {
  only(input, ['scriptId', 'deviceId', 'inputs', 'targets'])
  const id = idOf(input.scriptId)
  if (input.targets != null && (input.deviceId != null || input.inputs != null)) {
    throw new DeviceArgsError('Use deviceId and inputs, or targets with inputs on each phone.')
  }
  const targets = input.targets ?? [{ deviceId: input.deviceId, inputs: input.inputs }]
  if (!Array.isArray(targets) || !targets.length || targets.length > SESSION_DEVICE_LIMIT) {
    throw new DeviceArgsError(`Provide between 1 and ${SESSION_DEVICE_LIMIT} targets.`)
  }
  const seen = new Set<string>()
  const requests = Array.from(targets, (item) => {
    const target = args(item)
    only(target, ['deviceId', 'inputs'])
    const deviceId = text(target.deviceId, 'deviceId', 256)
    if (!deviceId.trim() || deviceId !== deviceId.trim() || seen.has(deviceId)) {
      throw new DeviceArgsError('Use a distinct deviceId from device_open for each target.')
    }
    seen.add(deviceId)
    return { deviceId, inputs: target.inputs ?? [] }
  })
  async function prepareAll() {
    const script = find(await load(file), id)
    return requests.map(({ inputs }) => bind(script, inputs))
  }
  let prepared: Promise<DeviceSequence[]> | undefined
  return requests.map(({ deviceId }, index) => ({
    deviceId,
    async prepare() {
      prepared ??= prepareAll()
      return (await prepared)[index]!
    },
  }))
}

/** Keep a rejected target from hiding the result of another phone that already took input. */
export async function runScriptBatch(
  plans: ScriptPlan[],
  run: (plan: ScriptPlan) => Promise<CallToolResult>,
): Promise<CallToolResult> {
  const started = performance.now()
  const times: number[] = []
  const replies = await Promise.allSettled(
    plans.map(async (plan, index) => {
      try {
        return await run(plan)
      } finally {
        times[index] = Math.round(performance.now() - started)
      }
    }),
  )
  // A malformed template or parameter set rejects every plan before the first access request.
  if (replies.every((item) => item.status === 'rejected')) {
    const error: unknown = replies[0]!.reason
    if (error instanceof DeviceToolError) throw error
  }
  const screens: CallToolResult['content'] = []
  const results = replies.map((item, index) => {
    const { deviceId } = plans[index]!
    const elapsedMs = times[index]!
    if (item.status === 'rejected') {
      const error: unknown = item.reason
      return {
        deviceId,
        elapsedMs,
        ok: false,
        code: error instanceof DeviceToolError ? error.code : 'failed',
        message:
          error instanceof DeviceToolError
            ? error.message
            : 'Result unknown. Read the screen before retrying.',
      }
    }
    const reply = item.value
    // An error's first text block is its message, already in the summary. Bound each screen so
    // one busy view cannot crowd the other phones out of the agent's context.
    const screen = reply.content[reply.isError ? 1 : 0]
    if (screen?.type === 'text' && screen.text) {
      const limit = 12_000
      const body =
        screen.text.length > limit
          ? screen.text.slice(0, limit) + '\n[Truncated. Use device_snapshot for the full screen.]'
          : screen.text
      screens.push({ type: 'text', text: deviceId + '\n' + body })
    }
    return { ...reply.structuredContent, deviceId, ok: !reply.isError, elapsedMs }
  })
  const succeeded = results.filter((row) => row.ok).length
  const report = { succeeded, failed: results.length - succeeded, results }
  return {
    content: [{ type: 'text', text: JSON.stringify(report) }, ...screens],
    structuredContent: report,
    isError: succeeded === 0,
  }
}
