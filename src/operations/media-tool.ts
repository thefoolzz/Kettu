import { synthesis, recognition } from './speech'
import { DEFAULT_IMAGE_CAPABILITIES } from '@shared/generated-image'
import { imageJob, openAIImages } from './image'
import { check, Fault, int, key, object, uid } from './database'
import { RequestFault, type Gateway } from './gateway'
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
  const rate = await db.one<Rate>(latestRates + ' AND model=?', model)
  const connected = !!imageModel && rate?.protocol === 'image' && (await gateway.connected(rate))
  if (edit) check(imageModel && route?.image?.capabilities.edits)
  if (imageModel) check(connected || (route?.image && route.rate.protocol === 'image'), 'invalid')
  check(rate && (connected || route), 'configuration', 503)
  check((await db.config('live:' + user)) === 'yes', 'liveDenied', 403)
  check(!version || String(rate.version) === version, 'estimateChanged', 409)
  check((connected || rate.protocol === route?.rate.protocol) && !rate.simulated, 'protocol')
  const adapter = connected ? openAIImages(model, DEFAULT_IMAGE_CAPABILITIES) : route?.image
  const image = imageModel && adapter ? imageJob(adapter, input, edit) : undefined
  const { body, quantity } =
    image ?? (Buffer.isBuffer(input) ? recognition(input) : synthesis(input))
  const { id, dispatch } = await ledger.reserve(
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
    const provider = connected ? await gateway.providers!.resolve('image', dispatch) : route!
    const headers = new Headers({ authorization: 'Bearer ' + provider.secret })
    if (typeof body === 'string') headers.set('Content-Type', 'application/json')
    const endpoint = edit ? new URL('edits', provider.endpoint).href : provider.endpoint
    const sendRequest = connected ? gateway.providers!.send : transport
    const payload = connected
      ? JSON.stringify({ ...JSON.parse(String(body)), model: dispatch!.upstream })
      : body
    dispatched = true
    const response = await sendRequest(endpoint, {
      method: 'POST',
      headers,
      body: payload,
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
  } catch (error) {
    if (dispatched && !(error instanceof Fault && error.message === 'providerAddress'))
      await ledger.uncertain(id, 'upstream')
    else await ledger.settle(id, null, 'upstream')
    throw new RequestFault('upstream', id)
  }
}
