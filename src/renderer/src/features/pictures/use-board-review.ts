import { useEffect } from 'react'
import type { CanvasPage } from '@shared/canvas-doc'
import { pendingPicture } from '@shared/picture-jobs'
import { usePictureJobs, updateStudio } from '@renderer/stores/picture-jobs'
import type { ViewerItem } from '../session/media/viewer-items'

/** A generation stays in the session even when the user leaves the source frame. */
export function useBoardReview({
  sessionId,
  id,
  pages,
  pictures,
  single,
  reviewable,
}: {
  sessionId: string | null
  id: string
  pages: readonly CanvasPage[]
  pictures: ViewerItem[]
  single?: ViewerItem
  reviewable: boolean
}) {
  const studio = usePictureJobs(sessionId)
  const jobs = studio.jobs.filter(
    (j) =>
      j.target?.id === id &&
      (pendingPicture(j) ||
        (j.state === 'done' &&
          !j.linked &&
          pictures.some(
            ({ source }) =>
              source.kind === 'picture' &&
              source.frame === j.target?.frame &&
              source.hash === j.target?.hash,
          ))),
  )
  const review =
    reviewable &&
    studio.jobs.find(
      (j) =>
        j.job === studio.review &&
        j.target?.id === id &&
        j.target.frame === single?.key &&
        j.state === 'done',
    )
  useEffect(() => {
    if (!sessionId || !studio.follow || !reviewable || single?.source.kind !== 'picture') return
    const source = single.source
    const group = studio.jobs.filter(
      (j) =>
        j.request === studio.follow &&
        j.target?.id === id &&
        j.target.frame === single.key &&
        j.target.hash === source.hash,
    )
    const ready = group.find((j) => j.state === 'done')
    if (ready) updateStudio(sessionId, { review: ready.job, follow: undefined })
  }, [studio.follow, studio.jobs, sessionId, id, single, reviewable])
  const reviewing = review && pages.find((p) => p.id === single?.key)
  const showReview = (review?: string) => {
    if (sessionId) updateStudio(sessionId, { review, follow: undefined })
  }
  return { review, reviewing, jobs, showReview, models: studio.models }
}
