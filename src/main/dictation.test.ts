import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { BrowserWindow, WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { DICTATION_RATE, MAX_DICTATION_SECONDS, type DictationResult } from '@shared/dictation'
import { encodeWavPcm16 } from '@shared/notification-sounds'
import { Dictation } from './dictation'

function windowFixture() {
  const page = Object.assign(new EventEmitter(), { mainFrame: {} }) as unknown as WebContents
  const window = Object.assign(new EventEmitter(), {
    webContents: page,
    isVisible: () => true,
    isFocused: () => true,
  }) as unknown as BrowserWindow
  return { window, page, id: randomUUID() }
}

function fixture(cloud = false) {
  const owner = windowFixture()
  const send = vi.fn()
  const helper = { write: vi.fn(), finish: vi.fn(), cancel: vi.fn() }
  const local = vi.fn<
    (partial: (text: string) => void, end: (result: DictationResult) => void) => typeof helper
  >(() => helper)
  const pending = Promise.withResolvers<DictationResult>()
  const transcribe = vi.fn<(wav: Uint8Array, signal: AbortSignal) => Promise<DictationResult>>(
    () => pending.promise,
  )
  const transcriber = vi.fn(() => transcribe)
  const dictation = new Dictation({ send, local: cloud ? undefined : local, transcriber })
  return { ...owner, dictation, send, local, helper, transcribe, transcriber, pending }
}

describe('desktop dictation permissions and input validation', () => {
  it('requires a valid request from the focused window and grants one microphone capture', () => {
    const { window, page, id, dictation } = fixture()
    const other = windowFixture()
    for (const bad of [null, '', {}, '../path', 3, id + 'x']) {
      expect(dictation.start(window, page, bad, 'microphone')).toBe('denied')
    }
    expect(dictation.start(window, page, id, 'camera')).toBe('denied')
    expect(dictation.start(window, other.page, id, 'microphone')).toBe('denied')
    window.isFocused = () => false
    expect(dictation.start(window, page, id, 'microphone')).toBe('denied')
    window.isFocused = () => true
    expect(dictation.start(window, page, id, 'microphone')).toBeNull()
    expect(dictation.start(other.window, other.page, other.id, 'microphone')).toBe('busy')
    expect(dictation.microphone(other.page, true)).toBe(false)
    dictation.cancel(page, other.id)
    dictation.cancel(other.page, id)
    window.isVisible = () => false
    expect(dictation.microphone(page, true)).toBe(false)
    window.isVisible = () => true
    expect(dictation.microphone(page, false)).toBe(true)
    expect(dictation.microphone(page, true)).toBe(true)
    expect(dictation.microphone(page, true)).toBe(false)
    dictation.cancel(page, id)
    expect(dictation.start(window, page, id, 'file')).toBeNull()
    expect(dictation.microphone(page, true)).toBe(false)
    dictation.cancel(page, id)
  })

  it('accepts bounded local PCM only from the originating page and sends results only there', () => {
    const { window, page, id, dictation, local, helper, send, transcriber } = fixture()
    const other = windowFixture()
    expect(dictation.start(window, page, id, 'file')).toBeNull()
    const pcm = new ArrayBuffer(2 * DICTATION_RATE)
    expect(dictation.audio(other.page, id, pcm)).toBe(false)
    expect(dictation.audio(page, other.id, pcm)).toBe(false)
    for (const invalid of [
      null,
      { byteLength: 4 },
      new Uint8Array(4),
      new ArrayBuffer(0),
      new ArrayBuffer(3),
      new ArrayBuffer(100_000),
    ]) {
      expect(dictation.audio(page, id, invalid)).toBe(false)
    }
    expect(local).not.toHaveBeenCalled()
    for (let i = 0; i < MAX_DICTATION_SECONDS; i++)
      expect(dictation.audio(page, id, pcm)).toBe(true)
    expect(dictation.audio(page, id, new ArrayBuffer(2))).toBe(false)
    expect(helper.write).toHaveBeenCalledTimes(MAX_DICTATION_SECONDS)
    expect(dictation.finish(other.page, id, null)).toBe(false)
    expect(dictation.finish(page, id, pcm)).toBe(false)
    expect(dictation.finish(page, id, null)).toBe(true)
    expect(dictation.finish(page, id, null)).toBe(false)
    expect(helper.finish).toHaveBeenCalledOnce()
    const [partial, end] = local.mock.calls[0]!
    partial('one')
    end({ text: 'one two' })
    partial('stale')
    expect(send.mock.calls).toEqual([
      [page, { id, partial: 'one' }],
      [page, { id, result: { text: 'one two' } }],
    ])
    expect(transcriber).not.toHaveBeenCalled()
  })

  it.each(['destroyed', 'render-process-gone', 'did-navigate', 'hide', 'minimize', 'revoked'])(
    'drops pending results and frees the microphone on %s',
    (event) => {
      const { window, page, id, dictation, local, helper, send } = fixture()
      dictation.start(window, page, id, 'microphone')
      dictation.audio(page, id, new ArrayBuffer(64))
      if (event === 'revoked') dictation.revoke(page)
      else (event === 'hide' || event === 'minimize' ? window : page).emit(event)
      expect(helper.cancel).toHaveBeenCalledOnce()
      expect(dictation.microphone(page, true)).toBe(false)
      const next = randomUUID()
      expect(dictation.start(window, page, next, 'file')).toBeNull()
      send.mockClear()
      local.mock.calls[0]![1]({ text: 'previous page' })
      expect(send).not.toHaveBeenCalled()
      dictation.cancel(page, next)
    },
  )

  it('never grants the microphone without an available transcriber', () => {
    const { page, window, id } = windowFixture()
    const dictation = new Dictation({ send: vi.fn(), transcriber: () => null })
    expect(dictation.start(window, page, id, 'microphone')).toBe('unavailable')
    expect(dictation.microphone(page, true)).toBe(false)
  })

  it('uploads a bounded mono PCM WAV only once on confirmation and aborts it with the owning page', async () => {
    const { window, page, id, dictation, transcribe, pending, send } = fixture(true)
    const other = windowFixture()
    expect(dictation.start(window, page, id, 'file')).toBeNull()
    const wav = encodeWavPcm16(new Float32Array(100), DICTATION_RATE)
    expect(dictation.audio(page, id, wav.buffer)).toBe(false)
    expect(dictation.finish(other.page, id, wav.buffer)).toBe(false)
    expect(dictation.finish(page, other.id, wav.buffer)).toBe(false)
    for (const invalid of [
      null,
      wav,
      wav.slice(1).buffer,
      new ArrayBuffer(0),
      new ArrayBuffer(44),
      encodeWavPcm16(new Float32Array(MAX_DICTATION_SECONDS * DICTATION_RATE + 1), DICTATION_RATE)
        .buffer,
    ]) {
      expect(dictation.finish(page, id, invalid)).toBe(false)
    }
    for (const byte of [0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40]) {
      const bad = wav.slice()
      bad[byte] ^= 1
      expect(dictation.finish(page, id, bad.buffer)).toBe(false)
    }
    window.isFocused = () => false
    expect(dictation.finish(page, id, wav.buffer)).toBe(false)
    window.isFocused = () => true
    expect(transcribe).not.toHaveBeenCalled()
    expect(dictation.finish(page, id, wav.buffer)).toBe(true)
    expect(dictation.finish(page, id, wav.buffer)).toBe(false)
    expect(transcribe).toHaveBeenCalledOnce()
    const [, signal] = transcribe.mock.calls[0]!
    dictation.cancel(other.page, id)
    expect(signal.aborted).toBe(false)
    dictation.cancel(page, id)
    expect(signal.aborted).toBe(true)
    pending.resolve({ text: 'late' })
    await pending.promise
    expect(send).not.toHaveBeenCalled()
  })
})
