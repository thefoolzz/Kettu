import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { app } from 'electron'
import type { DictationResult } from '@shared/dictation'
import type { LocalDictation } from './dictation'
import { locale } from './i18n'

const MAX_LINE = 64 * 1024

/** Apple Speech runs in a short-lived helper. Audio and results travel only over its pipes. */
export function startLocalDictation(
  partial: (text: string) => void,
  end: (result: DictationResult) => void,
): LocalDictation {
  const root = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'out')
  const helper = join(root, 'helpers', 'kettu-dictation')
  const child = spawn(helper, [locale() === 'zh-CN' ? 'zh-CN' : 'en-US'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  let pending = ''
  let closed = false

  function stop() {
    if (closed) return
    closed = true
    child.stdin.destroy()
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }

  function complete(result: DictationResult) {
    if (closed) return
    stop()
    end(result)
  }

  function message(line: string) {
    let value: { type?: unknown; text?: unknown; code?: unknown } | null
    try {
      value = JSON.parse(line)
    } catch {
      return complete({ error: 'failed' })
    }
    if (value?.type === 'ready') return
    if (value?.type === 'error') {
      const { code } = value
      return complete({ error: code === 'noSpeech' || code === 'unavailable' ? code : 'failed' })
    }
    if (typeof value?.text !== 'string' || value.text.length > 12_000)
      return complete({ error: 'failed' })
    const text = value.text.trim()
    if (value.type === 'partial') partial(text)
    else if (value.type === 'final') complete(text ? { text } : { error: 'noSpeech' })
    else complete({ error: 'failed' })
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    pending += chunk
    let newline: number
    while (!closed && (newline = pending.indexOf('\n')) >= 0) {
      if (newline > MAX_LINE) return complete({ error: 'failed' })
      message(pending.slice(0, newline))
      pending = pending.slice(newline + 1)
    }
    if (pending.length > MAX_LINE) complete({ error: 'failed' })
  })
  child.stdout.on('error', () => complete({ error: 'failed' }))
  child.stdin.on('error', (error: NodeJS.ErrnoException) => {
    // A final result may still be buffered in stdout after the recognizer closes its input.
    if (error.code !== 'EPIPE') complete({ error: 'failed' })
  })
  child.on('error', () => complete({ error: 'unavailable' }))
  child.on('close', () => complete({ error: 'failed' }))

  return {
    write: (pcm) => child.stdin.write(Buffer.from(pcm)),
    finish: () => child.stdin.end(),
    cancel: stop,
  }
}
