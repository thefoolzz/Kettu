import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Cancel01Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { draftAttachments } from '@renderer/stores/attachments'
import { toast } from '@renderer/components/ui/toast'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import type { PromptBoxState } from '@renderer/features/session/composer/use-prompt-box'
import { defaultImageModel } from '@shared/generated-image'
import { PICTURE_BATCH } from '@shared/artifact-pictures'
import type { PictureJob } from '@shared/picture-jobs'
import type { PaneSelection } from '@renderer/stores/artifacts'
import { command, requestId, updateStudio, usePictureJobs } from '@renderer/stores/picture-jobs'
import { errorMessage } from '@renderer/lib/host'
import { estimate } from './picture-pricing'
import { History, Menu } from './image-history'
import { SendButton } from '../session/composer/send-button'

export function useImageComposer(
  sessionId: string,
  box: PromptBoxState,
  selection: PaneSelection | null,
  enabled: boolean,
) {
  const { t } = useTranslation(['artifacts', 'composer'])
  const studio = usePictureJobs(enabled ? sessionId : null)
  const [saved, setSaved] = useState<{ id: string; job: PictureJob; draft: string }>()
  const [settings, setSettings] = useState<{
    id: string
    model?: string
    size?: string
    quality?: string
    count?: 1 | 2 | 4
  }>()
  const [history, setHistory] = useState<{
    id: string
    job?: string
    latest?: string
    hidden?: string
  }>()
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const { models, jobs, mode } = studio
  const pictures = selection?.pictures
  const repeat = enabled && mode === 'repeat' && saved?.id === sessionId ? saved : undefined
  const active = enabled && (!!repeat || (!!pictures && mode === pictures.id))
  const files = box.attachments
  const edits = repeat ? repeat.job.inputs.length > 0 : !!pictures
  const problem =
    box.artifacts.length ||
    box.browserAnnotations.length ||
    box.pendingSendState ||
    box.delegateTarget
      ? t('studio.only')
      : files.length
        ? t('studio.mixed')
        : undefined
  const exact = repeat?.job.padded ? repeat.job.size : repeat ? undefined : pictures?.exactSize
  const available = models.filter(
    (m) =>
      m.capabilities.formats.includes('png') &&
      (!edits || m.capabilities.edits) &&
      (!repeat?.job.transparent || m.capabilities.backgrounds.includes('transparent')) &&
      (!exact || m.capabilities.sizes.includes(exact)),
  )
  const current = settings?.id === sessionId ? settings : undefined
  const model =
    available.find((m) => m.id === current?.model) ?? defaultImageModel(available) ?? available[0]
  const caps = model?.capabilities
  const size =
    exact ?? (current?.size && caps?.sizes.includes(current.size) ? current.size : caps?.sizes[0])
  const quality =
    current?.quality && caps?.qualities.some((q) => q === current.quality)
      ? current.quality
      : caps?.qualities[0]
  const count = current?.count ?? 1
  const total = count * (repeat || pictures?.output !== 'edit' ? 1 : pictures.names.length)
  const source = repeat
    ? { op: 'repeat' as const, job: repeat.job.job }
    : pictures?.inputs?.length
      ? { op: 'start' as const, inputs: pictures.inputs, combine: pictures.output === 'new' }
      : null
  const valid =
    !!source &&
    !problem &&
    !!model &&
    !!quality &&
    !!size &&
    caps?.sizes.includes(size) &&
    total <= PICTURE_BATCH
  const cost = estimate(model, total)
  const label = t('studio.send', { count: total }) + ' · ' + cost
  const change = (patch: Partial<NonNullable<typeof settings>>) =>
    setSettings({ ...current, ...patch, id: sessionId })
  const text = () => box.editor.current?.text() ?? box.source.text
  const exit = () => {
    if (repeat?.draft) {
      const next = text()
      box.update(
        next === repeat.job.prompt ? repeat.draft : [repeat.draft, next].filter(Boolean).join('\n'),
      )
    }
    setSaved(undefined)
    updateStudio(sessionId, { mode: undefined })
  }
  const send = async () => {
    const prompt = text()
    if (sending.current || !active || box.disabled || !prompt.trim() || !valid) return
    const request = requestId()
    sending.current = true
    setBusy(true)
    try {
      await command({
        ...source,
        sessionId,
        request,
        model: model.id,
        modelVersion: model.version,
        transparent: repeat?.job.transparent,
        quality,
        size,
        count,
        prompt,
      })
      if (box.shows(box.draft) && text() === prompt && draftAttachments(box.draft) === files) {
        box.update(repeat?.draft ?? '')
      }
      setSaved(undefined)
      setHistory({ id: sessionId })
      setSettings(undefined)
      updateStudio(sessionId, { follow: request, mode: undefined, review: undefined })
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      setBusy(false)
      sending.current = false
    }
  }
  const reuse = (job: PictureJob) => {
    if (!models.some((m) => m.id === job.model && m.version === job.modelVersion)) {
      toast(t('studio.sizeError'))
      return
    }
    setSaved({ id: sessionId, job, draft: repeat?.draft ?? text() })
    change({ model: job.model, size: job.size, quality: job.quality, count: job.count })
    updateStudio(sessionId, { mode: 'repeat' })
    box.update(job.prompt)
    box.focus()
  }
  const latest = jobs.at(-1)
  const local = history?.id === sessionId && history.latest === latest?.job ? history : undefined
  const chosen =
    jobs.find((j) => j.job === studio.review) ??
    jobs.find((j) => j.job === local?.job) ??
    jobs.find((j) => j.request === latest?.request && !!j.linked) ??
    jobs.find((j) => j.request === latest?.request && j.state === 'done') ??
    latest
  const displaySize = (value: string) =>
    value === 'auto' ? t('studio.auto') : value.replace('x', ' × ')
  const above =
    enabled && (active || chosen) ? (
      <div className="flex min-w-0 flex-col gap-1">
        {chosen && latest && local?.hidden !== latest.job && (
          <History
            sessionId={sessionId}
            job={chosen}
            choose={(job) => {
              const selected = jobs.find((j) => j.job === job)
              if (studio.review && selected?.group === chosen.group && selected.state === 'done') {
                updateStudio(sessionId, { review: job })
              } else if (studio.review) updateStudio(sessionId, { review: undefined })
              setHistory({ id: sessionId, job, latest: latest.job })
            }}
            reuse={reuse}
            close={() => setHistory({ id: sessionId, latest: latest.job, hidden: latest.job })}
          />
        )}
        {active && (
          <div className="flex flex-wrap items-center gap-1 px-1 py-0.5 text-meta text-secondary">
            <span className="font-medium">
              {repeat
                ? t('studio.reuse') + (repeat.job.target ? ' · v' + repeat.job.target.version : '')
                : t('pictures.change')}
            </span>
            {model && caps && (
              <>
                <Menu
                  label={t('studio.settings')}
                  icon={Settings02Icon}
                  items={[
                    ...available.map((m) => ({
                      label: m.id,
                      checked: m === model,
                      onSelect: () => change({ model: m.id }),
                    })),
                    ...caps.qualities.map((q, i) => ({
                      divider: !i,
                      label: t(`studio.${q}`),
                      checked: q === quality,
                      onSelect: () => change({ quality: q }),
                    })),
                  ]}
                />
                {exact ? (
                  <span>{displaySize(exact)}</span>
                ) : (
                  <Menu
                    label={displaySize(size ?? 'auto')}
                    items={caps.sizes.map((s) => ({
                      label: displaySize(s),
                      checked: s === size,
                      onSelect: () => change({ size: s }),
                    }))}
                  />
                )}
                <Menu
                  label={t('studio.number', { count })}
                  items={([1, 2, 4] as const).map((n) => ({
                    label: t('studio.number', { count: n }),
                    checked: n === count,
                    onSelect: () => change({ count: n }),
                  }))}
                />
              </>
            )}
            <span className="ml-auto tabular-nums">
              {problem ?? (valid ? (total === count ? cost : label) : t('studio.sizeError'))}
            </span>
            <Button
              variant="quiet"
              size="icon-xs"
              aria-label={t('pictures.cancel')}
              title={t('pictures.cancel')}
              disabled={busy}
              onClick={exit}
            >
              <PaneIcon icon={Cancel01Icon} />
            </Button>
          </div>
        )}
      </div>
    ) : null
  const control = (holds: boolean) => (
    <SendButton
      label={label}
      disabled={busy || box.disabled || !holds || !valid}
      busy={busy}
      onClick={() => void send()}
    />
  )
  const placeholder =
    active && !pictures
      ? t(edits ? 'composer:prompt.placeholder.picture' : 'studio.prompt')
      : undefined
  return { active, send, above, control, placeholder }
}
