import { synthesis, recognition } from './speech'
import { imageJob } from './image'
import { check, Fault, int, key, object, uid } from './database'
import type { Gateway } from './gateway'
import { latestRates } from './ledger'
import type { Rate } from '@shared/operations'

export async function mediaTool(
  gateway: Gateway,
  transport: typeof fetch,
  user: string,
  requestKey: string,
  signal: AbortSignal,
  input: Buffer | Record<string, unknown>,
  imageModel: string | undefined,
  version?: string,
  edit = false,
) {
  const asr = Buffer.isBuffer(input)
  const model = imageModel ?? (asr ? 'deepseek-asr' : 'deepseek-tts')
  const route = gateway.managed.get(model)
  const { ledger } = gateway
  const db = ledger.db
  if (edit) check(imageModel && route?.image?.capabilities.edits)
  if (imageModel) check(route?.image && route.rate.protocol === 'image', 'invalid')
  check(route, 'configuration', 503)
  check((await db.config('live:' + user)) === 'yes', 'liveDenied', 403)
  const rate = await db.get<Rate>(latestRates + ' AND model=?', model)
  check(!version || String(rate.version) === version, 'estimateChanged', 409)
  check(rate.protocol === route.rate.protocol && !rate.simulated, 'protocol')
  const image = imageModel && route.image ? imageJob(route.image, input, edit) : undefined
  const { body, quantity } =
    image ?? (Buffer.isBuffer(input) ? recognition(input) : synthesis(input))
  const { id } = await ledger.reserve(
    user,
    model,
    key(requestKey),
    uid('T'),
    0,
    asr ? rate.maxOutput : quantity,
    rate.version,
  )
  const started = db.now()
  let dispatched = false
  try {
    signal.throwIfAborted()
    const headers = new Headers({ authorization: 'Bearer ' + route.secret })
    if (typeof body === 'string') headers.set('Content-Type', 'application/json')
    dispatched = true
    const endpoint = edit ? new URL('edits', route.endpoint).href : route.endpoint
    const response = await transport(endpoint, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    })
    if (!response.ok) {
      dispatched = response.status >= 500
      await response.body?.cancel()
      throw new Fault('upstream', 502)
    }
    const firstByte = db.now() - started
    let result: Buffer | { text: string; duration_ms: number }
    let used = quantity
    let mime = 'audio/wav'
    if (image) {
      const output = await image.read(response)
      result = output.result
      mime = output.mime
    } else if (asr) {
      const data = object(await response.json())
      check(typeof data.text === 'string', 'upstream', 502)
      const duration = int(data.duration_ms, 0, 120000)
      used = Math.max(1, Math.ceil(duration / 1000))
      result = { text: data.text, duration_ms: duration }
    } else {
      const wav = Buffer.from(await response.arrayBuffer())
      check(
        wav.length > 44 &&
          wav.toString('ascii', 0, 4) === 'RIFF' &&
          wav.toString('ascii', 8, 12) === 'WAVE',
        'upstream',
        502,
      )
      result = wav
    }
    const charged = await db.transaction(async () => {
      if (asr) await db.run('UPDATE dispatches SET quantity=? WHERE ref=?', used, id)
      return ledger.resolve(id, { input: 0, output: 0, cached: 0, writes: 0 }, '', firstByte)
    })
    return { id, result, mime, charged }
  } catch {
    if (dispatched) await ledger.uncertain(id, 'upstream')
    else await ledger.settle(id, null, 'upstream')
    throw new Fault('upstream', 502)
  }
}
