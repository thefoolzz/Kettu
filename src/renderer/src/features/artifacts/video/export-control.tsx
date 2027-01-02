import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { Download04Icon } from '@hugeicons/core-free-icons'
import { useWorkspace } from './context'
import type { DocumentHistory } from './state/project-history'
import { videoLength } from '@shared/video'
import { clamp, end } from '@shared/video/timing'
import { exportClips, type VideoExport } from '@shared/video/export'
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
import { ExportSettings } from './export-settings'

export function ExportControl({
  local,
  history,
  missing,
}: {
  local: VideoApi
  history: DocumentHistory
  missing: boolean
}) {
  const { id, doc, play, clips, sources } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [open, show] = useState(false)
  const [job, update] = useState<VideoJob | null>(null)
  const [error, fail] = useState(false)
  const [busy, wait] = useState(false)
  const running = job?.status === 'running'
  const length = videoLength(doc)
  const [video, setVideo] = useState<Exclude<VideoExport, { format: 'png' }>>({
    format: 'mp4',
    quality: 'standard',
    fps: doc.fps,
    resolution: 1080,
    from: 0,
    to: length,
  })
  const [still, setStill] = useState<Extract<VideoExport, { format: 'png' }>>()
  const [format, setFormat] = useState<VideoExport['format']>('mp4')
  const [mode, setMode] = useState<'all' | 'clips' | 'manual'>('all')
  const selected = open ? doc.clips.filter((c) => clips.ids.has(c.id)) : []
  const range = mode === 'clips' && !selected.length ? 'all' : mode
  const to =
    range === 'all'
      ? length
      : range === 'clips'
        ? Math.max(...selected.map(end))
        : clamp(video.to, 1, length)
  const from =
    range === 'all'
      ? 0
      : range === 'clips'
        ? Math.min(...selected.map((c) => c.start))
        : clamp(video.from, 0, to - 1)
  const options: VideoExport =
    format === 'png'
      ? {
          format,
          resolution: still?.resolution ?? video.resolution,
          frame: clamp(still?.frame ?? play.frame(), 0, length - 1),
          transparent: still?.transparent ?? false,
        }
      : { ...video, format, from, to }
  function change(next: VideoExport) {
    if (next.format === 'png') setStill(next)
    else setVideo(next)
  }
  const active = open ? exportClips(doc, options) : []
  const unavailable = missing && active.some((c) => c.asset && !sources[c.asset])
  const estimate = job?.remainingSeconds
  function choose(next: typeof mode) {
    if (next === 'manual' && options.format !== 'png') change(options)
    setMode(next)
  }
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
      const saved = history.read()
      if (!saved || saved.doc !== doc) throw new Error()
      const next = await local.render(id, saved.version, options)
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
        onClick={() => {
          play.pause()
          if (still) setStill({ ...still, frame: play.frame() })
          show(true)
        }}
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
          <DialogContent showCloseButton size="form">
            <DialogHeader>
              <DialogTitle>
                {t('exportTitle')}
                {running ? ' · v' + job.version : ''}
              </DialogTitle>
              <DialogDescription>{t('exportHint')}</DialogDescription>
            </DialogHeader>
            {running ? (
              <div role="status" className="flex flex-wrap items-center gap-2 text-ui tabular-nums">
                {t('running')}{' '}
                <progress className="min-w-0 flex-1" value={job.progress} max={100} />{' '}
                {job.progress}%
                {estimate !== undefined && (
                  <small className="w-full text-secondary">
                    {estimate >= 60
                      ? t('exportETAMin', { minutes: Math.ceil(estimate / 60) })
                      : t('exportETASec', { seconds: estimate })}
                  </small>
                )}
              </div>
            ) : (
              <>
                {length > 0 && (
                  <ExportSettings
                    {...{ doc, length, options, change, range, choose, setFormat }}
                    selection={!!selected.length}
                  />
                )}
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
                {unavailable ? (
                  <div className="text-warning">{t('missingHint')}</div>
                ) : (
                  active.some((c) => c.track === 'main' && !c.scene && !c.asset) && (
                    <div className="text-warning">{t('exportBlank')}</div>
                  )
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
                  disabled={busy || unavailable || !length}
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
