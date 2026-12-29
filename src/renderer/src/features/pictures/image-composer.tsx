import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AiImageIcon, Cancel01Icon, Settings02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { attachFiles, dropAttachments } from '../session/composer/attachments'
import { writeDraft } from '../session/composer/drafts'
import { draftAttachments } from '@renderer/stores/attachments'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { toast } from '@renderer/components/ui/toast'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import type { PromptBoxState } from '@renderer/features/session/composer/use-prompt-box'
import { defaultImageModel } from '@shared/generated-image'
import { PICTURE_BATCH, type WrittenPictures } from '@shared/artifact-pictures'
import type { PictureInput, PictureJob } from '@shared/picture-jobs'
import type { SessionSummary } from '@shared/agent-host'
import { useSessionsStore } from '@renderer/stores/sessions'
import { openSession } from '@renderer/stores/view'
import type { PaneSelection } from '@renderer/stores/artifacts'
import {
  command,
  requestId,
  updateStudio,
  usePictureJobs,
  visitFrame,
} from '@renderer/stores/picture-jobs'
import { errorMessage } from '@renderer/lib/host'
import { estimate } from './picture-pricing'
import { History, Menu } from './image-history'
import { SendButton } from '../session/composer/send-button'
export function useImageComposer(
  sessionId: string,
  box: PromptBoxState,
  selection: PaneSelection | null,
  enabled: boolean,
  create?: (title: string) => Promise<SessionSummary>,
) {
  const { t } = useTranslation(['artifacts', 'composer'])
  const studio = usePictureJobs(enabled ? sessionId : null, !!create)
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
  const picker = useRef<HTMLInputElement>(null)
  const staged = useRef<{ key: string; created?: SessionSummary; board: WrittenPictures } | null>(
    null,
  )
  const sending = useRef(false)
  const [busy, setBusy] = useState(false)
  const { models, jobs, mode } = studio
  const pictures = selection?.pictures
  const repeat = enabled && mode === 'repeat' && saved?.id === sessionId ? saved : undefined
  const active = enabled && !!mode && (mode === 'manual' || mode === pictures?.id || !!repeat)
  const files = box.attachments
  const hasFiles = files.length > 0
  const edits = repeat ? repeat.job.inputs.length : !!pictures || hasFiles
  const fileError = () => {
    if (
      box.artifacts.length ||
      box.browserAnnotations.length ||
      box.pendingSendState ||
      box.delegateTarget
    )
      return t('studio.only')
    if (!hasFiles) return
    if (repeat || selection) return t('studio.mixed')
    if (files.some((item) => item.status === 'adding')) return t('composer:attachments.adding')
    if (files.some((item) => item.status === 'failed'))
      return t('composer:attachments.removeFailed')
    if (files.length > PICTURE_BATCH) return t('pictures.limit', { count: PICTURE_BATCH })
    if (
      files.some(
        ({ attachment }) =>
          attachment?.type !== 'image' ||
          !['image/png', 'image/jpeg', 'image/webp'].includes(attachment.mimeType ?? ''),
      )
    )
      return t('studio.only')
  }
  const problem = active ? fileError() : undefined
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
  const valid =
    !problem &&
    !!model &&
    !!quality &&
    !!size &&
    caps?.sizes.includes(size) &&
    total <= PICTURE_BATCH &&
    !!(!selection || repeat || pictures?.inputs?.length)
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
  const submit = async (boardOnly: boolean) => {
    const prompt = text()
    if (sending.current || !active || problem || box.disabled) return
    if (boardOnly ? !hasFiles : !prompt.trim() || !valid) return
    const request = requestId()
    const unchanged = () =>
      box.shows(box.draft) && text() === prompt && draftAttachments(box.draft) === files
    sending.current = true
    setBusy(true)
    try {
      let created: SessionSummary | undefined
      let inputs: PictureInput[] = pictures?.inputs ?? []
      const title = prompt.trim().slice(0, 64)
      if (hasFiles) {
        const key = JSON.stringify([sessionId, ...files.map((f) => f.attachment!.id)])
        if (staged.current?.key !== key) {
          const { prepareLocalPictures, writeSet } = await import('./picture-actions')
          const local = await prepareLocalPictures(files, !boardOnly)
          if (!unchanged()) return
          created = await create?.(title || local[0]!.name.slice(0, 64))
          const board = await writeSet(created?.id ?? sessionId, local)
          staged.current = { key, created, board }
        }
        const { board } = staged.current
        created = staged.current.created
        if (!unchanged()) return
        inputs = board.frames.map((frame, index) => ({
          source: { id: board.id, version: board.version, ...frame },
          role: index === 0 ? 'target' : 'subject',
        }))
        setViewerState(board.id, {
          pictureReferences: board.frames
            .slice(1)
            .map((f) => ({ key: f.frame, hash: f.hash, role: 'subject' })),
        })
        if (boardOnly) {
          if (created) {
            useSessionsStore.getState().upsert(created)
            writeDraft(created.id, prompt)
            box.update('')
          }
          dropAttachments(box.draft)
          staged.current = null
          updateStudio(sessionId, { mode: undefined })
          visitFrame(created?.id ?? sessionId, inputs[0]!.source)
          return
        }
      } else created = await create?.(title)
      if (!model || !quality || !size) return
      const base = {
        sessionId: created?.id ?? sessionId,
        request,
        model: model.id,
        modelVersion: model.version,
        transparent: repeat?.job.transparent,
        quality,
        size,
        count,
        prompt,
      }
      await command(
        repeat
          ? { ...base, op: 'repeat', job: repeat.job.job }
          : {
              ...base,
              op: 'start',
              inputs,
              combine: pictures?.output === 'new',
            },
      )
      const current = unchanged()
      if (current) {
        if (hasFiles) dropAttachments(box.draft)
        box.update(repeat?.draft ?? '')
      }
      staged.current = null
      setSaved(undefined)
      setHistory({ id: sessionId })
      setSettings(undefined)
      updateStudio(base.sessionId, { follow: request, mode: undefined, review: undefined })
      if (created) {
        useSessionsStore.getState().upsert(created)
        if (current) openSession(created.id, created.projectPath, { created: true })
      }
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      setBusy(false)
      sending.current = false
    }
  }
  const localOnly = !models.length && !selection && !repeat
  const send = () => submit(localOnly)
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
  const toggleLabel = t(localOnly ? 'studio.open' : 'studio.generate')
  const toggle =
    enabled && (localOnly || models.length || jobs.length) ? (
      <Button
        variant="quiet"
        size="icon-sm"
        aria-label={toggleLabel}
        title={toggleLabel}
        aria-pressed={active}
        onClick={() => {
          if (active) {
            exit()
            return
          }
          setHistory({ id: sessionId })
          if (localOnly || available.length) updateStudio(sessionId, { mode: 'manual' })
          else toast(t('studio.sizeError'))
          box.focus()
        }}
      >
        <PaneIcon icon={AiImageIcon} />
      </Button>
    ) : null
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
                : t(localOnly ? 'studio.local' : edits ? 'pictures.change' : 'studio.generate')}
            </span>
            {!selection && !repeat && (
              <>
                <input
                  hidden
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  ref={picker}
                  onChange={(event) => {
                    const selected = Array.from(event.currentTarget.files ?? [])
                    event.currentTarget.value = ''
                    if (selected.length)
                      void attachFiles(box.draft, selected, box.hostId).then(
                        box.limitError,
                        (e: unknown) => toast(errorMessage(e)),
                      )
                  }}
                />
                <Button
                  size="xs"
                  variant="quiet"
                  disabled={busy || box.full || box.disabled || box.attachmentsDisabled}
                  onClick={() => picker.current?.click()}
                >
                  {t('pictures.addPictures')}
                </Button>
                {hasFiles && !problem && (
                  <Button
                    size="xs"
                    variant="quiet"
                    disabled={busy || box.disabled}
                    onClick={() => void submit(true)}
                  >
                    {t('studio.open')}
                  </Button>
                )}
              </>
            )}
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
              {problem ??
                (localOnly
                  ? t('studio.offline')
                  : valid
                    ? total === count
                      ? cost
                      : label
                    : t('studio.sizeError'))}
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
        {active && files.length > 1 && !problem && (
          <span className="px-1 text-meta text-secondary">{t('studio.references')}</span>
        )}
      </div>
    ) : null
  const control = (holds: boolean) => (
    <SendButton
      label={localOnly ? t('studio.open') : label}
      disabled={busy || box.disabled || (localOnly ? !hasFiles || !!problem : !holds || !valid)}
      busy={busy}
      onClick={() => void send()}
    />
  )
  const placeholder =
    active && !pictures
      ? localOnly
        ? t('studio.localPrompt')
        : edits
          ? t('composer:prompt.placeholder.picture')
          : t('studio.prompt')
      : undefined
  return { active, send, toggle, above, control, placeholder }
}
