import { iconSize, iconType } from './raster-image'

export const IMAGE_MODEL = 'gpt-image-2.6-flare'
export const IMAGE_TOOL_NAME = 'generate_image'
export const IMAGE_ROUTE = '/v1/tools/image'
export const IMAGE_EDIT_ROUTE = '/v1/tools/image/edit'
export const IMAGE_EDITS = '/v1/images/edits'
export const IMAGE_EDIT_COUNT = 16
export const IMAGE_EDIT_BYTES = 16 * 1024 * 1024
export const IMAGE_MASK_BYTES = 4 * 1024 * 1024
export const IMAGE_LIMIT = 32 * 1024 * 1024
export const IMAGE_PROMPT_LIMIT = 32000
export const IMAGE_BODY_LIMIT = 196608
export const IMAGE_EDIT_BODY_LIMIT = Math.ceil(IMAGE_EDIT_BYTES / 3) * 4 + IMAGE_BODY_LIMIT
export const IMAGE_GENERATIONS = '/v1/images/generations'
export const IMAGE_SIZES = ['auto', '1024x1024', '1536x1024', '1024x1536'] as const
export const IMAGE_FORMATS = ['png', 'jpeg', 'webp'] as const
export const IMAGE_QUALITY = ['auto', 'low', 'medium', 'high'] as const
export const IMAGE_BACKGROUNDS = ['opaque', 'transparent', 'auto'] as const

export interface ImageCapabilities {
  sizes: readonly string[]
  formats: readonly (typeof IMAGE_FORMATS)[number][]
  qualities: readonly (typeof IMAGE_QUALITY)[number][]
  backgrounds: readonly (typeof IMAGE_BACKGROUNDS)[number][]
  compression: boolean
  edits?: boolean
}

export const DEFAULT_IMAGE_CAPABILITIES: ImageCapabilities = {
  sizes: IMAGE_SIZES,
  formats: IMAGE_FORMATS,
  qualities: IMAGE_QUALITY,
  backgrounds: IMAGE_BACKGROUNDS,
  compression: true,
}

export interface ImageModel {
  priceMicroCny?: number
  id: string
  version: number
  capabilities: ImageCapabilities
}

export function defaultImageModel(models: readonly ImageModel[]) {
  return models.find((m) => m.id === IMAGE_MODEL) ?? (models.length === 1 ? models[0] : undefined)
}

function has<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && values.some((entry) => entry === value)
}

export function isImageCapabilities(raw: unknown): raw is ImageCapabilities {
  if (!raw || typeof raw !== 'object') return false
  const c = raw as Record<string, unknown>
  const valid = (list: unknown, allowed: readonly string[]) =>
    Array.isArray(list) &&
    list.length > 0 &&
    list.length <= allowed.length &&
    list.every((item) => has(allowed, item))
  return (
    Array.isArray(c.sizes) &&
    c.sizes.length > 0 &&
    c.sizes.length <= 32 &&
    c.sizes.every(
      (size) =>
        typeof size === 'string' && (size === 'auto' || /^[1-9]\d{1,3}x[1-9]\d{1,3}$/.test(size)),
    ) &&
    valid(c.formats, IMAGE_FORMATS) &&
    valid(c.qualities, IMAGE_QUALITY) &&
    valid(c.backgrounds, IMAGE_BACKGROUNDS) &&
    typeof c.compression === 'boolean' &&
    (c.edits === undefined || typeof c.edits === 'boolean')
  )
}

const fields = new Set([
  'model',
  'prompt',
  'n',
  'size',
  'quality',
  'background',
  'transparent_background',
  'output_format',
  'output_compression',
  'response_format',
])

export function imageOptions(value: unknown, caps: ImageCapabilities = DEFAULT_IMAGE_CAPABILITIES) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const args = value as Record<string, unknown>
  const {
    prompt,
    size = caps.sizes[0],
    quality = caps.qualities[0],
    transparent_background: transparent,
    background = transparent === undefined
      ? caps.backgrounds[0]
      : transparent
        ? 'transparent'
        : 'opaque',
    output_format: format = caps.formats[0],
    output_compression: compression,
  } = args
  if (
    Object.keys(args).some((key) => !fields.has(key)) ||
    (args.model !== undefined && (typeof args.model !== 'string' || !args.model)) ||
    (args.n !== undefined && args.n !== 1) ||
    (args.response_format !== undefined && args.response_format !== 'b64_json') ||
    typeof prompt !== 'string' ||
    !prompt.trim() ||
    Array.from(prompt).length > IMAGE_PROMPT_LIMIT ||
    !has(caps.sizes, size) ||
    !has(caps.qualities, quality) ||
    !has(caps.formats, format) ||
    !has(caps.backgrounds, background) ||
    (transparent !== undefined &&
      (typeof transparent !== 'boolean' ||
        background !== (transparent ? 'transparent' : 'opaque'))) ||
    (background === 'transparent' && format === 'jpeg') ||
    (compression !== undefined &&
      (!caps.compression ||
        format === 'png' ||
        typeof compression !== 'number' ||
        !Number.isInteger(compression) ||
        compression < 0 ||
        compression > 100))
  )
    return null
  return {
    prompt: prompt.trim(),
    size,
    quality,
    background,
    output_format: format,
    ...(compression !== undefined && { output_compression: compression }),
  }
}

export type ImageOptions = NonNullable<ReturnType<typeof imageOptions>>

export function generatedImageInfo(data: Uint8Array) {
  if (data.length > IMAGE_LIMIT) return null
  const mime = iconType(data)
  if (!mime) return null
  const size = iconSize(data, mime)
  if (!size || size.width > 8192 || size.height > 8192 || size.width * size.height > 33554432)
    return null
  if (
    mime === 'image/png' &&
    (data.length < 57 || String.fromCharCode(...data.subarray(-8, -4)) !== 'IEND')
  )
    return null
  if (mime === 'image/jpeg' && (data.at(-2) !== 0xff || data.at(-1) !== 0xd9)) return null
  if (
    mime === 'image/webp' &&
    new DataView(data.buffer, data.byteOffset).getUint32(4, true) + 8 !== data.length
  )
    return null
  return {
    ...size,
    mime,
    ext: mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp',
  }
}

/** A mask applies to the first image only. The provider edits its transparent pixels. */
export function validEditMask(mask: Uint8Array, source: { width: number; height: number }) {
  if (mask.length >= IMAGE_MASK_BYTES) return false
  const info = generatedImageInfo(mask)
  return (
    info?.mime === 'image/png' &&
    info.width === source.width &&
    info.height === source.height &&
    (mask[25] === 4 || mask[25] === 6)
  )
}
