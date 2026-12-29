import { PICTURE_BATCH } from '@shared/artifact-pictures'
import {
  IMAGE_EDIT_BYTES,
  IMAGE_EDIT_COUNT,
  IMAGE_MASK_BYTES,
  IMAGE_PROMPT_LIMIT,
} from '@shared/generated-image'
import type { PictureCommand, PictureInput, FrameSource } from '@shared/picture-jobs'
import { invalidParams } from '../errors'
import { checkedPng } from '../artifacts/picture-input'
import { artifactId } from './artifacts'
import {
  fields,
  flag,
  optionalFlag,
  sessionId,
  string,
  bytes,
  version,
  type Fields,
} from './fields'

function invalid(): never {
  throw invalidParams('Invalid image request')
}
function source(value: unknown): FrameSource {
  const o = fields(value)
  const frame = string(o, 'frame', 64),
    hash = string(o, 'hash', 64)
  if (!/^p[a-z0-9]+$/.test(frame) || !/^[a-f0-9]{64}$/.test(hash)) invalid()
  return { id: artifactId(o), frame, version: version(o, 'version'), hash }
}
function key(o: Fields, name: string) {
  const id = string(o, name, 36)
  if (!/^[a-f0-9]{32}$/.test(id)) invalid()
  return id
}
export function pictureCommand(params: unknown): PictureCommand | { op: 'catalog' } {
  const o = fields(params)
  if (o.op === 'catalog') return { op: 'catalog' }
  const sid = sessionId(o)
  if (!/^[\w-]{1,128}$/.test(sid)) invalid()
  const op = o.op
  if (op === 'list') return { sessionId: sid, op }
  if (op === 'stop' || op === 'receipt') return { sessionId: sid, op, job: key(o, 'job') }
  if (op === 'link') return { sessionId: sid, op, job: key(o, 'job'), source: source(o.source) }
  if (op === 'read') {
    const part = o.part
    if (part !== 'image' && part !== 'mask' && part !== 'padded') invalid()
    return { sessionId: sid, op, job: key(o, 'job'), part }
  }
  const count = o.count
  if (count !== 1 && count !== 2 && count !== 4) invalid()
  const options = {
    sessionId: sid,
    request: key(o, 'request'),
    prompt: string(o, 'prompt', IMAGE_PROMPT_LIMIT).trim(),
    model: string(o, 'model', 160),
    modelVersion: version(o, 'modelVersion'),
    quality: string(o, 'quality', 32),
    ...(optionalFlag(o, 'transparent') && { transparent: true }),
    size: string(o, 'size', 32),
  }
  if (!options.prompt) invalid()
  if (op === 'repeat') return { ...options, count, op, job: key(o, 'job') }
  if (op !== 'start' || !Array.isArray(o.inputs) || o.inputs.length > IMAGE_EDIT_COUNT) invalid()
  let total = 0
  function png(data: Fields, k: string, max = IMAGE_EDIT_BYTES) {
    const result = bytes(data, k, max)
    total += result.byteLength
    if (total > IMAGE_EDIT_BYTES) invalid()
    return checkedPng(result)
  }
  const inputs = Array.from(o.inputs, (item: unknown): PictureInput => {
    const data = fields(item)
    const { role, guides } = data
    if (
      role !== 'target' &&
      role !== 'style' &&
      role !== 'composition' &&
      role !== 'subject' &&
      role !== 'palette'
    )
      invalid()
    if (guides !== undefined && (!Array.isArray(guides) || guides.length > IMAGE_EDIT_COUNT))
      invalid()
    if ((role !== 'target' || o.combine) && (data.mask || data.padded || guides)) invalid()
    if (data.padded !== undefined && !data.mask) invalid()
    return {
      role,
      source: source(data.source),
      ...(data.mask !== undefined && { mask: png(data, 'mask', IMAGE_MASK_BYTES) }),
      ...(data.padded !== undefined && { padded: png(data, 'padded') }),
      ...(guides !== undefined && { guides: Array.from(guides, (p: unknown) => png({ p }, 'p')) }),
      ...(data.hint !== undefined && { hint: string(data, 'hint', 8192) }),
    }
  })
  const combine = flag(o, 'combine')
  const frames = new Set(inputs.map((i) => i.source.frame))
  if (frames.size !== inputs.length || inputs.some((i) => i.source.id !== inputs[0]?.source.id))
    invalid()
  if (!combine && inputs.filter((i) => i.role === 'target').length * count > PICTURE_BATCH)
    invalid()
  return { ...options, count, op, inputs, combine }
}
