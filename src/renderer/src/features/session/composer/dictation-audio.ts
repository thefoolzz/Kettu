import { DICTATION_RATE, MAX_DICTATION_BYTES, MAX_DICTATION_SECONDS } from '@shared/dictation'
import { base64Bytes } from '../media/carried'
import workletUrl from './dictation-worklet.js?url&no-inline'

const METADATA_TIMEOUT_MS = 10_000
// Enumeration is only a preflight. Leave most of the one-use grant for getUserMedia.
const ENUMERATE_TIMEOUT_MS = 2_000
// A stalled audio thread must not leave the composer waiting for its last samples.
const FLUSH_TIMEOUT_MS = 1_000

// A compressed recording can expand to minutes of PCM. Inspect the container first, using
// the same bytes for Web Audio so an on-disk change cannot bypass the duration check.
async function recordingData(file: File, signal: AbortSignal): Promise<ArrayBuffer> {
  const reader = new FileReader()
  const media = new Audio()
  const metadata = Promise.withResolvers<string>()
  const abort = () => metadata.reject(signal.reason)
  const timer = setTimeout(
    () => metadata.reject(new Error('Metadata timeout')),
    METADATA_TIMEOUT_MS,
  )
  signal.addEventListener('abort', abort, { once: true })
  try {
    media.preload = 'metadata'
    reader.onerror = () => metadata.reject(reader.error)
    reader.onload = () => {
      const url = reader.result
      if (typeof url !== 'string') return metadata.reject(new Error('Unreadable recording'))
      media.onerror = () => metadata.reject(media.error)
      media.onloadedmetadata = () => {
        if (Number.isFinite(media.duration)) return metadata.resolve(url)
        // MediaRecorder WebM can omit the duration. Seek past the limit to find the end
        // without decoding the entire recording into an AudioBuffer.
        media.ondurationchange = () => {
          if (Number.isFinite(media.duration)) metadata.resolve(url)
        }
        media.onseeked = () => {
          if (media.currentTime > MAX_DICTATION_SECONDS)
            metadata.reject(new RangeError('Recording duration'))
        }
        try {
          media.currentTime = MAX_DICTATION_SECONDS + 1
        } catch (error) {
          metadata.reject(error)
        }
      }
      media.src = url
    }
    reader.readAsDataURL(file)
    const url = await metadata.promise
    signal.throwIfAborted()
    if (!(media.duration > 0 && media.duration <= MAX_DICTATION_SECONDS))
      throw new RangeError('Recording duration')
    return base64Bytes(url.slice(url.lastIndexOf(',') + 1)).buffer as ArrayBuffer
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    reader.onload = null
    reader.onerror = null
    if (reader.readyState === FileReader.LOADING) reader.abort()
    media.onloadedmetadata = null
    media.ondurationchange = null
    media.onseeked = null
    media.onerror = null
    media.removeAttribute('src')
    media.load()
  }
}

export async function readRecording(file: File, signal: AbortSignal): Promise<Float32Array> {
  signal.throwIfAborted()
  if (!file.size || file.size > MAX_DICTATION_BYTES) throw new RangeError('Recording size')
  const data = await recordingData(file, signal)
  signal.throwIfAborted()
  // decodeAudioData resamples to the context's rate but preserves the source channels.
  const decoder = new OfflineAudioContext(1, 1, DICTATION_RATE)
  const audio = await decoder.decodeAudioData(data)
  signal.throwIfAborted()
  if (!audio.length || audio.length > MAX_DICTATION_SECONDS * DICTATION_RATE)
    throw new RangeError('Recording duration')
  if (audio.numberOfChannels === 1) return audio.getChannelData(0)

  const mixer = new OfflineAudioContext(1, audio.length, DICTATION_RATE)
  const source = mixer.createBufferSource()
  source.buffer = audio
  source.connect(mixer.destination)
  source.start()
  const rendered = await mixer.startRendering()
  signal.throwIfAborted()
  return rendered.getChannelData(0)
}

interface Microphone {
  stop(): Promise<void>
}

export function captureMicrophone(
  signal: AbortSignal,
  onSamples: (samples: Float32Array) => void,
  onEnded: (error?: unknown) => void,
): Promise<Microphone> {
  if (signal.aborted) return Promise.reject(signal.reason)
  const opening = Promise.withResolvers<Microphone>()
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let source: MediaStreamAudioSourceNode | undefined
  let node: AudioWorkletNode | undefined
  let listening = false
  let closed = false
  let flushing: PromiseWithResolvers<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function releaseMicrophone() {
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    stream = undefined
  }

  function close(error?: unknown) {
    if (closed) return
    closed = true
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    releaseMicrophone()
    source?.disconnect()
    if (node) {
      node.onprocessorerror = null
      node.port.onmessage = null
      node.port.onmessageerror = null
      node.port.close()
    }
    if (context) context.onstatechange = null
    const stopped = context?.close().catch(() => {})
    if (!listening) opening.reject(error ?? signal.reason)
    else if (flushing) {
      if (error) flushing.reject(error)
      else flushing.resolve(stopped)
    } else if (!signal.aborted) onEnded(error)
  }

  function cancel() {
    close()
  }

  function stop(): Promise<void> {
    if (flushing) return flushing.promise
    if (closed || !node) return Promise.resolve()
    flushing = Promise.withResolvers<void>()
    releaseMicrophone()
    timer = setTimeout(() => close(new Error('Audio worklet timed out')), FLUSH_TIMEOUT_MS)
    node.port.postMessage('stop')
    return flushing.promise
  }

  async function start() {
    const media = navigator.mediaDevices
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), ENUMERATE_TIMEOUT_MS)
    })
    const devices = await Promise.race([media.enumerateDevices?.().catch(() => null), timeout])
    clearTimeout(timer)
    if (closed) return
    if (devices && !devices.some((device) => device.kind === 'audioinput'))
      throw new DOMException('No microphone', 'NotFoundError')

    stream = await media.getUserMedia({ audio: true, video: false })
    // getUserMedia cannot be aborted while the OS is waiting for permission.
    if (closed) return releaseMicrophone()
    const track = stream.getAudioTracks()[0]
    if (!track || track.readyState === 'ended')
      throw new DOMException('No microphone', 'NotFoundError')
    track.onended = () => close(new DOMException('Microphone disconnected', 'NotFoundError'))

    context = new AudioContext({ sampleRate: DICTATION_RATE })
    await context.audioWorklet.addModule(workletUrl)
    if (closed) return
    node = new AudioWorkletNode(context, 'kettu-dictation', {
      channelCount: 1,
      channelCountMode: 'explicit',
      numberOfOutputs: 0,
    })
    node.onprocessorerror = close
    node.port.onmessageerror = close
    node.port.onmessage = ({ data }: MessageEvent<Float32Array | null>) => {
      if (closed) return
      if (data === null) return close()
      try {
        onSamples(data)
      } catch (error) {
        close(error)
      }
    }
    await context.resume()
    if (closed) return
    context.onstatechange = () => {
      if (context?.state !== 'running') close(new Error('Audio capture interrupted'))
    }
    source = context.createMediaStreamSource(stream)
    source.connect(node)
    listening = true
    opening.resolve({ stop })
  }

  signal.addEventListener('abort', cancel, { once: true })
  void start().catch(close)
  return opening.promise
}
