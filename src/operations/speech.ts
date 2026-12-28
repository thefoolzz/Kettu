import { check } from './database'

export function synthesis(params: Record<string, unknown>) {
  const { text, voice_id: voice = 'stella' } = params
  check(typeof text === 'string' && text.trim() && (voice === 'stella' || voice === 'tide'))
  const quantity = Array.from(text).reduce((n, ch) => n + (/\p{Script=Han}/u.test(ch) ? 2 : 1), 0)
  const body = JSON.stringify({ text, voice_id: voice, format: 'wav' })
  check(quantity <= 10000 && Buffer.byteLength(body) <= 65536)
  return { quantity, body }
}

export function recognition(file: Buffer) {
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
