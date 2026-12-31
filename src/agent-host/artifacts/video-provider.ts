import { generatedImageInfo, IMAGE_LIMIT } from '@shared/generated-image'
import { isLoopbackHost, isPlatformProvider, type ModelProvider } from '@shared/providers'
import type { GenerateVideoMedia, VideoProvider } from '@shared/video-api'
import { invalidParams } from '../errors'
import { hostFetch, loopbackFetch } from '../network'
import type { ProviderLibrary } from '../providers/library'
import { buildProviderAuthHeaders } from '../providers/probe'
import { MEDIA_REQUEST_TIMEOUT_MS, saveMedia } from './save-media'

type Destination = Pick<
  ModelProvider,
  'id' | 'name' | 'kind' | 'endpoints' | 'key' | 'updatedAt' | 'authKind' | 'disabled'
>
export type MediaProviders = Pick<ProviderLibrary, 'list' | 'get' | 'getSecretKey'>

function endpoint(p: Destination) {
  const base = p.endpoints.chat ?? p.endpoints.responses
  if (
    !base ||
    p.disabled ||
    p.kind === 'plugin' ||
    isPlatformProvider(p.id) ||
    p.key.unconfirmed ||
    (p.authKind !== 'none' && !p.key.set)
  )
    return null
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return null
  }
  const local = isLoopbackHost(url.hostname)
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return null
  return { url, local }
}
export function videoProvider(p: Destination): VideoProvider | null {
  const target = endpoint(p)
  if (!target) return null
  const { id, name, updatedAt } = p
  return { id, name, updatedAt, origin: target.url.origin, local: target.local }
}

// Use the exact saved provider revision. Never follow a redirect or a generated image URL.
export async function generateWithProvider(
  providers: MediaProviders,
  input: Extract<GenerateVideoMedia, { provider: string }>,
  text: string,
  folder: string,
  signal: AbortSignal,
) {
  const provider = providers.get(input.provider)
  const target = provider && endpoint(provider)
  if (!provider || !target || provider.updatedAt !== input.updatedAt)
    throw invalidParams('Media provider changed. Review the destination again.')
  const key = provider.authKind === 'none' ? null : providers.getSecretKey(provider.id)
  if (!key && provider.authKind !== 'none') throw invalidParams('Confirm the provider key first.')
  const { url, local } = target
  const image = input.kind === 'image'
  const base = url.pathname.replace(/\/+$/, '') || '/v1'
  url.pathname = base + (image ? '/images/generations' : '/audio/speech')
  const body = image
    ? { model: input.model, prompt: text, n: 1, response_format: 'b64_json' }
    : { model: input.model, input: text, voice: input.voice, response_format: 'wav' }
  const cancel = AbortSignal.any([signal, AbortSignal.timeout(MEDIA_REQUEST_TIMEOUT_MS)])
  const fetch = local ? loopbackFetch : hostFetch
  const headers = buildProviderAuthHeaders(
    provider.endpoints.chat ? 'chat' : 'responses',
    provider.authKind,
    key,
    provider.headers,
  )
  const response = await fetch(url.href, {
    method: 'POST',
    redirect: 'error',
    signal: cancel,
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    throw invalidParams('Media request failed (HTTP ' + response.status + ').')
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.length
    if (total > IMAGE_LIMIT * (image ? 1.5 : 2)) throw invalidParams('Media response too large.')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  const receipt = response.headers.get('x-request-id')
  const requestId = receipt && /^[a-zA-Z0-9_.:-]{1,128}$/.test(receipt) ? receipt : undefined
  if (image) {
    const encoded: unknown = JSON.parse(bytes.toString('utf8'))?.data?.[0]?.b64_json
    if (typeof encoded !== 'string') throw invalidParams('Expected a base64 image.')
    const data = Buffer.from(encoded, 'base64')
    const info = generatedImageInfo(data)
    if (!info) throw invalidParams('Invalid generated image.')
    return { path: await saveMedia(folder, 'image', info.ext, data, cancel), requestId }
  }
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE')
    throw invalidParams('Expected WAV audio.')
  return { path: await saveMedia(folder, 'speech', 'wav', bytes, cancel), requestId }
}
