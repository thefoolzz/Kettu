import { app, utilityProcess } from 'electron'
import { join } from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import type { ProxyAction } from '@shared/video-api'
import { videoFileType, type ResolvedMedia } from '@shared/video-library'

export type PreviewInput = Pick<ResolvedMedia, 'file' | 'kind' | 'mime' | 'size'> & {
  managed: boolean
  seconds?: number
  coverAt?: number
  measure?: { start: number; duration: number }
  proxyRequest?: { base: string; action: ProxyAction }
}
type Preview = {
  levels?: { lufs: number; peak: number }
  peaks: number[]
  poster: boolean
  stills?: string[]
}
const pending = new Map<string, Promise<Preview | null>>()
let tail: Promise<unknown> = Promise.resolve()

export function analyze(media: PreviewInput) {
  const key = JSON.stringify([
    media.file,
    media.managed,
    media.seconds,
    media.coverAt,
    media.measure,
    media.proxyRequest,
  ])
  const running = pending.get(key)
  if (running) return running
  const result = tail
    .then(
      () =>
        new Promise<Preview | null>((resolve) => {
          const worker = utilityProcess.fork(
            join(app.getAppPath(), 'out/main/video-preview.js'),
            [],
            { serviceName: 'Kettu Media' },
          )
          const stop = () => worker.kill()
          app.once('before-quit', stop)
          worker.once('exit', () => {
            app.off('before-quit', stop)
            resolve(null)
          })
          worker.once('message', (data: Preview | null) => {
            resolve(data)
            stop()
          })
          worker.postMessage(media)
        }),
    )
    .finally(() => pending.delete(key))
  pending.set(key, result)
  tail = result.catch(() => null)
  return result
}

export async function derivedFile(original: string, ext: '.jpg' | '.mp4' | '.quarter.mp4') {
  const file = original + ext
  try {
    if ((await realpath(file)) !== file || !(await stat(file)).isFile()) return null
    const { mime } = await videoFileType(file, file)
    return mime === (ext === '.jpg' ? 'image/jpeg' : 'video/mp4') ? { file, mime } : null
  } catch {
    return null
  }
}
