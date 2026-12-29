import { randomUUID } from 'node:crypto'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  defaultImageModel,
  generatedImageInfo,
  imageOptions,
  IMAGE_TOOL_NAME,
  IMAGE_ROUTE,
  IMAGE_EDIT_ROUTE,
  IMAGE_EDIT_COUNT,
  IMAGE_EDIT_BYTES,
  validEditMask,
  IMAGE_PROMPT_LIMIT,
  IMAGE_LIMIT,
  type ImageCapabilities,
} from '@shared/generated-image'
import { ATTACHMENT_LIMIT } from '@shared/attachments'
import { RECEIPT_ID } from '@shared/turn-receipts'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import type { PlatformCatalog } from '@shared/host-control'
import { receiptHeaders } from '../providers/turn-receipts'
import { loopbackFetch } from '../network'
import { MEDIA_REQUEST_TIMEOUT_MS, saveMedia } from './save-media'
import type { Caller } from './tools'

type ImageAccess = NonNullable<PlatformCatalog['image']> & { origin: string }

export function imageTools(access?: ImageAccess | null): Tool[] {
  if (!access?.models.length) return []
  const { models } = access
  const fallback = defaultImageModel(models)
  const editing = models.some((m) => m.capabilities.edits)
  const index = { type: 'integer', minimum: 1, maximum: ATTACHMENT_LIMIT }
  const choices = (field: Exclude<keyof ImageCapabilities, 'compression' | 'edits'>) => [
    ...new Set(models.flatMap((m) => m.capabilities[field])),
  ]
  const modelHelp = models
    .map(
      ({ id, capabilities: c }) =>
        id +
        ' (' +
        [c.sizes, c.qualities, c.formats, c.backgrounds]
          .map((items) => items.join('/'))
          .join(', ') +
        (c.compression ? ', compression' : '') +
        (c.edits ? ', edits' : '') +
        ')',
    )
    .join('. ')
  return [
    {
      name: IMAGE_TOOL_NAME,
      title: editing ? 'Generate or edit an image' : 'Generate an image',
      _meta: { 'anthropic/alwaysLoad': true },
      description:
        (editing
          ? 'Generate from text, or edit the current user images with image and optional mask. For edits always supply image. Never substitute text generation. '
          : 'Generate from text only. ') +
        'One paid image per explicit request. Returns a new relative file path for preview. Never retry automatically.',
      inputSchema: {
        type: 'object',
        properties: {
          model: {
            type: 'string',
            enum: models.map((m) => m.id),
            ...(fallback && { default: fallback.id }),
            description: 'Models and supported options. ' + modelHelp,
          },
          prompt: { type: 'string', minLength: 1, maxLength: IMAGE_PROMPT_LIMIT },
          ...(editing && {
            image: {
              anyOf: [
                index,
                {
                  type: 'array',
                  items: index,
                  minItems: 1,
                  maxItems: IMAGE_EDIT_COUNT,
                  uniqueItems: true,
                },
              ],
              description:
                '1-based image number in the current user message, or an array with the source first and references next. Omit for text generation. No paths or URLs.',
            },
            mask: {
              ...index,
              description:
                'Number of a separate PNG in this message matching the first image. Transparent pixels mark the edit area. Requires image.',
            },
          }),
          n: { type: 'integer', enum: [1], default: 1 },
          size: {
            type: 'string',
            enum: choices('sizes'),
            description: 'Width x height in pixels, or auto.',
          },
          quality: { type: 'string', enum: choices('qualities') },
          background: {
            type: 'string',
            enum: choices('backgrounds'),
            description: 'Transparency requires PNG or WebP.',
          },
          output_format: {
            type: 'string',
            enum: choices('formats'),
            description: 'Use PNG for a picture board or transparency.',
          },
          ...(models.some((m) => m.capabilities.compression) && {
            output_compression: {
              type: 'integer',
              minimum: 0,
              maximum: 100,
              description: 'JPEG or WebP only.',
            },
          }),
          transparent_background: {
            type: 'boolean',
            description: 'Legacy alias for background. Omit when specifying background.',
          },
        },
        required: fallback ? ['prompt'] : ['prompt', 'model'],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: {
          operation: { type: 'string', enum: ['generate', 'edit'] },
          path: { type: 'string' },
          model: { type: 'string' },
          mimeType: { type: 'string' },
          width: { type: 'integer' },
          height: { type: 'integer' },
          bytes: { type: 'integer' },
          requestId: { type: 'string' },
          chargedCny: { type: 'number' },
        },
        required: ['operation', 'path', 'model', 'mimeType', 'width', 'height', 'bytes'],
        additionalProperties: false,
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
  ]
}

const fail = (text: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text }],
})

type ReadImages = (sessionId: string, indices: readonly number[]) => Promise<Buffer[] | null>

async function editInput(sessionId: string, image: unknown, mask: unknown, read: ReadImages) {
  const sources: unknown[] = Array.isArray(image) ? image : [image]
  const indices = mask === undefined ? sources : [...sources, mask]
  const isIndex = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= ATTACHMENT_LIMIT
  if (
    !sources.length ||
    sources.length > IMAGE_EDIT_COUNT ||
    !indices.every(isIndex) ||
    new Set(indices).size !== indices.length
  )
    return 'Use distinct 1-based image numbers from the current user message. A mask requires a source image.'
  const files = await read(sessionId, indices).catch(() => null)
  if (!files || files.length !== indices.length)
    return 'These images are no longer available in the current user message.'
  const first = generatedImageInfo(files[0]!)
  if (!first) return 'Choose a PNG, JPEG or WebP source image.'
  if (mask !== undefined && !validEditMask(files.at(-1)!, first))
    return 'Use a PNG mask with alpha under 4 MiB and the same dimensions as the first image.'
  const images = []
  let bytes = 0
  for (const file of files) {
    bytes += file.length
    if (bytes > IMAGE_EDIT_BYTES) return 'Images and mask together must fit in 16 MiB.'
    const info = generatedImageInfo(file)
    if (!info) return 'Only PNG, JPEG and WebP images are supported.'
    images.push({ image_url: 'data:' + info.mime + ';base64,' + file.toString('base64') })
  }
  return mask === undefined ? { images } : { images, mask: images.pop() }
}

export async function callImage(
  access: ImageAccess | null,
  caller: Caller,
  input: unknown,
  signal?: AbortSignal,
  read?: ReadImages,
  job?: { id: string; receipt: (id: string) => void },
): Promise<CallToolResult> {
  const folder = caller.folder || caller.project
  if (!folder || caller.external || caller.subagent || !access)
    return fail('Image generation is unavailable for this session or account.')
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return fail('Expected image options.')
  const { image, mask, ...args } = input as Record<string, unknown>
  const edit = image !== undefined || mask !== undefined
  const id = args.model
  const model =
    id === undefined ? defaultImageModel(access.models) : access.models.find((m) => m.id === id)
  if (!model) return fail('Choose an available image model from the tool schema.')
  if (edit && (!model.capabilities.edits || !read))
    return fail('This model or session does not support edits. No image was generated.')
  const options = imageOptions(args, model.capabilities)
  if (!options)
    return fail(
      'Check the prompt and the selected model’s size, quality, background and format. Transparent JPEG and PNG compression are unsupported.',
    )
  const files = edit && read ? await editInput(caller.sessionId, image, mask, read) : {}
  if (typeof files === 'string') return fail(files)
  const timeout = AbortSignal.timeout(MEDIA_REQUEST_TIMEOUT_MS)
  const cancel = signal ? AbortSignal.any([signal, timeout]) : timeout
  let requestId: string | undefined
  const failed = (reason: string) =>
    fail(
      reason +
        (requestId ? ' Check the receipt for request ' + requestId + '.' : ' Check usage.') +
        ' Do not retry automatically.',
    )
  try {
    const response = await loopbackFetch(access.origin + (edit ? IMAGE_EDIT_ROUTE : IMAGE_ROUTE), {
      method: 'POST',
      redirect: 'error',
      signal: cancel,
      body: JSON.stringify({ ...options, ...files, model: model.id }),
      headers: {
        ...receiptHeaders(caller.sessionId),
        ...(edit && { 'x-image-model': model.id }),
        authorization: 'Bearer ' + access.token,
        'content-type': 'application/json',
        'idempotency-key': job?.id ?? randomUUID(),
      },
    })
    const receipt = response.headers.get('x-request-id')
    if (receipt && RECEIPT_ID.test(receipt)) {
      requestId = receipt
      job?.receipt(receipt)
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      if (requestId) return failed('The image request did not return an image.')
      if (response.status === 400)
        return fail(
          'The model rejected the image options or input. Check the image format and mask dimensions.',
        )
      if (response.status === 413)
        return fail('The image request is too large. Use fewer or smaller inputs.')
      if (response.status === 402) return fail('Insufficient account balance.')
      if (response.status === 409)
        return fail(
          'Check the current model, account limits and previous request before trying again.',
        )
      return failed('Image request failed (HTTP ' + response.status + ').')
    }
    const chunks: Uint8Array[] = []
    let length = 0
    for await (const chunk of response.body) {
      length += chunk.length
      if (length > IMAGE_LIMIT) return failed('Image exceeds 32 MiB.')
      chunks.push(chunk)
    }
    const data = Buffer.concat(chunks)
    const info = generatedImageInfo(data)
    if (
      !info ||
      info.mime !== response.headers.get('content-type')?.split(';')[0] ||
      (options.size !== 'auto' && options.size !== info.width + 'x' + info.height) ||
      info.mime !== 'image/' + options.output_format
    )
      return failed('Invalid image response.')
    const file = await saveMedia(folder, 'image', info.ext, data, cancel)
    const charged = response.headers.get('x-charged-micro-cny')
    const result = {
      operation: edit ? 'edit' : 'generate',
      path: file,
      model: model.id,
      width: info.width,
      height: info.height,
      mimeType: info.mime,
      bytes: data.length,
      ...(requestId && { requestId }),
      ...(charged && /^\d+$/.test(charged) && { chargedCny: Number(charged) / MICRO_CNY_PER_YUAN }),
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      structuredContent: result,
    }
  } catch {
    if (cancel.aborted) return failed('Image request cancelled or timed out.')
    return failed('Unable to complete the image request. Check the working folder.')
  }
}
