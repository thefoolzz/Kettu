import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { VIDEO_RATIOS } from '@shared/video'
import type { LibraryItem, VideoApi, VideoSource } from '@shared/video-api'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Textarea } from '@renderer/components/ui/textarea'
import { useWorkspace } from './context'
import { Choice, Field, NumberField } from './controls'
import { importSources } from './import-sources'
import { LibraryPreview } from './library-preview'
import { appendShots } from '@shared/video/operations'
import type { DocumentHistory } from './state/project-history'

export function ScriptDialog({
  local,
  history,
  remember,
  close,
}: {
  local?: VideoApi
  history: DocumentHistory
  remember: (urls: Record<string, string>) => void
  close: (added?: boolean) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { id, doc, apply } = useWorkspace()
  const [text, setText] = useState('')
  const [seconds, duration] = useState(5)
  const [ratio, setRatio] = useState(doc.ratio)
  const [review, show] = useState(false)
  const [items, library] = useState<LibraryItem[]>()
  const [loadFailed, fail] = useState(false)
  const [attempt, retry] = useState(0)
  const [images, assign] = useState<Record<number, VideoSource>>({})
  const [selected, select] = useState(0)
  const [busy, wait] = useState(false)
  const [error, warn] = useState('')
  const active = useRef<HTMLButtonElement>(null)
  const rows = text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const [prompt, narration, title] = line.split(/[|｜]/).map((s) => s.trim())
      return { prompt, narration: narration ?? prompt, title, seconds }
    })
  const invalid =
    !rows.length ||
    rows.length > 100 ||
    rows.some(
      (r) =>
        !r.prompt ||
        r.prompt.length > 4000 ||
        r.narration.length > 4000 ||
        (r.title?.length ?? 0) > 4000,
    )
  const count = Object.keys(images).length
  const characters = rows.reduce((n, r) => n + Array.from(r.narration).length, 0)
  useEffect(() => {
    if (!local || !review) return
    let live = true
    void local.library(id).then(
      (all) => {
        if (live) library(all.filter((item) => item.kind === 'image'))
      },
      () => {
        if (live) fail(true)
      },
    )
    return () => {
      live = false
    }
  }, [local, id, review, attempt])
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, review])

  async function fill(load: () => Promise<VideoSource[]>) {
    wait(true)
    warn('')
    try {
      const picked = await load()
      if (!picked.length) return
      const stills = picked.filter((source) => source.kind === 'image')
      if (stills.length !== picked.length) warn(t('stillsOnly'))
      if (!stills.length) return
      library((before) => [
        ...new Map([...stills, ...(before ?? [])].map((item) => [item.key, item])).values(),
      ])
      const next = { ...images }
      let cursor = selected
      for (const still of stills) {
        if (cursor === -1) break
        next[cursor] = still
        cursor = rows.findIndex((_, i) => i > cursor && !next[i])
        if (cursor === -1) cursor = rows.findIndex((_, i) => !next[i])
      }
      assign(next)
      if (cursor !== -1) select(cursor)
    } catch {
      warn(t('importFailed'))
    } finally {
      wait(false)
    }
  }

  async function commit() {
    wait(true)
    try {
      const base = history.read()!.doc
      const imported = await importSources(base, Object.values(images))
      const next = appendShots(imported.doc, rows)
      if (!base.clips.length) next.ratio = ratio
      let index = 0
      for (const clip of next.clips.slice(base.clips.length)) {
        if (clip.track !== 'main') continue
        const source = images[index++]
        if (source) clip.asset = next.assets.find((asset) => asset.key === source.key)!.id
      }
      if (history.read()!.doc !== base) {
        warn(t('changed'))
        return
      }
      if (apply(next, next.clips[base.clips.length].id)) {
        remember(imported.urls)
        close(true)
      } else warn(t('scriptBlocked'))
    } catch {
      warn(t('importFailed'))
    } finally {
      wait(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close()
      }}
    >
      <DialogContent size={review ? 'wide' : 'form'} showCloseButton>
        <DialogHeader>
          <DialogTitle>{t(review ? 'reviewScript' : 'script')}</DialogTitle>
          <DialogDescription>
            {review
              ? t('scriptTotal', { count: rows.length, seconds: rows.length * seconds, characters })
              : t('scriptHelp')}
          </DialogDescription>
        </DialogHeader>
        {review ? (
          <>
            <div className="flex min-w-0 gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex h-control-sm items-center justify-between gap-1">
                  <b className="font-medium">{t('story')}</b>
                  <span className="text-small text-secondary tabular-nums">
                    {t('stillsAssigned', { count, left: rows.length - count })}
                  </span>
                </div>
                <div className="max-h-72 overflow-auto">
                  <GlideList rows="button">
                    {rows.map((r, i) => (
                      <button
                        key={i}
                        ref={selected === i ? active : undefined}
                        type="button"
                        disabled={busy}
                        aria-pressed={selected === i}
                        onClick={() => select(i)}
                        className="flex w-full items-center gap-2 rounded-lg p-2 text-left focus-ring aria-pressed:bg-selected"
                      >
                        <span className="text-small text-secondary tabular-nums">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        {images[i] && (
                          <img
                            src={images[i].url}
                            alt=""
                            loading="lazy"
                            className="h-7 w-11 shrink-0 rounded-md object-cover"
                          />
                        )}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate" title={r.prompt}>
                            {r.title || r.prompt}
                          </span>
                          <span className="truncate text-small text-secondary" title={r.narration}>
                            {images[i]?.name ?? t('missingShot')} · {r.narration || t('silent')}
                          </span>
                        </span>
                      </button>
                    ))}
                  </GlideList>
                </div>
              </div>
              {local && (
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex h-control-sm items-center justify-between gap-1">
                    <b className="truncate font-medium">{t('library')}</b>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void fill(() => local.pick(id))}
                    >
                      {t('importStills')}
                    </Button>
                  </div>
                  <div className="max-h-72 overflow-auto">
                    {loadFailed ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          fail(false)
                          retry(attempt + 1)
                        }}
                      >
                        {t('retry')}
                      </Button>
                    ) : !items ? (
                      <Skeleton className="h-20 w-full" />
                    ) : (
                      <GlideList rows="button">
                        <button
                          type="button"
                          disabled={busy}
                          className="w-full rounded-lg p-2 text-left text-secondary focus-ring aria-pressed:bg-selected"
                          aria-pressed={!images[selected]}
                          onClick={() => {
                            const next = { ...images }
                            delete next[selected]
                            assign(next)
                          }}
                        >
                          {t('leaveEmpty')}
                        </button>
                        {items.map((item) => (
                          <button
                            key={item.key}
                            disabled={busy}
                            type="button"
                            title={item.name}
                            aria-pressed={images[selected]?.key === item.key}
                            className="flex w-full items-center gap-2 rounded-lg p-2 text-left focus-ring aria-pressed:bg-selected"
                            onClick={() => void fill(async () => [await local.reuse(id, item.key)])}
                          >
                            <LibraryPreview id={id} item={item} local={local} />
                            <span className="truncate">{item.name}</span>
                          </button>
                        ))}
                      </GlideList>
                    )}
                  </div>
                </div>
              )}
            </div>
            <span className="text-small text-secondary">{t('reviewHelp')}</span>
          </>
        ) : (
          <>
            <Textarea
              autoFocus
              aria-label={t('script')}
              rows={7}
              value={text}
              placeholder={t('scriptExample')}
              onChange={(e) => {
                setText(e.target.value)
                assign({})
                select(0)
              }}
              maxLength={60000}
            />
            <NumberField label={t('perShot')} value={seconds} change={duration} min={1} max={600} />
            {!doc.clips.length && (
              <Field label={t('ratio')}>
                <Choice label={t('ratio')} value={ratio} items={VIDEO_RATIOS} onChange={setRatio} />
              </Field>
            )}
            <span className="text-small text-secondary">
              {text && invalid ? t('scriptInvalid') : t('draftHelp')}
            </span>
          </>
        )}
        {error && (
          <p role="alert" className="text-small text-warning">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            size="md"
            disabled={busy}
            onClick={() => {
              if (review) {
                show(false)
                warn('')
              } else close()
            }}
          >
            {t(review ? 'editScript' : 'cancel')}
          </Button>
          <Button
            size="md"
            disabled={busy || invalid}
            onClick={() => (review ? void commit() : show(true))}
          >
            {review ? t('append', { count: rows.length }) : t('reviewScript')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
