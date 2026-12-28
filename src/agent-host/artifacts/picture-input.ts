import { DISK_FILE_BYTES, VERSION_BYTES } from '@shared/artifact-files'
import {
  PICTURE_BATCH,
  PICTURE_EDGE,
  PICTURE_PIXELS,
  type CanvasPicture,
} from '@shared/artifact-pictures'
import { NAME_CHARS } from '@shared/canvas-doc'
import { invalidParams } from '../errors'
import { iconSize, iconType } from '../plugins/icon'

export function checkedPng(png: ArrayBuffer): ArrayBuffer {
  const data = new Uint8Array(png)
  const size = iconType(data) === 'image/png' ? iconSize(data, 'image/png') : null
  if (
    !size ||
    size.width > PICTURE_EDGE ||
    size.height > PICTURE_EDGE ||
    size.width * size.height > PICTURE_PIXELS ||
    data.length > DISK_FILE_BYTES ||
    data.length < 57
  ) {
    throw invalidParams('Expected a bounded PNG picture')
  }
  const view = new DataView(png)
  let pixels = false
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = view.getUint32(offset)
    const type = view.getUint32(offset + 4)
    if (offset === 8 && length !== 13) break
    if (offset !== 8 && type === 0x49484452) break
    if (type === 0x49444154 && length) pixels = true
    if (type === 0x49454e44) {
      if (pixels && length === 0 && offset + 12 === data.length) return png
      break
    }
    offset += length + 12
  }
  throw invalidParams('Expected a complete PNG picture')
}

export const PICTURES_SCHEMA = {
  type: 'array',
  maxItems: PICTURE_BATCH,
  description:
    'PNG set in order: name and either a project source path or generated image number (1-based this turn).',
  items: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: { type: 'string' },
      source: { type: 'string' },
      generated: { type: 'integer' },
    },
  },
}

export async function pictureInputs(
  value: unknown,
  source: (path: string) => Promise<Buffer>,
  generated?: (index: number) => Promise<Buffer | null>,
): Promise<CanvasPicture[]> {
  if (!Array.isArray(value) || !value.length || value.length > PICTURE_BATCH)
    throw invalidParams(`Give 1 to ${PICTURE_BATCH} pictures.`)
  const pictures: CanvasPicture[] = []
  let total = 0
  for (const item of value as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      Object.keys(item).some((k) => !['name', 'source', 'generated'].includes(k))
    )
      throw invalidParams('Each picture needs a name and one source.')
    const { name, source: path, generated: number } = item as Record<string, unknown>
    if (typeof name !== 'string' || !name.trim() || name.length > NAME_CHARS)
      throw invalidParams('Expected a short picture name.')
    let bytes: Buffer | null
    if (typeof path === 'string' && path.trim() && number === undefined) bytes = await source(path)
    else if (
      generated &&
      path === undefined &&
      typeof number === 'number' &&
      Number.isSafeInteger(number) &&
      number > 0
    )
      bytes = await generated(number)
    else
      throw invalidParams('Give one project PNG source or one generated image number per picture.')
    if (!bytes)
      throw invalidParams(
        `No generated image ${number} in this turn. Use a PNG source in the working folder instead.`,
      )
    total += bytes.length
    if (total > VERSION_BYTES || bytes.length > DISK_FILE_BYTES)
      throw invalidParams('Image set is too large.')
    pictures.push({ name: name.trim(), png: checkedPng(Uint8Array.from(bytes).buffer) })
  }
  return pictures
}
