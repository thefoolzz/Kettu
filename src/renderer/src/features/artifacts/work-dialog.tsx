import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight01Icon,
  CloudIcon,
  Globe02Icon,
  LockPasswordIcon,
} from '@hugeicons/core-free-icons'
import { generateRandomAccessCode, parseAccessCode } from '@shared/sharing'
import type { CloudWork, WorkLibrary, WorkRequest, WorkResult } from '@shared/cloud-works'
import { Icon } from '@renderer/components/affect/app-shell'
import { GlideList } from '@renderer/components/glide-list'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyHeader, EmptyDescription, EmptyTitle } from '@renderer/components/ui/empty'
import { Input } from '@renderer/components/ui/input'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useCloudOff } from '@renderer/lib/cloud'
import { storageBytes } from '@renderer/lib/format'
import { copyText } from '@renderer/lib/copy-text'
import { isWeb } from '@renderer/lib/platform'
import { checkAccount, signIn, useAccountStore } from '@renderer/stores/account'
import { localSharing, type Sharing } from '@renderer/stores/sharing'
import { openSettings } from '@renderer/stores/view'
import type { ShareProps } from './use-share'
import { savedVersion } from './saved-version'

type Target = { sharing: Sharing; onClose: () => void }
type Confirm = 'code' | 'public' | 'update' | 'stop' | 'delete'
const pageSize = 10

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

function WorkFailure({ error, retry }: { error: string; retry: () => void }) {
  const { t } = useTranslation('artifacts')
  const failure = errorNames.find((name) => name === error) ?? 'unavailable'
  return (
    <div role="alert" className="grid gap-2">
      <p>{t(`works.errors.${failure}`)}</p>
      <Button variant="outline" onClick={retry}>
        {t('works.refresh')}
      </Button>
    </div>
  )
}

export default function WorkDialog({ artifact, ...props }: Target & { artifact?: ShareProps }) {
  return artifact ? <ShareWork {...props} artifact={artifact} /> : <PrivateSpace {...props} />
}

function ShareSignIn({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(['artifacts', 'sidebar'])
  const cloudOff = useCloudOff()
  const signingIn = useAccountStore((s) => s.status?.state === 'signing-in')
  if (signingIn) return <p role="status">{t('sidebar:account.signingIn')}</p>
  return (
    <>
      <DialogDescription>{t(cloudOff ? 'works.cloudOff' : 'works.signIn')}</DialogDescription>
      <DialogFooter>
        {cloudOff ? (
          <Button
            onClick={() => {
              onClose()
              openSettings('account')
            }}
          >
            {t('share.selfHosted.openSettings')}
          </Button>
        ) : (
          <Button onClick={() => void signIn()}>{t('share.signIn')}</Button>
        )}
      </DialogFooter>
    </>
  )
}

function ShareWork({ sharing, onClose, artifact }: Target & { artifact: ShareProps }) {
  const { t } = useTranslation('artifacts')
  const [manage, setManage] = useState<string | null>(null)
  const [state, setState] = useState<{ library: WorkLibrary; source: string } | null>(null)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [code, setCode] = useState('')
  const active = useRef(false)
  const { id, shown, latest, canvas } = artifact
  const local = sharing === localSharing && !isWeb
  useEffect(() => {
    let current = true
    active.current = true
    async function load() {
      const kettu = sharing.useSharingStore.getState().status?.kettu
      if (local && kettu?.account && !kettu.works) {
        await checkAccount()
        if (!current) return
      }
      const result = await sharing.works({ action: 'list', id })
      if (!current) return
      if ('library' in result && result.source) {
        setState({ library: result.library, source: result.source })
      } else setError('error' in result ? result.error : 'unavailable')
    }
    void load()
    return () => {
      current = false
      active.current = false
    }
  }, [sharing, id, local, reload])
  const data = state?.library
  const work = data?.works.find((item) => item.source === state?.source)
  const link = work?.link
  const live = data && work && linkAvailable(data, work)
  const canShare = data?.sharing && (!link || live)

  async function copy(url: string, accessCode: string) {
    const text = accessCode ? t('share.copyWithCode', { url, code: accessCode }) : url
    const copied = await copyText(text)
    setNotice(t(copied ? 'share.copied' : 'share.copyFailed'))
  }

  async function save(action: 'save' | 'share') {
    if (busy || !state) return
    setBusy(true)
    setNotice('')
    try {
      const version = await savedVersion({ id, version: shown, latest, canvas })
      if (!active.current) return
      const base = {
        id,
        version,
        source: state.source,
        work: work?.id ?? null,
        expected: work?.revision ?? null,
      }
      const newCode =
        action === 'share' && !link ? generateRandomAccessCode() + generateRandomAccessCode() : ''
      const result = await sharing.works(
        action === 'save'
          ? { action, ...base }
          : {
              action,
              ...base,
              target: link ? { link: link.id, generation: link.generation } : { code: newCode },
            },
      )
      if (!active.current) return
      if (!('library' in result)) {
        setError('error' in result ? result.error : 'unavailable')
        return
      }
      setState({ library: result.library, source: state.source })
      if (action === 'save') {
        setNotice(t('works.saved'))
        return
      }
      const saved = result.library.works.find((item) => item.source === state.source)
      if (!saved?.link || !linkAvailable(result.library, saved)) {
        setError('conflict')
        return
      }
      if (link) setNotice(t('works.linkUpdated'))
      else {
        setCode(newCode)
        await copy(saved.link.url, newCode)
      }
    } catch {
      setError('unsaved')
    } finally {
      setBusy(false)
    }
  }
  if (manage) return <PrivateSpace sharing={sharing} onClose={onClose} initial={manage} />
  return (
    <Dialog
      open
      protected
      surface="publish"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent size="confirm" showCloseButton>
        <DialogHeader>
          <DialogTitle>{t('share.button')}</DialogTitle>
          {!error && live && link && (
            <DialogDescription className="select-text whitespace-pre-line wrap-anywhere">
              {code ? t('share.copyWithCode', { url: link.url, code }) : link.url}
            </DialogDescription>
          )}
        </DialogHeader>
        {work && link && (
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setManage(work.id)}>
            {t('works.manageLink')}
          </Button>
        )}
        {local && error === 'signed_out' ? (
          <ShareSignIn onClose={onClose} />
        ) : error ? (
          <WorkFailure
            error={error}
            retry={() => {
              setState(null)
              setError('')
              setCode('')
              setReload((n) => n + 1)
            }}
          />
        ) : !data ? (
          <Skeleton role="status" aria-label={t('share.loading')} className="h-8 w-full" />
        ) : (
          <>
            {!canShare && <p>{t('works.suspended')}</p>}
            {data.uploadsPaused && <p>{t('works.errors.uploads_paused')}</p>}
            {live && link && !code && (
              <p className="text-(--text-secondary)">
                {t(link.access === 'code' ? 'works.needsCode' : 'share.accessHint.public')}
              </p>
            )}
            {busy && <p role="status">{t('works.pending')}</p>}
            {notice && <p role="status">{notice}</p>}
            <DialogFooter>
              {!data.uploadsPaused && !code && (
                <Button
                  variant={canShare ? 'ghost' : 'default'}
                  disabled={busy}
                  onClick={() => void save('save')}
                >
                  {t('works.save')}
                </Button>
              )}
              {!code && (
                <Button
                  variant={link ? 'outline' : 'default'}
                  disabled={busy || !canShare || data.uploadsPaused}
                  onClick={() => void save('share')}
                >
                  {t(link ? 'works.actions.update' : 'works.createLink')}
                </Button>
              )}
              {live && link && (
                <Button disabled={busy} onClick={() => void copy(link.url, code)}>
                  {t(code ? 'share.copyBoth' : 'works.copy')}
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function PrivateSpace({ sharing, onClose, initial = null }: Target & { initial?: string | null }) {
  const { t } = useTranslation('artifacts')
  const email = sharing.useSharingStore((s) => s.status?.kettu.account?.email)
  const [data, setData] = useState<WorkLibrary | null>(null)
  const [selected, setSelected] = useState<string | null>(initial)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [code, setCode] = useState('')
  const [reload, setReload] = useState(0)
  const work = data?.works.find((item) => item.id === selected)
  const link = work?.link
  const live = data && work && linkAvailable(data, work)
  useEffect(() => {
    let current = true
    void sharing.works({ action: 'list' }).then((result) => {
      if (!current) return
      if ('library' in result) setData(result.library)
      else setError('error' in result ? result.error : 'unavailable')
      setBusy(false)
    })
    return () => {
      current = false
    }
  }, [sharing, reload])
  function refresh() {
    setError('')
    setNotice('')
    setBusy(true)
    setConfirm(null)
    setCode('')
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
      setNotice(
        request.action === 'stop'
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
          <DialogTitle>{t('works.library')}</DialogTitle>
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
              <Button variant="ghost" size="sm" disabled={busy} onClick={refresh}>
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
        {error && <WorkFailure error={error} retry={refresh} />}
        {notice && <p role="status">{notice}</p>}
        {data && !work && !error && (
          <Library
            data={data}
            pick={(entry) => {
              setSelected(entry.id)
              setNotice('')
            }}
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
              </>
            )}
          </section>
        )}
      </DialogContent>
    </Dialog>
  )
}
