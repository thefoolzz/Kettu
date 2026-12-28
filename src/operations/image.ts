import {
  generatedImageInfo,
  imageOptions,
  IMAGE_LIMIT,
  IMAGE_EDIT_BYTES,
  IMAGE_EDIT_COUNT,
  validEditMask,
  type ImageOptions,
  type ImageCapabilities,
} from '@shared/generated-image'
import { check, object } from './database'

export interface ImageAdapter {
  capabilities: ImageCapabilities
  encode(options: ImageOptions): string
  edit?(options: ImageOptions, input: EditFiles): FormData
  decode(response: Response): Promise<Buffer>
}

export function openAIImages(upstream: string, capabilities: ImageCapabilities): ImageAdapter {
  return {
    capabilities,
    encode: (options) => JSON.stringify({ model: upstream, ...options }),
    edit: capabilities.edits
      ? (options, input) => {
          const body = new FormData()
          body.set('model', upstream)
          for (const [key, value] of Object.entries(options)) body.set(key, String(value))
          for (const [index, file] of input.images.entries())
            body.append(
              input.images.length === 1 ? 'image' : 'image[]',
              file,
              'image-' + (index + 1) + '.' + file.type.slice(6),
            )
          if (input.mask) body.set('mask', input.mask, 'mask.png')
          return body
        }
      : undefined,
    decode: readImage,
  }
}

interface EditFiles {
  images: Blob[]
  mask?: Blob
}

// Normalize multipart uploads before forwarding through a second gateway. Only image bytes and
// supported scalar fields survive. Filenames, paths and external URLs never reach the provider.
export async function multipartEdit(form: FormData): Promise<Record<string, unknown>> {
  const fields: Record<string, unknown> = Object.create(null)
  const images: unknown[] = []
  let imageKey = ''
  for (const [key, value] of form) {
    if (key === 'image' || key === 'image[]' || key === 'mask') {
      check(typeof value !== 'string' && value.size > 0 && value.size <= IMAGE_EDIT_BYTES)
      check(['image/png', 'image/jpeg', 'image/webp'].includes(value.type))
      const bytes = Buffer.from(await value.arrayBuffer())
      const ref = { image_url: 'data:' + value.type + ';base64,' + bytes.toString('base64') }
      if (key === 'mask') {
        check(!fields.mask)
        fields.mask = ref
      } else {
        check((!imageKey || imageKey === key) && images.length < IMAGE_EDIT_COUNT)
        imageKey = key
        images.push(ref)
      }
    } else {
      check(typeof value === 'string' && !Object.hasOwn(fields, key) && key !== 'images')
      if (key === 'n' || key === 'output_compression') {
        check(/^\d{1,3}$/.test(value))
        fields[key] = Number(value)
      } else fields[key] = value
    }
  }
  return { ...fields, images }
}

function editFiles(images: unknown, mask: unknown): EditFiles {
  check(Array.isArray(images) && images.length > 0 && images.length <= IMAGE_EDIT_COUNT)
  let remaining = IMAGE_EDIT_BYTES
  const load = (ref: unknown) => {
    const item = object(ref)
    const url = item.image_url
    check(Object.keys(item).length === 1 && typeof url === 'string')
    const prefix = /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url)
    check(prefix && url.length - prefix[0].length <= Math.ceil(remaining / 3) * 4)
    const encoded = url.slice(prefix[0].length)
    const bytes = Buffer.from(encoded, 'base64')
    remaining -= bytes.length
    const info = generatedImageInfo(bytes)
    check(remaining >= 0 && bytes.toString('base64') === encoded && info && info.mime === prefix[1])
    return { bytes, info, file: new Blob([bytes], { type: info.mime }) }
  }
  const sources = images.map(load)
  const overlay = mask === undefined ? undefined : load(mask)
  if (overlay) check(validEditMask(overlay.bytes, sources[0]!.info))
  return { images: sources.map((s) => s.file), mask: overlay?.file }
}

export function imageJob(adapter: ImageAdapter, input: unknown, edit = false) {
  const { images, mask, ...args } = object(input)
  const options = imageOptions(edit ? args : input, adapter.capabilities)
  check(options)
  let body: string | FormData
  if (edit) {
    check(adapter.capabilities.edits && adapter.edit)
    body = adapter.edit(options, editFiles(images, mask))
  } else body = adapter.encode(options)
  return {
    quantity: 1,
    body,
    async read(response: Response) {
      const result = await adapter.decode(response)
      const info = generatedImageInfo(result)
      check(info && info.mime === 'image/' + options.output_format)
      check(options.size === 'auto' || options.size === info.width + 'x' + info.height)
      return { result, mime: info.mime }
    },
  }
}

// The upstream returns inline bytes. Never fetch a URL from a model response.
async function readImage(response: Response) {
  const encodedLimit = Math.ceil(IMAGE_LIMIT / 3) * 4
  const chunks: Uint8Array[] = []
  let length = 0
  check(response.body)
  for await (const chunk of response.body) {
    length += chunk.length
    check(length <= encodedLimit + 65536)
    chunks.push(chunk)
  }
  const { data, error } = object(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  check(!error && Array.isArray(data) && data.length === 1)
  const { b64_json, url } = object(data[0])
  const encoded =
    b64_json ??
    (typeof url === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(url)
      ? url.slice(url.indexOf(',') + 1)
      : null)
  check(typeof encoded === 'string' && encoded.length <= encodedLimit)
  const result = Buffer.from(encoded, 'base64')
  check(result.toString('base64') === encoded)
  return result
}
