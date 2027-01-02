import type { BrowserWindow, WebContents, WebFrameMain } from 'electron'
import {
  DICTATION_RATE,
  MAX_DICTATION_SECONDS,
  type DictationEvent,
  type DictationResult,
  type DictationStartError,
} from '@shared/dictation'
import { encodeWavPcm16 } from '@shared/notification-sounds'
import { liveContents } from './live-contents'
import { onPageGone } from './page-cleanup'

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SECOND_BYTES = DICTATION_RATE * 2
const MAX_PCM_BYTES = SECOND_BYTES * MAX_DICTATION_SECONDS
const MICROPHONE_GRANT_MS = 10_000
// Covers the OS prompt, recording, review and a bounded wait for transcription.
const SESSION_TIMEOUT_MS = 180_000

export interface LocalDictation {
  write(pcm: ArrayBuffer): void
  finish(): void
  cancel(): void
}

type Transcriber = (wav: Uint8Array, signal: AbortSignal) => Promise<DictationResult>

interface DictationOptions {
  local?: (
    partial: (text: string) => void,
    end: (result: DictationResult) => void,
  ) => LocalDictation
  transcriber(): Transcriber | null
  send(page: WebContents, event: DictationEvent): void
}

interface Recording {
  id: string
  window: BrowserWindow
  page: WebContents
  frame: WebFrameMain
  microphoneUntil: number
  bytes: number
  finishing: boolean
  local?: LocalDictation
  transcribe: Transcriber | null
  abort: AbortController
  cleanup(): void
}

// Accept exactly the composer's mono PCM16 format, with no extra chunks or metadata.
const format = Buffer.from(encodeWavPcm16(new Float32Array(0), DICTATION_RATE)).subarray(8, 40)

function validWav(data: unknown): data is ArrayBuffer {
  if (!(data instanceof ArrayBuffer)) return false
  const size = data.byteLength - 44
  if (size <= 0 || size > MAX_PCM_BYTES || size % 2) return false
  const wav = Buffer.from(data)
  return (
    wav.toString('latin1', 0, 4) === 'RIFF' &&
    wav.readUInt32LE(4) === size + 36 &&
    wav.subarray(8, 40).equals(format) &&
    wav.readUInt32LE(40) === size
  )
}

function currentPage(recording: Recording): boolean {
  const { window, page, frame } = recording
  return liveContents(window) === page && page.mainFrame === frame
}

/** One composer can hold the microphone or a pending transcription at a time. */
export class Dictation {
  private active?: Recording

  constructor(private readonly options: DictationOptions) {}

  start(
    window: BrowserWindow | null,
    page: WebContents,
    id: unknown,
    source: unknown,
  ): DictationStartError | null {
    if (
      !window ||
      liveContents(window) !== page ||
      !window.isVisible() ||
      !window.isFocused() ||
      typeof id !== 'string' ||
      !REQUEST_ID.test(id) ||
      (source !== 'microphone' && source !== 'file')
    )
      return 'denied'
    if (this.active) return 'busy'
    const transcribe = this.options.local ? null : this.options.transcriber()
    if (!this.options.local && !transcribe) return 'unavailable'

    const gone = () => this.end(recording)
    const cancel = () => this.end(recording, { error: 'cancelled' })
    const timeout = setTimeout(cancel, SESSION_TIMEOUT_MS)
    const unwatch = onPageGone(page, gone)
    page.once('render-process-gone', gone)
    page.once('did-navigate', gone)
    window.once('hide', cancel)
    window.once('minimize', cancel)
    const recording: Recording = {
      window,
      page,
      frame: page.mainFrame,
      id,
      microphoneUntil: source === 'microphone' ? performance.now() + MICROPHONE_GRANT_MS : 0,
      bytes: 0,
      finishing: false,
      transcribe,
      abort: new AbortController(),
      cleanup() {
        clearTimeout(timeout)
        unwatch()
        page.off('render-process-gone', gone)
        page.off('did-navigate', gone)
        window.off('hide', cancel)
        window.off('minimize', cancel)
      },
    }
    this.active = recording
    return null
  }

  microphone(page: WebContents, consume: boolean): boolean {
    const recording = this.active
    if (
      !recording ||
      recording.page !== page ||
      recording.microphoneUntil <= performance.now() ||
      !currentPage(recording) ||
      !recording.window.isVisible() ||
      !recording.window.isFocused()
    )
      return false
    if (consume) recording.microphoneUntil = 0
    return true
  }

  private owner(page: WebContents, id: unknown): Recording | undefined {
    const recording = this.active
    if (recording?.page === page && recording.id === id && currentPage(recording)) return recording
    return undefined
  }

  audio(page: WebContents, id: unknown, pcm: unknown): boolean {
    const recording = this.owner(page, id)
    if (
      !recording ||
      recording.finishing ||
      !this.options.local ||
      !(pcm instanceof ArrayBuffer) ||
      !pcm.byteLength ||
      pcm.byteLength % 2 ||
      pcm.byteLength > SECOND_BYTES ||
      recording.bytes + pcm.byteLength > MAX_PCM_BYTES
    )
      return false
    recording.microphoneUntil = 0
    recording.bytes += pcm.byteLength
    // Start Speech with the first samples, after any OS microphone prompt.
    recording.local ??= this.options.local(
      (partial) => {
        if (this.active === recording && currentPage(recording)) {
          this.options.send(page, { id: recording.id, partial })
        }
      },
      (result) => this.end(recording, result),
    )
    recording.local.write(pcm)
    return true
  }

  finish(page: WebContents, id: unknown, wav: unknown): boolean {
    const recording = this.owner(page, id)
    if (!recording || recording.finishing) return false
    const { transcribe, window } = recording
    if (transcribe) {
      if (!window.isVisible() || !window.isFocused() || !validWav(wav)) return false
      recording.finishing = true
      recording.microphoneUntil = 0
      void transcribe(new Uint8Array(wav), recording.abort.signal).then(
        (result) => this.end(recording, result),
        () => this.end(recording, { error: 'failed' }),
      )
    } else {
      if (wav !== null) return false
      recording.finishing = true
      recording.microphoneUntil = 0
      if (recording.local) recording.local.finish()
      else this.end(recording, { error: 'noSpeech' })
    }
    return true
  }

  cancel(page: WebContents, id: unknown): void {
    const recording = this.owner(page, id)
    if (recording) this.end(recording)
  }

  revoke(page?: WebContents): void {
    const recording = this.active
    if (recording && (!page || page === recording.page)) this.end(recording, { error: 'cancelled' })
  }

  private end(recording: Recording, result?: DictationResult): void {
    if (recording !== this.active) return
    this.active = undefined
    recording.cleanup()
    recording.abort.abort()
    recording.local?.cancel()
    if (result && currentPage(recording))
      this.options.send(recording.page, { id: recording.id, result })
  }
}
