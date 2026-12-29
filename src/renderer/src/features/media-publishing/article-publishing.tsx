import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDown01Icon,
  ArrowLeft01Icon,
  Clock01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import {
  blocksDelivery,
  isPublishingPlatform,
  mediaActions,
  type MediaAccount,
  type MediaAction,
  type MediaDelivery,
  type MediaPlatform,
  type MediaReview,
  type MediaSelection,
  type PublishingPlatform,
} from '@shared/media-publishing'
import { Icon } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/components/ui/dialog'
import { DialogNote } from '@renderer/components/ui/dialog-parts'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { Empty, EmptyDescription } from '@renderer/components/ui/empty'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Spinner } from '@renderer/components/ui/spinner'
import { AccountPicker } from './account-picker'
import { AccountMark, PlatformIcon } from './identity'
import { PostDetails } from './post-details'
import { useMedia, type ListedAccount } from './use-media'
import './publishing.css'

interface PublishingProps {
  id: string
  title: string
  version: number
  channels: MediaPlatform[]
  onClose: () => void
}

export function ArticlePublishing({ open, ...props }: PublishingProps & { open: boolean }) {
  return (
    <Dialog
      protected
      surface="confirm"
      open={open}
      onOpenChange={(next) => !next && props.onClose()}
    >
      <DialogContent showCloseButton className="k-pub-dialog">
        <PublishingForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

type Choices = Partial<Record<PublishingPlatform, MediaAction>>

function actionFor(platform: PublishingPlatform, choices: Choices): MediaAction {
  return choices[platform] ?? mediaActions(platform)[0]
}

function PublishingForm({ id, title, version, channels, onClose }: PublishingProps) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const media = useMedia(id)
  const platforms = useMemo(() => channels.filter(isPublishingPlatform), [channels])
  const [selected, setSelected] = useState<string[]>([])
  const [choices, setChoices] = useState<Choices>({})
  const [historyOpen, setHistoryOpen] = useState(!platforms.length)
  const [batch, setBatch] = useState<string | null>(null)
  const [review, setReview] = useState<{ selection: MediaSelection; value: MediaReview } | null>(
    null,
  )
  const api = window.kettu.publishing
  const { data, busy, message, setMessage, run } = media
  const { accounts, history } = data ?? { accounts: [], history: [] }
  const locked = useMemo(
    () =>
      new Set(
        data?.history
          .filter((row) => row.version === version && blocksDelivery(row.result))
          .map((row) => row.accountId),
      ),
    [data, version],
  )
  const chosen = useMemo(
    () =>
      (data?.accounts ?? []).filter(
        (account): account is ListedAccount & { platform: PublishingPlatform } =>
          isPublishingPlatform(account.platform) &&
          platforms.includes(account.platform) &&
          selected.includes(account.id) &&
          account.status === 'connected' &&
          !locked.has(account.id),
      ),
    [data, selected, locked, platforms],
  )
  const selection = useMemo(
    () => ({
      articleId: id,
      version,
      targets: chosen.map(({ id: accountId, platform }) => ({
        accountId,
        platform,
        action: actionFor(platform, choices),
      })),
    }),
    [chosen, id, version, choices],
  )
  useEffect(() => {
    if (!api || !selection.targets.length || batch || busy) return
    let live = true
    void api.review(selection).then(
      (value) => {
        if (live) setReview({ selection, value })
      },
      () => {
        if (live) setMessage(t('error'))
      },
    )
    return () => {
      live = false
    }
  }, [api, selection, batch, busy, setMessage, t])
  const checked = review?.selection === selection ? review.value : null
  const reset = () => {
    setSelected([])
    setChoices({})
    setBatch(null)
    setReview(null)
    setMessage('')
  }
  const toggle = (account: MediaAccount, add = false) => {
    const { platform } = account
    if (!isPublishingPlatform(platform) || !platforms.includes(platform)) return
    setReview(null)
    setBatch(null)
    setMessage('')
    if (locked.has(account.id)) {
      setHistoryOpen(true)
      return
    }
    const removing = selected.includes(account.id) && !add
    setSelected((ids) =>
      removing ? ids.filter((id) => id !== account.id) : [...new Set([...ids, account.id])],
    )
    // Adding another destination must never silently opt it into public posting.
    if (!removing || !chosen.some((a) => a.platform === platform && a.id !== account.id)) {
      setChoices((prev) => ({ ...prev, [platform]: mediaActions(platform)[0] }))
    }
  }
  const pick = (account: MediaAccount) => {
    if (locked.has(account.id)) {
      setHistoryOpen(true)
      return
    }
    if (account.status === 'expired') {
      void media.login({ kind: 'reconnect', accountId: account.id }, (next) => toggle(next, true))
    } else toggle(account)
  }
  const confirm = () => {
    if (checked?.state !== 'ready' || !chosen.length) return
    void run(async (api) => {
      const result = await api.confirm(checked.id)
      setReview(null)
      if (result !== 'accepted') {
        setMessage(t(result))
      } else {
        setSelected([])
        setChoices({})
        setBatch(checked.id)
      }
      media.retry()
    })
  }
  const latest = new Set<string>()
  const resultAction = (row: MediaDelivery, account: MediaAccount | undefined) => {
    const current = row.version === version && !latest.has(row.accountId)
    if (current) latest.add(row.accountId)
    if (row.result === 'running') return <Spinner />
    if (!account) return null
    if (row.result === 'editor_ready')
      return (
        <Button
          disabled={busy}
          size="sm"
          onClick={() =>
            void run(async (api) => {
              if (!(await api.openEditor(row.id))) setMessage(t('status.editor_closed'))
            })
          }
        >
          {t('openEditor', { platform: t(row.platform) })}
        </Button>
      )
    if (row.result === 'unknown' || row.result === 'submitted' || row.result === 'draft_saved')
      return (
        <Button
          disabled={busy}
          size="sm"
          variant="outline"
          onClick={() => void run((api) => api.verify(row.id))}
        >
          {t(row.result === 'draft_saved' ? 'open' : 'verify')}
        </Button>
      )
    if (
      !current ||
      !platforms.includes(row.platform) ||
      row.result === 'invalid_content' ||
      locked.has(row.accountId)
    )
      return null
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => {
          setHistoryOpen(false)
          if (account.status === 'expired') pick(account)
          else toggle(account, true)
        }}
      >
        {t(account.status === 'expired' ? 'reconnect' : 'selectAgain')}
      </Button>
    )
  }
  const targets = platforms.map((platform) => {
    const actions = mediaActions(platform)
    const action = actionFor(platform, choices)
    const picked = chosen.filter((a) => a.platform === platform)
    const label = t(platform)
    const previews =
      checked?.state === 'ready'
        ? checked.targets.filter((target) => target.platform === platform)
        : []
    const preview = previews.find((target) => target.checkPrevious) ?? previews[0]
    const issue = checked?.state === 'invalid_content' && checked.issues[platform]
    return (
      <div className="k-pub-row" key={platform} data-platform={platform}>
        <span className="k-pub-platform">
          <PlatformIcon platform={platform} />
        </span>
        <div className="flex min-w-0 flex-col items-start gap-0.5">
          <strong className="font-medium text-foreground">{label}</strong>
          {actions.length > 1 && picked.length ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="focus-ring inline-flex items-center gap-1 rounded-sm text-small text-(--control-on) hover:underline"
                aria-label={t('actionTitle', { platform: label })}
                disabled={busy}
              >
                {t(`action.${action}`)}
                <Icon icon={ArrowDown01Icon} size={12} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {actions.map((choice) => (
                  <DropdownMenuItem
                    key={choice}
                    onClick={() => {
                      if (choice === action) return
                      setReview(null)
                      setMessage('')
                      setChoices((prev) => ({ ...prev, [platform]: choice }))
                    }}
                  >
                    {t(`action.${choice}`)}
                    {choice === action && <Icon icon={Tick02Icon} size={14} />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span className="text-small text-muted-foreground">{t(`action.${action}`)}</span>
          )}
        </div>
        <AccountPicker
          platform={platform}
          accounts={accounts.filter((a) => a.platform === platform)}
          picked={picked}
          busy={busy}
          locked={(id) => locked.has(id)}
          onAdd={() =>
            void media.login({ kind: 'add', platform }, (account) => toggle(account, true))
          }
          onPick={pick}
        />
        {issue && (
          <span className="col-span-full text-small text-destructive" role="alert">
            {t(`issues.${issue}`)}
          </span>
        )}
        {preview && checked?.state === 'ready' && (
          <div className="col-span-full min-w-0">
            <PostDetails target={preview} copy={checked.copy[platform]} />
          </div>
        )}
      </div>
    )
  })
  const results = historyOpen ? history : history.filter((row) => row.reviewId === batch)
  const running = results.some((row) => row.result === 'running')
  const publicAccounts = chosen.filter(
    (account) => actionFor(account.platform, choices) === 'publish',
  )
  const warning =
    message ||
    (checked && checked.state !== 'ready' && checked.state !== 'invalid_content'
      ? t(checked.state)
      : '')
  const first = selection.targets[0]
  const confirmLabel = !first
    ? t('confirmEmpty')
    : !checked && !message
      ? t('reviewing')
      : publicAccounts.length
        ? t('confirmPublic', { total: chosen.length, amount: publicAccounts.length })
        : chosen.length === 1
          ? t(`action.${first.action}`)
          : t('confirm', { total: chosen.length })
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(historyOpen ? 'history' : batch ? 'results' : 'title')}</DialogTitle>
        <DialogDescription className="flex items-center gap-2 text-muted-foreground">
          <span className="truncate" title={title}>
            {title}
          </span>
          {!historyOpen && <span className="shrink-0">· {t('current', { version })}</span>}
        </DialogDescription>
      </DialogHeader>
      <div className="k-pub-body" key={historyOpen ? 'history' : (batch ?? 'select')}>
        {media.failed ? (
          <Empty>
            <EmptyDescription>{t('loadError')}</EmptyDescription>
            <Button size="sm" variant="outline" onClick={media.retry}>
              {t('retry')}
            </Button>
          </Empty>
        ) : !data || (batch && !historyOpen && !results.length) ? (
          <div aria-label={t('loading')} role="status" className="flex flex-col gap-3 py-3">
            {platforms.map((platform) => (
              <Skeleton key={platform} className="h-12 w-full" />
            ))}
          </div>
        ) : historyOpen && !results.length ? (
          <Empty>
            <EmptyDescription>{t('emptyHistory')}</EmptyDescription>
          </Empty>
        ) : historyOpen || batch ? (
          <div aria-live="polite">
            {results.map((row) => {
              const account = accounts.find((a) => a.id === row.accountId)
              return (
                <div className="k-pub-row" key={row.id}>
                  {account ? (
                    <AccountMark account={account} />
                  ) : (
                    <span className="grid size-6 place-items-center">
                      <PlatformIcon platform={row.platform} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <b className="block truncate font-medium text-foreground" title={row.name}>
                      {t(row.platform)} · {row.name}
                    </b>
                    {historyOpen && (
                      <small className="block text-hint text-muted-foreground">
                        {t('current', { version: row.version })} ·{' '}
                        {new Date(row.createdAt).toLocaleString(i18n.language)}
                      </small>
                    )}
                    <span className="k-pub-result text-small" data-result={row.result}>
                      {t(`action.${row.action}`)} ·{' '}
                      {row.result === 'running'
                        ? t(`stage.${row.stage}`)
                        : t(`status.${row.result}`)}
                    </span>
                    {row.result === 'draft_saved' && (
                      <p className="text-hint wrap-anywhere text-muted-foreground select-text">
                        {t('draftId', { id: row.draftId })}
                      </p>
                    )}
                    {!historyOpen && row.result === 'editor_ready' && (
                      <p className="text-small text-muted-foreground">
                        {t(row.action === 'save_draft' ? 'manualCover' : 'editorHint', {
                          platform: t(row.platform),
                        })}
                      </p>
                    )}
                    {!historyOpen && row.result === 'unknown' && (
                      <p className="text-small text-muted-foreground">{t('reviewUnknown')}</p>
                    )}
                  </div>
                  {resultAction(row, account)}
                </div>
              )
            })}
          </div>
        ) : (
          targets
        )}
      </div>
      <DialogFooter className="k-pub-foot">
        {warning && (
          <DialogNote tone="info" role="status" className="w-full">
            {warning}
          </DialogNote>
        )}
        {!historyOpen && !!publicAccounts.length && (
          <DialogNote tone="warn" role="alert" className="max-h-[20dvh] w-full overflow-auto">
            {t('publicWarning', {
              names: publicAccounts
                .map((a) => `${t(a.platform)} · ${a.label}`)
                .join(i18n.language === 'zh-CN' ? '、' : ', '),
            })}
          </DialogNote>
        )}
        {!!platforms.length && (
          <Button
            size="sm"
            variant="ghost"
            className="mr-auto text-muted-foreground"
            disabled={!data || media.failed}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <Icon icon={historyOpen ? ArrowLeft01Icon : Clock01Icon} size={15} />
            {t(historyOpen ? 'back' : 'history')}
          </Button>
        )}
        {batch && !historyOpen && (
          <Button size="md" variant="outline" disabled={busy || running} onClick={reset}>
            {t('reset')}
          </Button>
        )}
        <Button variant={batch || historyOpen ? 'outline' : 'ghost'} size="md" onClick={onClose}>
          {t(batch || historyOpen ? 'close' : 'cancel')}
        </Button>
        {!batch && !historyOpen && (
          <Button
            disabled={!chosen.length || checked?.state !== 'ready' || busy || media.failed}
            size="md"
            onClick={confirm}
          >
            {confirmLabel}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
