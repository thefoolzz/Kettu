import {
  DICTATION_RATE,
  MAX_DICTATION_SECONDS,
  type DictationResult,
  type DictationStartError,
} from '@shared/dictation'
import { encodePcm16, encodeWavPcm16 } from '@shared/notification-sounds'
import { randomId } from '@shared/random-id'
import { captureMicrophone, readRecording } from './dictation-audio'

type DictationError =
  DictationStartError | 'noDevice' | 'noSpeech' | 'invalidFile' | 'failed' | 'balance' | 'micBusy'

export type DictationState =
  | { phase: 'starting' }
  | { phase: 'transcribing' }
  | { phase: 'listening'; text: string }
  | { phase: 'ready'; text: string }
  | { phase: 'done'; text: string }
  | { phase: 'error'; reason: DictationError }

const MAX_SAMPLES = MAX_DICTATION_SECONDS * DICTATION_RATE

function microphoneError(error: unknown): DictationError {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'denied'
    if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') return 'noDevice'
    if (error.name === 'NotReadableError') return 'micBusy'
  }
  return 'failed'
}

/** One draft owns both the input and its preview. Only finish() can commit text or upload audio. */
export function startDictation(report: (state: DictationState) => void, file?: File) {
  const api = window.kettu.dictation!
  const id = randomId()
  const capture = new AbortController()
  let microphone: Awaited<ReturnType<typeof captureMicrophone>> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let buffered: Float32Array | undefined
  let count = 0
  let writes = Promise.resolve()
  let stopping: Promise<void> | undefined
  let accepted = false
  let preview: string | undefined

  const unsubscribe = api.onUpdate((event) => {
    if (event.id !== id || capture.signal.aborted) return
    if ('result' in event) return result(event.result)
    if (!file && !stopping) report({ phase: 'listening', text: event.partial })
  })

  function release() {
    clearTimeout(timer)
    unsubscribe()
    capture.abort()
    buffered = undefined
  }

  function cancel() {
    preview = undefined
    if (capture.signal.aborted) return
    release()
    void api.cancel(id).catch(() => {})
  }

  function fail(reason: DictationError) {
    if (capture.signal.aborted) return
    cancel()
    report({ phase: 'error', reason })
  }

  function result(value: DictationResult) {
    release()
    if ('error' in value) {
      report({ phase: 'error', reason: value.error === 'cancelled' ? 'failed' : value.error })
      return
    }
    preview = value.text
    report({ phase: accepted ? 'done' : 'ready', text: value.text })
  }

  function samples(data: Float32Array) {
    const block = data.subarray(0, MAX_SAMPLES - count)
    if (capture.signal.aborted || !block.length) return
    if (buffered) buffered.set(block, count)
    else {
      // Keep the OS recognizer's input in order even if IPC takes longer than a worklet block.
      writes = writes
        .then(async () => {
          if (capture.signal.aborted) return
          const pcm = encodePcm16(block)
          if (!(await api.audio(id, pcm.buffer))) fail('failed')
        })
        .catch(() => fail('failed'))
    }
    count += block.length
    if (count === MAX_SAMPLES) stop()
  }

  async function flush() {
    clearTimeout(timer)
    await microphone?.stop()
    await writes
    if (capture.signal.aborted) return
    if (!count) return fail('noSpeech')
    if (buffered) {
      if (!accepted) report({ phase: 'ready', text: '' })
    } else {
      if (!accepted) report({ phase: 'transcribing' })
      if (!(await api.finish(id, null))) fail('failed')
    }
  }

  function stop() {
    stopping ??= flush().catch(() => fail('failed'))
    return stopping
  }

  async function finish() {
    if (accepted) return
    accepted = true
    if (capture.signal.aborted) {
      await Promise.resolve()
      if (preview) report({ phase: 'done', text: preview })
      return
    }
    await stop()
    if (buffered) {
      const wav = encodeWavPcm16(buffered.subarray(0, count), DICTATION_RATE)
      buffered = undefined
      if (!(await api.finish(id, wav.buffer))) fail('failed')
    }
  }

  async function open() {
    const error = await api.start(id, file ? 'file' : 'microphone')
    if (capture.signal.aborted) {
      if (!error) await api.cancel(id)
      return
    }
    if (error) return fail(error)
    if (file) {
      const audio = await readRecording(file, capture.signal)
      if (capture.signal.aborted) return
      if (api.mode === 'cloud') {
        buffered = audio
        count = audio.length
      } else {
        for (let i = 0; i < audio.length; i += DICTATION_RATE) {
          samples(audio.subarray(i, i + DICTATION_RATE))
        }
      }
      return stop()
    }
    if (api.mode === 'cloud') buffered = new Float32Array(MAX_SAMPLES)
    microphone = await captureMicrophone(capture.signal, samples, (reason) =>
      fail(microphoneError(reason)),
    )
    if (capture.signal.aborted) return
    timer = setTimeout(stop, MAX_DICTATION_SECONDS * 1_000)
    report({ phase: 'listening', text: '' })
  }

  void open().catch((error) => fail(file ? 'invalidFile' : microphoneError(error)))
  return { cancel, finish: () => void finish().catch(() => fail('failed')) }
}
