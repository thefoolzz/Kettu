// Disposable media analysis process. Only managed copies may have adjacent cache files.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile, rename, rm, writeFile, stat, realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'
import { RenderInternals } from '@remotion/renderer'
import type { PreviewInput } from './preview'

const ffmpeg = RenderInternals.getExecutablePath({
  type: 'ffmpeg',
  binariesDirectory: null,
  indent: false,
  logLevel: 'error',
}).replace(/app\.asar([/\\])/, 'app.asar.unpacked$1')
const cwd = dirname(ffmpeg)
const options = {
  cwd,
  windowsHide: true,
  timeout: 120000,
  env: { ...process.env, ...(process.platform === 'darwin' ? { DYLD_LIBRARY_PATH: cwd } : {}) },
}
const input = (file: string, codec?: string) => [
  '-nostdin',
  '-loglevel',
  'error',
  '-threads',
  '1',
  '-protocol_whitelist',
  'file',
  ...(codec ? ['-f', 'image2', '-pattern_type', 'none', '-c:v', codec] : []),
  '-i',
  file,
]

async function waveform(file: string): Promise<number[]> {
  const child = spawn(
    ffmpeg,
    [...input(file), '-vn', '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', '-f', 'wav', '-'],
    { ...options, stdio: ['ignore', 'pipe', 'ignore'] },
  )
  const peaks: number[] = []
  let count = 0,
    peak = 0,
    block = 200
  let head: Buffer = Buffer.alloc(0)
  let ready = false
  const done = new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => (code === 0 ? resolve() : reject(new Error('Audio unavailable'))))
  })
  child.stdout.on('data', (chunk: Buffer) => {
    let data = head.length ? Buffer.concat([head, chunk]) : chunk
    if (!ready) {
      const start = data.indexOf('data')
      if (start < 0 || start + 8 > data.length) {
        if (data.length > 65536) child.kill()
        else head = data
        return
      }
      ready = true
      data = data.subarray(start + 8)
    }
    head = data.length % 2 ? data.subarray(-1) : Buffer.alloc(0)
    for (let i = 0; i + 1 < data.length; i += 2) {
      peak = Math.max(peak, Math.abs(data.readInt16LE(i)))
      if (++count < block) continue
      peaks.push(Math.min(255, Math.round(Math.sqrt(peak / 32768) * 255)))
      peak = count = 0
      if (peaks.length === 24000) {
        for (let j = 0; j < 12000; j++) peaks[j] = Math.max(peaks[2 * j], peaks[2 * j + 1])
        peaks.length = 12000
        block *= 2
      }
    }
  })
  await done
  if (count) peaks.push(Math.min(255, Math.round(Math.sqrt(peak / 32768) * 255)))
  return peaks
}
async function sampleFrames(file: string, seconds: number, coverAt?: number) {
  const count = coverAt !== undefined ? 1 : Math.min(8, Math.max(1, Math.ceil(seconds * 2)))
  const stills: string[] = []
  // Seek over long footage. Decode short shots in one pass to keep scrubbing responsive.
  const seek = coverAt !== undefined || seconds > 12
  const header = Buffer.from([0xff, 0xd8, 0xff])
  for (let i = 0; i < (seek ? count : 1); i++) {
    const { stdout } = await promisify(execFile)(
      ffmpeg,
      [
        ...(seek ? ['-ss', String(coverAt ?? (seconds * (i + 0.5)) / count)] : []),
        ...input(file),
        '-an',
        '-vf',
        coverAt !== undefined
          ? 'scale=480:480:force_original_aspect_ratio=decrease'
          : 'scale=240:180:force_original_aspect_ratio=decrease',
        ...(seek ? [] : ['-r', String(count / seconds)]),
        '-frames:v',
        String(seek ? 1 : count),
        '-c:v',
        'mjpeg',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { ...options, timeout: 15000, encoding: 'buffer' },
    )
    let start = stdout.indexOf(header)
    while (start >= 0 && stills.length < count) {
      const next = stdout.indexOf(header, start + header.length)
      const bytes = stdout.subarray(start, next < 0 ? stdout.length : next)
      if (bytes.length > 2 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9) {
        stills.push('data:image/jpeg;base64,' + bytes.toString('base64'))
      }
      start = next
    }
  }
  return stills
}

async function levels(file: string, range: NonNullable<PreviewInput['measure']>) {
  const { stderr } = await promisify(execFile)(
    ffmpeg,
    [
      ...input(file),
      '-loglevel',
      'info',
      '-vn',
      '-af',
      'atrim=start=' +
        range.start +
        ':duration=' +
        range.duration +
        ',apad=whole_dur=0.5,loudnorm=I=-18:TP=-1.5:LRA=11:print_format=json',
      '-f',
      'null',
      '-',
    ],
    options,
  )
  const stats = stderr.match(/\{\s*"input_i"[^{}]*\}/g)?.at(-1)
  if (!stats) return
  const data = JSON.parse(stats)
  const lufs = Number(data.input_i)
  const peak = Number(data.input_tp)
  if (Number.isFinite(lufs) && Number.isFinite(peak)) return { lufs, peak }
}

async function encodeProxy(file: string, proxy: string, limit: 960 | 480) {
  try {
    if ((await realpath(proxy)) === proxy && (await stat(proxy)).size > 0) return
  } catch {
    // A cache miss is expected the first time this size is requested.
  }
  const tmp = proxy + '.' + randomUUID() + '.mp4'
  try {
    await promisify(execFile)(
      ffmpeg,
      [
        ...input(file),
        '-vf',
        `scale='min(iw,${limit})':'min(ih,${limit})':force_original_aspect_ratio=decrease:force_divisible_by=2`,
        '-threads',
        '1',
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        // Short GOPs keep timeline scrubbing and incoming cuts cheap to decode.
        '-g',
        '15',
        '-bf',
        '0',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '23',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        tmp,
      ],
      { ...options, timeout: 1800000 },
    )
    await rename(tmp, proxy)
  } finally {
    await rm(tmp, { force: true })
  }
}

async function make(media: PreviewInput) {
  const { file, kind } = media
  if ((await realpath(file)) !== file) throw new Error('Missing source')
  if (media.proxyRequest) {
    const { base, action } = media.proxyRequest
    if (action === 'clear') {
      await Promise.all(['.mp4', '.quarter.mp4'].map((ext) => rm(base + ext, { force: true })))
    } else {
      const low = action === 'quarter'
      await encodeProxy(file, base + (low ? '.quarter.mp4' : '.mp4'), low ? 480 : 960)
    }
    return { peaks: [], poster: false }
  }
  if (media.measure) return { peaks: [], poster: false, levels: await levels(file, media.measure) }
  const stills =
    kind === 'video' && media.seconds
      ? await sampleFrames(file, media.seconds, media.coverAt).catch(() => [])
      : undefined
  if (media.coverAt !== undefined) return { peaks: [], stills, poster: false }
  if (!media.managed) {
    const peaks = kind === 'audio' || kind === 'video' ? await waveform(file).catch(() => []) : []
    return { peaks, stills, poster: false }
  }
  const cache = file + '.preview.json'
  const temporary = file + '.' + randomUUID()
  try {
    if ((await realpath(cache)) === cache && (await stat(cache)).size < 200000) {
      const data = JSON.parse(await readFile(cache, 'utf8'))
      if (
        Array.isArray(data.peaks) &&
        data.peaks.length <= 24000 &&
        data.peaks.every(
          (p: unknown) => typeof p === 'number' && Number.isInteger(p) && p >= 0 && p <= 255,
        ) &&
        (kind === 'audio' || (data.poster && (await realpath(file + '.jpg')) === file + '.jpg'))
      )
        return { peaks: data.peaks, poster: !!data.poster, stills }
    }
  } catch {
    /* Rebuild a missing cache. */
  }
  const peaks = kind === 'image' ? [] : await waveform(file).catch(() => [])
  let poster = false
  try {
    if (kind !== 'audio') {
      const image = file + '.jpg'
      // Managed copies omit extensions, so image2 needs an explicit input decoder.
      const codec =
        media.mime === 'image/jpeg'
          ? 'mjpeg'
          : media.mime === 'image/png'
            ? 'png'
            : media.mime === 'image/gif'
              ? 'gif'
              : undefined
      await promisify(execFile)(
        ffmpeg,
        [
          ...input(file, codec),
          '-vf',
          'scale=320:320:force_original_aspect_ratio=decrease',
          '-frames:v',
          '1',
          '-c:v',
          'mjpeg',
          '-f',
          'image2',
          '-update',
          '1',
          temporary + '.jpg',
        ],
        options,
      )
      await rename(temporary + '.jpg', image)
      poster = true
    }
  } catch {
    await rm(temporary + '.jpg', { force: true })
  }
  const result = { peaks, poster }
  await writeFile(temporary, JSON.stringify(result), { flag: 'wx', mode: 0o600 })
  await rename(temporary, cache)
  return { ...result, stills }
}
const port = process.parentPort
port.once('message', ({ data }) => {
  void make(data).then(
    (result) => port.postMessage(result),
    () => port.postMessage(null),
  )
})
