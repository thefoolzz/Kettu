import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Cancel01Icon, TimeQuarterPassIcon, type AiImageIcon } from '@hugeicons/core-free-icons'
import { Dropdown, type MenuItem } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/ui/button'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import { pendingPicture, type PictureJob } from '@shared/picture-jobs'
import {
  command,
  readJob,
  regenerate,
  runPicture,
  usePictureJobs,
  visitFrame,
} from '@renderer/stores/picture-jobs'
import { adoptPicture } from './picture-writes'
import { Elapsed, JobThumb } from './job-controls'
import { estimate, charge } from './picture-pricing'
import { picturePreview } from './picture-preview'
import { toast } from '@renderer/components/ui/toast'
export function Menu({
  label,
  items,
  icon,
}: {
  label: string
  items: MenuItem[]
  icon?: typeof AiImageIcon
}) {
  return (
    <Dropdown
      side="top"
      align="start"
      items={items}
      trigger={({ toggle, open }) => (
        <Button
          size="xs"
          variant="quiet"
          aria-label={label}
          title={label}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={toggle}
        >
          {icon ? <PaneIcon icon={icon} /> : label}
        </Button>
      )}
    />
  )
}
export function History({
  sessionId,
  job,
  choose,
  reuse,
  close,
}: {
  sessionId: string
  job: PictureJob
  choose: (id: string) => void
  reuse: (job: PictureJob) => void
  close: () => void
}) {
  const { t } = useTranslation(['artifacts', 'session'])
  const { jobs, models } = usePictureJobs(sessionId)
  const model = models.find((m) => m.id === job.model && m.version === job.modelVersion)
  const siblings = jobs.filter((j) => j.group === job.group)
  const batch = jobs.filter((j) => j.request === job.request)
  const total = batch.every((j) => j.charged !== undefined)
    ? batch.reduce((sum, j) => sum + j.charged!, 0)
    : undefined
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const { png } = await picturePreview(sessionId, job)
      const saved = await window.kettu.media.saveAs({
        bytes: new Uint8Array(png),
        mimeType: 'image/png',
        name: 'Kettu-' + job.job.slice(0, 8) + '.png',
      })
      if (saved) toast(t('studio.exported', { count: 1 }))
    } finally {
      setBusy(false)
    }
  }
  const open = async () => {
    if (job.linked) return visitFrame(sessionId, job.linked)
    if (job.target) return visitFrame(sessionId, job.target, job.job)
    setBusy(true)
    try {
      const png = await readJob(sessionId, job.job, 'image')
      const title = job.prompt.slice(0, 48).trim() || t('studio.generate')
      const source = await adoptPicture(sessionId, job, png, { op: 'create', title })
      visitFrame(sessionId, source)
    } finally {
      setBusy(false)
    }
  }
  const label = (j: PictureJob) =>
    [t(`studio.${j.state}`), j.slot + 1, j.prompt.slice(0, 55)].join(' · ')
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-2 text-small">
      <div className="flex min-w-0 items-center gap-1">
        <Menu
          label={t('studio.history')}
          icon={TimeQuarterPassIcon}
          items={jobs
            .slice()
            .reverse()
            .map((j) => ({
              label: label(j),
              description: j.model + ' · ' + charge(j.charged),
              checked: j.job === job.job,
              onSelect: () => choose(j.job),
            }))}
        />
        <span className="min-w-0 flex-1 truncate font-medium" title={job.prompt}>
          {job.prompt}
        </span>
        <span className="text-meta text-secondary tabular-nums" title={job.receipt}>
          {batch.length > 1 && total !== undefined
            ? t('studio.total', { count: batch.length, cost: charge(total) })
            : charge(job.charged)}
        </span>
        <Button
          variant="quiet"
          size="icon-xs"
          aria-label={t('pictures.done')}
          title={t('pictures.done')}
          onClick={close}
        >
          <PaneIcon icon={Cancel01Icon} />
        </Button>
      </div>
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
        {siblings.map((j) =>
          j.state === 'done' ? (
            <JobThumb
              key={j.job}
              job={j}
              sessionId={sessionId}
              selected={job.job === j.job}
              choose={() => choose(j.job)}
            />
          ) : (
            <Button
              key={j.job}
              size="xs"
              variant={j.job === job.job ? 'secondary' : 'quiet'}
              onClick={() => choose(j.job)}
            >
              {t(`studio.${j.state}`)} {pendingPicture(j) && <Elapsed job={j} />}
            </Button>
          ),
        )}
        <span className="ml-1 truncate text-meta text-secondary" title={job.model}>
          {job.width && job.height ? job.width + ' × ' + job.height : job.model}
        </span>
      </div>
      {(job.error || job.state === 'uncertain') && (
        <span
          role="alert"
          className="line-clamp-2 text-meta break-words text-secondary"
          title={job.error}
        >
          {job.state === 'uncertain'
            ? t(job.charged !== undefined ? 'studio.settled' : 'studio.unclear')
            : job.error}
        </span>
      )}
      <div className="flex flex-wrap items-center gap-1">
        <Button variant="quiet" size="xs" onClick={() => reuse(job)}>
          {t('studio.reuse')}
        </Button>
        {pendingPicture(job) ? (
          <Button
            size="xs"
            variant="secondary"
            onClick={() => runPicture(command({ op: 'stop', sessionId, job: job.job }))}
          >
            {t('studio.stop')}
          </Button>
        ) : (
          <>
            {job.receipt && job.charged === undefined && (
              <Button
                size="xs"
                variant="quiet"
                onClick={() => runPicture(command({ op: 'receipt', sessionId, job: job.job }))}
              >
                {t('studio.receipt')}
              </Button>
            )}
            <Button
              size="xs"
              variant="quiet"
              disabled={!model || busy}
              onClick={() => {
                setBusy(true)
                runPicture(regenerate(sessionId, job).finally(() => setBusy(false)))
              }}
            >
              {t(job.state === 'done' ? 'studio.again' : 'studio.retry')} · {estimate(model)}
            </Button>
            {job.state === 'done' && (
              <>
                <Button
                  className="ml-auto"
                  variant="quiet"
                  size="xs"
                  disabled={busy}
                  onClick={() => runPicture(save())}
                >
                  {t('session:media.saveAs')}
                </Button>
                <Button size="xs" disabled={busy} onClick={() => runPicture(open())}>
                  {t(
                    job.linked
                      ? 'studio.continue'
                      : job.target
                        ? 'pictures.compare'
                        : 'studio.open',
                  )}
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
