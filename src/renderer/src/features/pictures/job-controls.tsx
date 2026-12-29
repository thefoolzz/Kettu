import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSeconds } from '@renderer/lib/use-now'
import type { PictureJob } from '@shared/picture-jobs'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { picturePreview } from './picture-preview'

export function Elapsed({ job }: { job: PictureJob }) {
  const now = useSeconds()
  return (
    <span className="tabular-nums">{Math.max(0, Math.floor((now - job.started) / 1000))}s</span>
  )
}
export function JobThumb({
  sessionId,
  job,
  choose,
  selected,
}: {
  sessionId: string
  job: PictureJob
  choose: () => void
  selected: boolean
}) {
  const { t } = useTranslation('artifacts')
  const [src, setSrc] = useState<string>()
  const [initial] = useState(job)
  useEffect(() => {
    let alive = true,
      url = ''
    void picturePreview(sessionId, initial, true)
      .then(({ png }) => {
        if (alive) {
          url = URL.createObjectURL(new Blob([png], { type: 'image/png' }))
          setSrc(url)
        }
      })
      .catch(() => {
        if (alive) setSrc('')
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [sessionId, initial])
  return (
    <Button
      size="icon"
      variant="quiet"
      className="size-10 shrink-0 p-0.5 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-ring"
      aria-pressed={selected}
      title={job.prompt}
      aria-label={t('pictures.result', { number: job.slot + 1 })}
      onClick={choose}
    >
      {src === undefined ? (
        <Skeleton className="size-full" />
      ) : src ? (
        <img src={src} alt="" className="size-full rounded-md object-contain" />
      ) : (
        '!'
      )}
    </Button>
  )
}
