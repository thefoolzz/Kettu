import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight01Icon,
  CloudIcon,
  Globe02Icon,
  LockPasswordIcon,
} from '@hugeicons/core-free-icons'
import type { ArticleChannelName } from '@shared/article'
import { generateRandomAccessCode, parseAccessCode } from '@shared/sharing'
import type {
  CloudWork,
  WorkLibrary,
  WorkPreview,
  WorkRequest,
  WorkResult,
} from '@shared/cloud-works'
import { Icon } from '@renderer/components/affect/app-shell'
import { GlideList } from '@renderer/components/glide-list'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyHeader, EmptyDescription, EmptyTitle } from '@renderer/components/ui/empty'
import { Input } from '@renderer/components/ui/input'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { storageBytes } from '@renderer/lib/format'
import { host } from '@renderer/lib/host'
import { copyText } from '@renderer/lib/copy-text'
import type { Sharing } from '@renderer/stores/sharing'
import type { ShareProps } from './use-share'
import { savedVersion } from './saved-version'
import { useInView } from './use-in-view'

type Target = { sharing: Sharing; onClose: () => void; artifact?: ShareProps }
type Confirm = 'code' | 'public' | 'update' | 'stop' | 'delete'
type Draft = { preview: WorkPreview; version: number; channel?: ArticleChannelName }
const pageSize = 10
const previewPageSize = 50

function linkAvailable(data: WorkLibrary, work: CloudWork) {
  return work.link && data.sharing && !(data.codeOnly && work.link.access === 'public')
}

function Pager({
  start,
  size,
  total,
  move,
}: {
  start: number
  size: number
  total: number
  move: (start: number) => void
}) {
  const { t } = useTranslation('artifacts')
  if (total <= size) return null
  return (
    <div className="flex items-center justify-between">
      <Button variant="outline" size="sm" disabled={!start} onClick={() => move(start - size)}>
        {t('works.previous')}
      </Button>
      <span className="tabular-nums">
        {start / size + 1} / {Math.ceil(total / size)}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={start + size >= total}
        onClick={() => move(start + size)}
      >
        {t('works.next')}
      </Button>
    </div>
  )
}

function Library({ data, pick }: { data: WorkLibrary; pick: (work: CloudWork) => void }) {
  const { t } = useTranslation('artifacts')
  const [start, setStart] = useState(0)
  const offset = Math.min(
    start,
    Math.max(0, Math.ceil(data.works.length / pageSize) - 1) * pageSize,
  )
  if (!data.works.length)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{t('works.empty')}</EmptyTitle>
          <EmptyDescription>{t('works.emptyHint')}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  return (
    <>
      <GlideList rows="button" className="flex flex-col">
        {data.works.slice(offset, offset + pageSize).map((work) => (
          <button
            key={work.id}
            type="button"
            className="flex min-w-0 items-center gap-3 rounded-lg p-3 text-left focus-visible:outline-2"
            onClick={() => pick(work)}
          >
            <Icon
              icon={
                work.link?.access === 'public'
                  ? Globe02Icon
                  : work.link
                    ? LockPasswordIcon
                    : CloudIcon
              }
              size={16}
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-(--text-primary)">{work.title}</span>
              <span className="block truncate text-ui text-(--text-secondary) tabular-nums">
                {t('works.item', {
                  version: work.version,
                  size: storageBytes(work.bytes),
                  access:
                    work.link && !linkAvailable(data, work)
                      ? t('works.suspended')
                      : work.link && work.link.revision !== work.revision
                        ? t('works.otherEdition')
                        : t(`share.access.${work.link?.access ?? 'private'}`),
                })}
              </span>
            </span>
            <Icon icon={ArrowRight01Icon} size={14} />
          </button>
        ))}
      </GlideList>
      <Pager start={offset} size={pageSize} total={data.works.length} move={setStart} />
    </>
  )
}

interface ImageProps {
  id: string
  version: number
  path: string
  caption: string
}

function PreviewImage(props: ImageProps) {
  const ref = useRef<HTMLElement>(null)
  const visible = useInView(ref)
  return (
    <figure ref={ref} className="my-2 text-center">
      <div className="grid h-28 place-items-center rounded-md bg-(--bg-subtle)">
        {visible && <VisibleImage {...props} />}
      </div>
      {props.caption && (
        <figcaption className="text-ui text-(--text-secondary)">{props.caption}</figcaption>
      )}
    </figure>
  )
}

function VisibleImage({ id, version, path, caption }: ImageProps) {
  const { t } = useTranslation('artifacts')
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    let url: string | undefined
    void host('artifacts.file', { id, version, path }).then(
      ({ bytes, type }) => {
        if (!active) return
        url = URL.createObjectURL(new Blob([bytes], { type }))
        setSrc(url)
      },
      () => {
        if (active) setSrc('')
      },
    )
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, version, path])
  if (src === null) return <Skeleton className="size-full" />
  if (!src) return <span>{t('works.imageUnavailable')}</span>
  return (
    <img
      className="h-28 w-full object-contain"
      src={src}
      alt={caption}
      decoding="async"
      onError={() => setSrc('')}
    />
  )
}

function Preview({
  id,
  draft,
  change,
  save,
  busy,
}: {
  id: string
  draft: Draft
  change: (channel?: ArticleChannelName) => void
  save: () => void
  busy: boolean
}) {
  const { t } = useTranslation('artifacts')
  const { preview, channel, version } = draft
  const [start, setStart] = useState(0)
  const blocks = preview.snapshot.blocks
  return (
    <section className="grid min-w-0 gap-3">
      {preview.channels.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('works.scope')}
        >
          {[undefined, ...preview.channels].map((name) => (
            <Button
              key={name ?? 'original'}
              variant={channel === name ? 'default' : 'outline'}
              size="sm"
              aria-pressed={channel === name}
              disabled={busy}
              onClick={() => change(name)}
            >
              {name ? t(`article.${name}`) : t('works.original')}
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <span className="font-medium">{t('works.preview', { version })}</span>
        <span className="text-(--text-secondary) tabular-nums">
          {t('works.files', { count: preview.files, size: storageBytes(preview.bytes) })}
        </span>
      </div>
      <div
        key={start}
        className="max-h-48 overflow-auto rounded-lg border p-4 leading-relaxed wrap-anywhere"
        tabIndex={0}
        aria-label={t('works.preview', { version })}
      >
        <h3 className="mb-2 font-medium text-(--text-primary)">{preview.title}</h3>
        {blocks.slice(start, start + previewPageSize).map((block, index) =>
          block.kind === 'divider' ? (
            <hr key={index} className="my-3" />
          ) : block.kind === 'image' && preview.localImages[block.path] ? (
            <PreviewImage
              key={index}
              id={id}
              version={version}
              path={preview.localImages[block.path]!}
              caption={block.text}
            />
          ) : (
            <p key={index} className="mb-1 whitespace-pre-wrap" data-kind={block.kind}>
              {block.kind === 'image'
                ? t('works.image', { caption: block.text || block.path })
                : block.text}
            </p>
          ),
        )}
      </div>
      <Pager start={start} size={previewPageSize} total={blocks.length} move={setStart} />
      <p className="text-(--text-secondary)">{t('works.privateHint')}</p>
      <Button disabled={busy} onClick={save}>
        {t('works.save')}
      </Button>
    </section>
  )
}

const errorNames = [
  'incomplete',
  'missing',
  'conflict',
  'unsupported',
  'page_too_large',
  'storage_full',
  'invalid_file',
  'uploads_paused',
  'other_account',
  'disabled',
  'signed_out',
  'invalid_code',
  'rate_limited',
  'unsaved',
  'unavailable',
] as const
export default function WorkDialog({ sharing, onClose, artifact }: Target) {
  const { t } = useTranslation('artifacts')
  const email = sharing.useSharingStore((s) => s.status?.kettu.account?.email)
  const [data, setData] = useState<WorkLibrary | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [code, setCode] = useState('')
  const [reload, setReload] = useState(0)
  const [channel, setChannel] = useState<ArticleChannelName>()
  const [justSaved, setJustSaved] = useState(false)
  const artifactId = artifact?.id
  const shown = artifact?.shown
  const latest = artifact?.latest
  const work = data?.works.find((item) =>
    artifact ? item.source === draft?.preview.source : item.id === selected,
  )
  const link = work?.link
  const live = data && work && linkAvailable(data, work)
  useEffect(() => {
    let current = true
    async function load() {
      const result = await sharing.works({ action: 'list' })
      if (!current) return
      if (!('library' in result)) {
        setError('error' in result ? result.error : 'unavailable')
        setBusy(false)
        return
      }
      setData(result.library)
      if (artifactId && shown) {
        const version = await savedVersion({
          id: artifactId,
          version: shown,
          canvas: false,
          latest: !!latest,
        })
        if (!current) return
        const local = await sharing.works({ action: 'preview', id: artifactId, version, channel })
        if (!current) return
        if ('preview' in local) setDraft({ preview: local.preview, version, channel })
        else setError('error' in local ? local.error : 'unavailable')
      }
      setBusy(false)
    }
    void load().catch(() => {
      if (current) {
        setBusy(false)
        setError('unsaved')
      }
    })
    return () => {
      current = false
    }
  }, [artifactId, shown, latest, sharing, channel, reload])
  function refresh(next?: ArticleChannelName) {
    setError('')
    setNotice('')
    setBusy(true)
    setConfirm(null)
    setJustSaved(false)
    setCode('')
    setDraft(null)
    setChannel(next)
    setReload((n) => n + 1)
  }
  function consume(result: WorkResult) {
    setBusy(false)
    if ('error' in result) {
      setError(result.error)
      return
    }
    if ('library' in result) setData(result.library)
    if ('url' in result) window.open(result.url, '_blank', 'noreferrer')
  }
  async function run(request: WorkRequest) {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    const result = await sharing.works(request)
    consume(result)
    if ('library' in result) {
      setConfirm(null)
      setCode('')
      if (request.action === 'delete') setSelected(null)
      setJustSaved(request.action !== 'delete')
      setNotice(
        request.action === 'save'
          ? t('works.saved')
          : request.action === 'stop'
            ? t('works.stopped')
            : request.action === 'delete'
              ? t('works.deleted')
              : t('works.updated'),
      )
    }
  }
  function ask(action: Confirm) {
    setNotice('')
    setConfirm(action)
    setCode(action === 'code' ? generateRandomAccessCode() + generateRandomAccessCode() : '')
  }
  function submit() {
    if (!work || !confirm) return
    const base = { work: work.id, revision: work.revision }
    if (confirm === 'delete') return void run({ action: 'delete', ...base })
    if (confirm === 'stop' && link) return void run({ action: 'stop', link: link.id })
    if (confirm === 'update' && link)
      return void run({
        action: 'update',
        link: link.id,
        generation: link.generation,
        revision: work.revision,
      })
    if (confirm === 'public' || confirm === 'code') {
      const permission = { access: confirm, ...(confirm === 'code' ? { code } : {}) }
      return void run(
        link
          ? { action: 'access', link: link.id, generation: link.generation, ...permission }
          : { action: 'publish', ...base, ...permission },
      )
    }
  }
  const failure = errorNames.find((name) => name === error) ?? 'unavailable'
  const destructive = confirm === 'delete' || confirm === 'stop'
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      protected
      surface="publish"
    >
      <DialogContent className="max-h-[85dvh] grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{artifact ? t('works.title') : t('works.library')}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{email}</DialogDescription>
        </DialogHeader>
        {data && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-(--text-secondary) tabular-nums">
              <span>
                {t('works.space', {
                  used: storageBytes(data.usage.bytes),
                  limit: storageBytes(data.usage.limit),
                })}
              </span>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => refresh(channel)}>
                {t('works.refresh')}
              </Button>
            </div>
            <div
              role="meter"
              aria-label={t('works.library')}
              aria-valuemin={0}
              aria-valuemax={data.usage.limit}
              aria-valuenow={Math.min(data.usage.bytes, data.usage.limit)}
              className="h-1 overflow-hidden rounded-full bg-(--bg-subtle)"
            >
              <div
                className="h-full rounded-full bg-(--text-primary)"
                style={{ width: Math.min(100, (100 * data.usage.bytes) / data.usage.limit) + '%' }}
              />
            </div>
            {data.usage.bytes >= data.usage.limit * 0.8 && <span>{t('works.nearLimit')}</span>}
            {data.uploadsPaused && <span>{t('works.errors.uploads_paused')}</span>}
          </div>
        )}
        {busy && (
          <div role="status" className="grid gap-2 text-(--text-secondary)">
            {!data && <Skeleton className="h-16 w-full" />}
            {t('works.pending')}
          </div>
        )}
        {error && (
          <div role="alert" className="grid gap-2">
            <p>{t(`works.errors.${failure}`)}</p>
            <Button variant="outline" onClick={() => refresh(channel)}>
              {t('works.refresh')}
            </Button>
            {channel && (
              <Button variant="outline" onClick={() => refresh()}>
                {t('works.original')}
              </Button>
            )}
          </div>
        )}
        {notice && <p role="status">{notice}</p>}
        {data && !artifact && !work && !error && (
          <Library
            data={data}
            pick={(entry) => {
              setSelected(entry.id)
              setNotice('')
            }}
          />
        )}
        {draft && artifact && !data?.uploadsPaused && !confirm && !justSaved && !error && (
          <Preview
            key={draft.preview.digest}
            id={artifact.id}
            draft={draft}
            busy={busy}
            change={refresh}
            save={() =>
              void run({
                action: 'save',
                id: artifact.id,
                version: draft.version,
                channel: draft.channel,
                digest: draft.preview.digest,
                work: work?.id ?? null,
                expected: work?.revision ?? null,
              })
            }
          />
        )}
        {work && !error && (
          <section className="grid min-w-0 gap-3 border-t pt-4">
            <div className="grid min-w-0 gap-1">
              <strong className="truncate font-medium text-(--text-primary)">{work.title}</strong>
              <span className="text-(--text-secondary) tabular-nums">
                {t('works.stored', {
                  version: work.version,
                  size: storageBytes(work.bytes),
                  time: new Date(work.updated).toLocaleString(),
                })}
              </span>
              {link && (
                <span className="wrap-anywhere">
                  {t(live ? 'works.live' : 'works.pausedLink', {
                    title: link.title,
                    version: link.version,
                    access: t(`share.access.${link.access}`),
                  })}
                </span>
              )}
            </div>
            {link && live && link.revision !== work.revision && (
              <p className="text-(--text-secondary)">{t('works.different')}</p>
            )}
            {confirm ? (
              <div className="grid gap-3">
                <p className="wrap-anywhere">
                  {t(`works.confirm.${confirm}`, {
                    title: confirm === 'update' ? work.title : (link?.title ?? work.title),
                    version: confirm === 'update' ? work.version : (link?.version ?? work.version),
                  })}
                </p>
                {confirm === 'code' && (
                  <>
                    <Input
                      autoComplete="off"
                      aria-label={t('works.codeLabel')}
                      value={code}
                      maxLength={16}
                      spellCheck={false}
                      onChange={(event) => setCode(event.target.value)}
                    />
                    <p className="text-(--text-secondary)">{t('works.once')}</p>
                  </>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setConfirm(null)
                      setCode('')
                    }}
                  >
                    {t('works.cancel')}
                  </Button>
                  <Button
                    variant={destructive ? 'destructive' : 'default'}
                    disabled={busy || (confirm === 'code' && !parseAccessCode(code))}
                    onClick={submit}
                  >
                    {t(`works.actions.${confirm}`)}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void run({ action: 'open', work: work.id, revision: work.revision })
                    }
                  >
                    {t('works.view')}
                  </Button>
                  {artifact && justSaved && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => refresh(channel)}
                    >
                      {t('works.another')}
                    </Button>
                  )}
                  {link && live && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void copyText(link.url).then((ok) =>
                          setNotice(t(ok ? 'share.copied' : 'share.copyFailed')),
                        )
                      }
                    >
                      {t('works.copy')}
                    </Button>
                  )}
                  {link && live && link.revision !== work.revision && (
                    <Button size="sm" disabled={busy} onClick={() => ask('update')}>
                      {t('works.actions.update')}
                    </Button>
                  )}
                </div>
                {link && live && (
                  <Input
                    readOnly
                    aria-label={t('works.copy')}
                    value={link.url}
                    onFocus={(e) => e.target.select()}
                  />
                )}
                <div className="flex flex-wrap gap-2">
                  {data?.sharing && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => ask('code')}
                      >
                        {t(link?.access === 'code' ? 'works.rotate' : 'works.actions.code')}
                      </Button>
                      {!data.codeOnly && link?.access !== 'public' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => ask('public')}
                        >
                          {t('works.actions.public')}
                        </Button>
                      )}
                    </>
                  )}
                  {link && (
                    <Button
                      variant="destructive-outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => ask('stop')}
                    >
                      {t('works.actions.stop')}
                    </Button>
                  )}
                  <Button
                    variant="destructive-outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => ask('delete')}
                  >
                    {t('works.actions.delete')}
                  </Button>
                </div>
                {!artifact && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelected(null)
                      setNotice('')
                    }}
                  >
                    {t('works.back')}
                  </Button>
                )}
              </>
            )}
          </section>
        )}
      </DialogContent>
    </Dialog>
  )
}
