import { useEffect, useRef, useState, type RefObject } from 'react'
import { ZoomInAreaIcon } from '@hugeicons/core-free-icons'
import { PanelButton, PaneIcon } from '@renderer/features/shell/panel-button'
import { useTranslation } from 'react-i18next'
import type { CanvasPage } from '@shared/canvas-doc'
import { pendingPicture, type PictureJob } from '@shared/picture-jobs'
import type { ViewerItem } from '../session/media/viewer-items'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { ViewerSlot } from '../artifacts/viewer-shell'
import { useDockWidth } from '../artifacts/viewer-shell-context'
import { adoptPicture } from './picture-writes'
import { errorMessage } from '@renderer/lib/host'
import {
  command,
  regenerate,
  runPicture,
  updateStudio,
  usePictureJobs,
} from '@renderer/stores/picture-jobs'
import { Comparison, CompareControls } from './comparison'
import { PicturePanel, PictureRow } from './picture-controls'
import { Elapsed, JobThumb } from './job-controls'
import { charge, estimate } from './picture-pricing'
import { picturePreview } from './picture-preview'

export default function PictureReview({
  sessionId,
  job,
  page,
  item,
  stage,
  spaceHeld,
  select,
  close,
}: {
  sessionId: string
  job: PictureJob
  page: CanvasPage
  item: ViewerItem
  stage: RefObject<HTMLDivElement | null>
  spaceHeld: boolean
  select: (keys: string[]) => void
  close: () => void
}) {
  const { t } = useTranslation('artifacts')
  const room = useDockWidth()
  const { jobs, models } = usePictureJobs(sessionId)
  const group = jobs.filter((j) => j.group === job.group)
  const target = job.target!
  const stale =
    item.source.kind !== 'picture' || item.source.readOnly || item.source.hash !== target.hash
  const [initial] = useState(job)
  const [image, setImage] = useState<Awaited<ReturnType<typeof picturePreview>> & { url: string }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const [split, setSplit] = useState(50)
  const [inspect, setInspect] = useState(false)
  const model = models.find((m) => m.id === job.model && m.version === job.modelVersion)
  useEffect(() => {
    let alive = true,
      url = ''
    void picturePreview(sessionId, initial)
      .then((result) => {
        if (!alive) return
        url = URL.createObjectURL(result.base)
        setImage({ ...result, url })
        setSplit(result.split)
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [sessionId, initial])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        busy ||
        e.isComposing ||
        e.defaultPrevented ||
        !(e.target instanceof Element) ||
        !stage.current?.closest('.avs')?.contains(e.target)
      )
        return
      e.stopPropagation()
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [busy, stage, close])
  async function save(append: boolean) {
    if (!image || writing.current || (!append && (stale || !image.aligned))) return
    setBusy(true)
    writing.current = true
    setError('')
    try {
      const source = await adoptPicture(
        sessionId,
        job,
        image.png,
        append
          ? { op: 'append', canvas: page.canvas, name: t('pictures.copy') }
          : { op: 'replace' },
      )
      close()
      select([source.frame])
    } catch (e) {
      setError(errorMessage(e))
      writing.current = false
      setBusy(false)
    }
  }
  const ratio = image ? Math.min(page.width / image.width, page.height / image.height) : 1
  const width = image ? image.width * ratio : page.width,
    height = image ? image.height * ratio : page.height
  return (
    <>
      <div
        className="absolute bg-canvas"
        style={{ left: page.x, top: page.y, width: page.width, height: page.height }}
      >
        {image ? (
          <div
            className="absolute checkerboard"
            style={{
              left: (page.width - width) / 2,
              top: (page.height - height) / 2,
              width,
              height,
            }}
          >
            <img src={image.url} className="size-full" alt="" draggable={false} />
            <Comparison
              png={image.png}
              split={spaceHeld ? 100 : split}
              change={setSplit}
              label={t('pictures.after')}
              panning={spaceHeld}
              revision={false}
              inspect={inspect}
            />
          </div>
        ) : (
          !error && <Skeleton className="size-full" />
        )}
      </div>
      <ViewerSlot slot="dock">
        <PicturePanel
          room={room}
          label={t('pictures.compare')}
          focus={() => stage.current?.focus({ preventScroll: true })}
        >
          <PictureRow className="flex-nowrap">
            <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
              {group.map((j) =>
                j.state === 'done' ? (
                  <JobThumb
                    key={j.job}
                    sessionId={sessionId}
                    job={j}
                    selected={job.job === j.job}
                    choose={() => {
                      if (!busy) updateStudio(sessionId, { review: j.job })
                    }}
                  />
                ) : pendingPicture(j) ? (
                  <Button
                    variant="quiet"
                    size="xs"
                    key={j.job}
                    onClick={() => runPicture(command({ sessionId, op: 'stop', job: j.job }))}
                  >
                    {t('studio.stop')} <Elapsed job={j} />
                  </Button>
                ) : null,
              )}
            </div>
            <span className="truncate text-meta text-secondary tabular-nums" title={job.receipt}>
              {t('studio.linked', { version: target.version })} · {job.width} × {job.height}{' '}
              {charge(job.charged)}
            </span>
            <PanelButton
              label={t('studio.view')}
              pressed={inspect}
              onClick={() => {
                setInspect(!inspect)
                setSplit(inspect ? 50 : 0)
              }}
            >
              <PaneIcon icon={ZoomInAreaIcon} />
            </PanelButton>
          </PictureRow>
          <CompareControls split={split} change={setSplit} revision={false} />
          <PictureRow>
            <Button size="xs" variant="quiet" disabled={busy} onClick={close}>
              {t('studio.keep')}
            </Button>
            <Button
              size="xs"
              variant="quiet"
              disabled={busy || !model}
              onClick={() => {
                setBusy(true)
                runPicture(regenerate(sessionId, job).finally(() => setBusy(false)))
              }}
            >
              {t('studio.again')} · {estimate(model)}
            </Button>
            <div className="ml-auto flex items-center gap-1">
              <Button
                size="xs"
                variant="secondary"
                disabled={!image || busy}
                onClick={() => void save(true)}
              >
                {t('studio.append')}
              </Button>
              <Button
                size="sm"
                disabled={!image?.aligned || stale || busy}
                onClick={() => void save(false)}
              >
                {t('pictures.accept')}
              </Button>
            </div>
          </PictureRow>
          {stale || image?.aligned === false ? (
            <span className="text-meta text-secondary">
              {t(stale ? 'studio.changed' : 'studio.misaligned')}
            </span>
          ) : null}
          {error && (
            <span role="alert" className="text-meta text-danger">
              {error}
            </span>
          )}
        </PicturePanel>
      </ViewerSlot>
    </>
  )
}
