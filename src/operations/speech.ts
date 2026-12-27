import { check, Fault, int, key, object, uid } from './database'
import type { Gateway } from './gateway'
import { latestRates } from './ledger'
import type { Rate } from '@shared/operations'

function synthesis(params: Record<string, unknown>) {
  const { text, voice_id: voice = 'stella' } = params
  check(typeof text === 'string' && text.trim() && (voice === 'stella' || voice === 'tide'))
  const quantity = Array.from(text).reduce((n, ch) => n + (/\p{Script=Han}/u.test(ch) ? 2 : 1), 0)
  const body = JSON.stringify({ text, voice_id: voice, format: 'wav' })
  check(quantity <= 10000 && Buffer.byteLength(body) <= 65536)
  return { quantity, body }
}

function recognition(file: Buffer) {
  const ogg = file.toString('ascii', 0, 4) === 'OggS'
  check(
    ogg || (file.toString('ascii', 0, 4) === 'RIFF' && file.toString('ascii', 8, 12) === 'WAVE'),
    'invalidAudio',
  )
  const body = new FormData()
  const ext = ogg ? 'ogg' : 'wav'
  body.set('file', new Blob([new Uint8Array(file)], { type: 'audio/' + ext }), 'audio.' + ext)
  return { body, quantity: 120 }
}

export async function speech(
  gateway: Gateway,
  transport: typeof fetch,
  user: string,
  requestKey: string,
  signal: AbortSignal,
  input: Buffer | Record<string, unknown>,
  version?: string,
) {
  const asr = Buffer.isBuffer(input)
  const model = asr ? 'deepseek-asr' : 'deepseek-tts'
  const route = gateway.managed.get(model)
  const { ledger } = gateway
  const db = ledger.db
  check(route, 'configuration', 503)
  check((await db.config('live:' + user)) === 'yes', 'liveDenied', 403)
  const rate = await db.get<Rate>(latestRates + ' AND model=?', model)
  check(!version || String(rate.version) === version, 'estimateChanged', 409)
  check(rate.protocol === route.rate.protocol && !rate.simulated, 'protocol')
  const { body, quantity } = Buffer.isBuffer(input) ? recognition(input) : synthesis(input)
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
    if (!asr) headers.set('Content-Type', 'application/json')
    dispatched = true
    const response = await transport(route.endpoint, {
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
    if (asr) {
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
    await db.transaction(async () => {
      if (asr) await db.run('UPDATE dispatches SET quantity=? WHERE ref=?', used, id)
      await ledger.resolve(id, { input: 0, output: 0, cached: 0, writes: 0 }, '', firstByte)
    })
    return { id, result }
  } catch {
    if (dispatched) await ledger.uncertain(id, 'upstream')
    else await ledger.settle(id, null, 'upstream')
    throw new Fault('upstream', 502)
  }
}
