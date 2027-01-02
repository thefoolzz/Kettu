export const DICTATION_RATE = 16_000
export const MAX_DICTATION_SECONDS = 60
export const MAX_DICTATION_BYTES = 8 * 1024 * 1024

export type DictationSource = 'microphone' | 'file'
export type DictationStartError = 'busy' | 'denied' | 'unavailable'
export type DictationResult =
  | { text: string }
  | { error: 'failed' | 'unavailable' | 'noSpeech' | 'balance' | 'busy' | 'cancelled' }
export type DictationEvent =
  { id: string; partial: string } | { id: string; result: DictationResult }

export interface DictationInvokes {
  'dictation:start': {
    args: [id: string, source: DictationSource]
    result: DictationStartError | null
  }
  'dictation:audio': { args: [id: string, pcm: ArrayBuffer]; result: boolean }
  'dictation:finish': { args: [id: string, wav: ArrayBuffer | null]; result: boolean }
  'dictation:cancel': { args: [id: string]; result: void }
}

export interface DictationApi {
  mode: 'local' | 'cloud'
  start(id: string, source: DictationSource): Promise<DictationStartError | null>
  /** Local recognition streams signed 16-bit little-endian mono PCM. */
  audio(id: string, pcm: ArrayBuffer): Promise<boolean>
  /** Only a confirmed cloud transcription carries the entire recording. */
  finish(id: string, wav: ArrayBuffer | null): Promise<boolean>
  cancel(id: string): Promise<void>
  onUpdate(listener: (event: DictationEvent) => void): () => void
}
