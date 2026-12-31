import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { Download04Icon } from '@hugeicons/core-free-icons'
import { useWorkspace } from './context'
import type { DocumentHistory } from './state/project-history'
import { videoLength, videoSize } from '@shared/video'
import type { VideoApi, VideoJob } from '@shared/video-api'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from '@renderer/components/ui/dialog'
import { Choice, Field } from './controls'

export function ExportControl({
  local,
  history,
  missing,
}: {
  local: VideoApi
  history: DocumentHistory
  missing: boolean
}) {
  const { id, doc } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [open, show] = useState(false)
  const [job, update] = useState<VideoJob | null>(null)
  const [error, fail] = useState(false)
  const [busy, wait] = useState(false)
  const [quality, setQuality] = useState<'standard' | 'high'>('standard')
  const running = job?.status === 'running'
  const { width, height } = videoSize(doc.ratio)
  const length = videoLength(doc)
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    function poll() {
      void local.job(id, false).then(
        (next) => {
          if (!live) return
          update(next)
          if (next?.status === 'running') timer = setTimeout(poll, 600)
        },
        () => {
          if (live) fail(true)
        },
      )
    }
    poll()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [id, local, running])
  async function start() {
    wait(true)
    fail(false)
    try {
      if (!(await history.save())) throw new Error()
      const next = await local.render(id, history.read()!.version, quality)
      if (next) {
        update(next)
        show(false)
      }
    } catch {
      fail(true)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <Button
        size="sm"
        disabled={!running && !length}
        className="kv-export tabular-nums"
        aria-label={t('export')}
        onClick={() => show(true)}
      >
        <HugeiconsIcon icon={Download04Icon} size={15} strokeWidth={1.9} />
        <span>
          {running
            ? job.progress + '%'
            : t(
                job?.status === 'done' && job.version === history.read()?.version
                  ? 'exported'
                  : job?.status === 'failed' || error
                    ? 'retry'
                    : 'export',
              )}
        </span>
      </Button>
      {open && (
        <Dialog open onOpenChange={show}>
          <DialogContent showCloseButton size="confirm">
            <DialogHeader>
              <DialogTitle>
                {t('exportTitle')}
                {running ? ' · v' + job.version : ''}
              </DialogTitle>
              <DialogDescription>{t('exportHint')}</DialogDescription>
            </DialogHeader>
            {running ? (
              <div role="status" className="flex items-center gap-2 text-ui tabular-nums">
                {t('running')}{' '}
                <progress className="min-w-0 flex-1" value={job.progress} max={100} />{' '}
                {job.progress}%
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2 text-ui tabular-nums">
                  <b>MP4</b>
                  <span>H.264 · AAC</span>
                  <span>
                    {width} × {height}
                  </span>
                  <span>{doc.fps} fps</span>
                  <span>{(length / doc.fps).toFixed(2)}s</span>
                </div>
                <Field label={t('quality')}>
                  <Choice
                    label={t('quality')}
                    value={quality}
                    onChange={setQuality}
                    display={(v) => t(v)}
                    items={['standard', 'high'] as const}
                  />
                </Field>
                {job && (
                  <div className="text-small text-secondary">
                    v{job.version} ·{' '}
                    {job.status === 'failed'
                      ? job.message
                      : job.status === 'cancelled'
                        ? t('cancelled')
                        : t('exported')}
                  </div>
                )}
                {missing ? (
                  <div className="text-warning">{t('missingHint')}</div>
                ) : (
                  doc.clips.some(
                    (c) => c.track === 'main' && (!c.asset || doc.hidden?.includes('main')),
                  ) && <div className="text-warning">{t('exportBlank')}</div>
                )}
              </>
            )}
            {error && (
              <div className="text-warning" role="alert">
                {t('exportError')}
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" size="md" onClick={() => show(false)}>
                {t('close')}
              </Button>
              {running ? (
                <Button
                  variant="destructive"
                  size="md"
                  onClick={() => void local.job(id, true).then(update, () => fail(true))}
                >
                  {t('cancel')}
                </Button>
              ) : (
                <Button
                  size="md"
                  disabled={busy || missing || !length}
                  onClick={() => void start()}
                >
                  {t('destination')}
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
