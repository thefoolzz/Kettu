import { DISK_FILE_BYTES } from '@shared/artifact-files'
import { generatedImageInfo } from '@shared/generated-image'
import type { PictureJob } from '@shared/picture-jobs'
import { host } from '@renderer/lib/host'
import { i18n } from '@renderer/lib/i18n'
import { readJob } from '@renderer/stores/picture-jobs'
import { checkSize } from './pixels'
import Preview from './picture-preview-worker?worker'

const file = (data: ArrayBuffer) => new Blob([data], { type: 'image/png' })
const invalid = () => new Error(i18n.t('session:media.pictureUnread'))
async function original(sessionId: string, job: PictureJob) {
  if (job.padded) return readJob(sessionId, job.job, 'padded')
  const target = job.target!
  const { bytes } = await host('artifacts.file', {
    id: target.id,
    version: target.version,
    path: 'picture-' + target.frame + '.png',
  })
  return new Uint8Array(bytes).buffer
}

export async function picturePreview(sessionId: string, job: PictureJob, thumbnail = false) {
  const [data, base] = await Promise.all([
    readJob(sessionId, job.job, 'image'),
    job.target && (job.masked || !thumbnail) ? original(sessionId, job) : undefined,
  ])
  const info = generatedImageInfo(new Uint8Array(base ?? data))
  if (!info) throw invalid()
  const { width, height } = info
  if (!thumbnail) checkSize(width, height)
  const aligned =
    !job.masked ||
    (!!job.width &&
      !!job.height &&
      Math.abs(width * job.height - height * job.width) <=
        Math.max(width, height, job.width, job.height))
  const combine = !!base && job.masked && aligned
  const review = { base: file(base ?? data), width, height, aligned }
  if (!combine && !thumbnail) return { ...review, png: data, split: aligned ? 50 : 0 }
  const mask = combine ? file(await readJob(sessionId, job.job, 'mask')) : undefined
  const scale = thumbnail ? Math.min(1, 112 / Math.max(width, height)) : 1
  const worker = new Preview()
  try {
    const result = await new Promise<{ png: ArrayBuffer; split: number }>((resolve, reject) => {
      worker.onmessage = ({ data }) => (data ? resolve(data) : reject(invalid()))
      worker.onerror = () => reject(invalid())
      worker.postMessage({
        result: file(data),
        source: combine ? review.base : undefined,
        mask,
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
        thumbnail,
      })
    })
    if (result.png.byteLength > DISK_FILE_BYTES)
      throw new Error(i18n.t('artifacts:pictures.tooBig'))
    return { ...review, ...result }
  } finally {
    worker.terminate()
  }
}
