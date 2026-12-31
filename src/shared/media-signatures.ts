import {
  mediaKindOfName,
  type MediaAudioType,
  type MediaImageType,
  type MediaVideoType,
} from './media'

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** 128 random bits in base32, lowercase, so the token survives as a URL's host. */
export function mediaToken(bytes: Buffer): string {
  let out = ''
  let bits = 0
  let value = 0
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

/** A picture's format by its signature, not its name; null when it is none of these. */
export function imageType(bytes: Buffer): Exclude<MediaImageType, 'image/svg+xml'> | null {
  const ascii = (start: number, end: number) => bytes.toString('latin1', start, end)
  if (bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a') return 'image/gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp'
  if (ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) return 'image/avif'
  if (ascii(0, 2) === 'BM') return 'image/bmp'
  if (ascii(0, 4) === '\0\0\x01\0') return 'image/x-icon'
  return null
}

export type AvType =
  { kind: 'audio'; mimeType: MediaAudioType } | { kind: 'video'; mimeType: MediaVideoType }

const audio = (mimeType: MediaAudioType): AvType => ({ kind: 'audio', mimeType })
const video = (mimeType: MediaVideoType): AvType => ({ kind: 'video', mimeType })

// ISO base media brands that hold pictures, not sound or video.
const IMAGE_BRANDS = new Set(['avif', 'avis', 'heic', 'heix', 'hevc', 'mif1', 'msf1'])

/** An EBML element's size or ID, a variable-length integer; null when cut or too long. */
function vint(b: Buffer, at: number): { value: number; length: number } | null {
  const first = b[at]
  if (first === undefined || first === 0) return null
  const length = Math.clz32(first) - 23
  if (length > 8 || at + length > b.length) return null
  let value = first & (0xff >> length)
  for (let i = 1; i < length; i++) value = value * 256 + b[at + i]!
  return { value, length }
}

/** The DocType of an EBML header, `webm` or `matroska`, read from its first element. */
function ebmlDocType(b: Buffer): string | null {
  const header = vint(b, 4)
  if (!header) return null
  const end = Math.min(b.length, 4 + header.length + header.value)
  let at = 4 + header.length
  while (at + 2 < end) {
    const id = b.readUInt16BE(at)
    const size = vint(b, at + 2)
    if (!size) return null
    const start = at + 2 + size.length
    if (id === 0x4282) return b.toString('latin1', start, Math.min(end, start + size.value))
    at = start + size.value
  }
  return null
}

/**
 * Audio or video by the container's first bytes, never the name. The name settles only what the
 * bytes leave open: an MP4 or WebM container holds either, and an ID3 tag fronts MP3 or AAC.
 */
export function avType(b: Buffer, name: string): AvType | null {
  const ascii = (start: number, end: number) => b.toString('latin1', start, end)
  const named = mediaKindOfName(name)
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12)
    if (IMAGE_BRANDS.has(brand)) return null
    if (brand === 'qt  ') return video('video/quicktime')
    if (/^M4[ABP] $/.test(brand) || named === 'audio') return audio('audio/mp4')
    return video('video/mp4')
  }
  if (b.length >= 4 && b.readUInt32BE(0) === 0x1a45dfa3) {
    const docType = ebmlDocType(b)
    if (docType === 'webm') return named === 'audio' ? audio('audio/webm') : video('video/webm')
    return docType === 'matroska' ? video('video/x-matroska') : null
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return audio('audio/wav')
  if (ascii(0, 4) === 'OggS') return audio('audio/ogg')
  if (ascii(0, 4) === 'fLaC') return audio('audio/flac')
  if (ascii(0, 3) === 'ID3') return audio(/\.aac$/i.test(name) ? 'audio/aac' : 'audio/mpeg')
  if (b.length >= 3 && b[0] === 0xff) {
    // ADTS: sync, MPEG version, layer 0.
    if ((b[1]! & 0xf6) === 0xf0) return audio('audio/aac')
    // An MPEG audio frame: sync, a version and a layer that are not reserved, a valid bitrate.
    const frame =
      (b[1]! & 0xe0) === 0xe0 &&
      ((b[1]! >> 3) & 3) !== 1 &&
      ((b[1]! >> 1) & 3) !== 0 &&
      b[2]! >> 4 !== 15
    if (frame) return audio('audio/mpeg')
  }
  return null
}
