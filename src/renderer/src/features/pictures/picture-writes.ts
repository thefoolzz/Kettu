import type { CanvasPicture } from '@shared/artifact-pictures'
import type { FrameSource, PictureJob } from '@shared/picture-jobs'
import { i18n } from '@renderer/lib/i18n'
import { host } from '@renderer/lib/host'
import { command, runPicture } from '@renderer/stores/picture-jobs'

export function createPictureBoard(sessionId: string, title: string, pictures: CanvasPicture[]) {
  return host('artifacts.writePictures', { op: 'create', sessionId, title, pictures })
}

export function appendPictures(id: string, canvas: string, pictures: CanvasPicture[]) {
  return host('artifacts.writePictures', { op: 'append', id, canvas, pictures })
}

export function replacePicture({ id, frame, version, hash }: FrameSource, png: ArrayBuffer) {
  return host('artifacts.writePictures', { op: 'replace', id, frame, version, hash, png })
}

type Destination =
  | { op: 'create'; title: string }
  | { op: 'append'; canvas: string; name: string }
  | { op: 'replace' }

/** Only adoption writes pixels. A failed job link must not invite a second write. */
export async function adoptPicture(
  sessionId: string,
  job: PictureJob,
  png: ArrayBuffer,
  destination: Destination,
): Promise<FrameSource> {
  const target = job.target
  if (job.state !== 'done') throw new Error(i18n.t('session:media.pictureGone'))
  let result
  if (destination.op === 'create') {
    const { title } = destination
    result = await createPictureBoard(sessionId, title, [{ name: title, png }])
  } else {
    if (!target) throw new Error(i18n.t('session:media.pictureGone'))
    result =
      destination.op === 'replace'
        ? await replacePicture(target, png)
        : await appendPictures(target.id, destination.canvas, [{ name: destination.name, png }])
  }
  const source = { id: result.id, version: result.version, ...result.frames[0]! }
  runPicture(command({ op: 'link', sessionId, job: job.job, source }))
  return source
}
