import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { pendingPicture, type PictureJob } from '@shared/picture-jobs'
import type { CanvasPage } from '@shared/canvas-doc'
import { command, runPicture } from '@renderer/stores/picture-jobs'
import { Button } from '@renderer/components/ui/button'
import { Menu } from './image-history'
import { Elapsed } from './job-controls'

export default function FrameJobs({
  sessionId,
  pages,
  jobs,
  open,
}: {
  sessionId: string
  pages: readonly CanvasPage[]
  jobs: PictureJob[]
  open: (job: PictureJob) => void
}) {
  const { t } = useTranslation('artifacts')
  return pages.map((page) => {
    const all = jobs.filter((j) => j.target?.frame === page.id)
    const pending = all.filter(pendingPicture)
    const ready = all.findLast((j) => j.state === 'done' && !j.linked)
    if (!ready && !pending.length) return null
    return (
      <div
        key={page.id}
        className="pointer-events-auto absolute flex origin-top-left items-center gap-1 rounded-lg border border-border bg-card p-1 text-small shadow-float"
        style={{
          left: page.x,
          top: page.y,
          transform: 'scale(var(--unscale,1)) translate(var(--spacing),var(--spacing))',
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {ready && (
          <Button size="xs" variant="secondary" onClick={() => open(ready)}>
            {t('studio.ready')}
          </Button>
        )}
        {pending.length > 1 ? (
          <Menu
            icon={Cancel01Icon}
            label={t('studio.stop')}
            items={pending.map((job) => ({
              label: t('studio.stop') + ' · ' + t('pictures.result', { number: job.slot + 1 }),
              description: job.prompt.slice(0, 48),
              onSelect: () => runPicture(command({ op: 'stop', sessionId, job: job.job })),
            }))}
          />
        ) : null}
        {pending.length > 1 ? (
          <span className="px-1">
            {t('studio.number', { count: pending.length })} · {t('studio.running')}{' '}
            <Elapsed job={pending[0]!} />
          </span>
        ) : (
          pending.map((job) => (
            <Button
              key={job.job}
              size="xs"
              variant="quiet"
              onClick={() => runPicture(command({ op: 'stop', sessionId, job: job.job }))}
            >
              {t(`studio.${job.state}`)} <Elapsed job={job} /> · {t('studio.stop')}
            </Button>
          ))
        )}
      </div>
    )
  })
}
