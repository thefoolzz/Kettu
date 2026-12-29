import { useState } from 'react'
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox'
import {
  Add01Icon,
  MoreHorizontalIcon,
  StarIcon,
  UserMultipleIcon,
  Delete02Icon,
  LinkSquare01Icon,
  RefreshIcon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { MEDIA_ACCOUNT_PLATFORMS, type MediaPlatform } from '@shared/media-publishing'
import { Icon } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@renderer/components/ui/combobox'
import { Skeleton } from '@renderer/components/ui/skeleton'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@renderer/components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@renderer/components/ui/dialog'
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyMedia,
} from '@renderer/components/ui/empty'
import { VirtualRows } from '@renderer/features/files/virtual-rows'
import { rowGlide, virtualGaps } from '@renderer/lib/row-glide'
import { useUiScale } from '@renderer/lib/ui-scale'
import { AccountMark, PlatformIcon } from '@renderer/features/media-publishing/identity'
import { useMedia, type ListedAccount } from '@renderer/features/media-publishing/use-media'
import { FindField, SettingSelect } from './controls'
import { EmptyCard } from './rows'
import { Segmented } from './segmented'

type PlatformFilter = MediaPlatform | 'all'
type AccountFilter = 'all' | 'favorites' | 'needsLogin'

const platformGlide = rowGlide('button', '[aria-pressed=true]')
const accountGlide = rowGlide('button', undefined, virtualGaps)
const actionGlide = rowGlide('button')
const ACCOUNT_ROW_HEIGHT = 60

function normalize(text: string) {
  return text.toLowerCase().replace(/\s+/g, '')
}

function AddAccount({
  busy,
  counts,
  matches,
  onAdd,
}: {
  busy: boolean
  counts: Map<MediaPlatform, ListedAccount[]>
  matches: (platform: MediaPlatform, query: string) => boolean
  onAdd: (platform: MediaPlatform) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  return (
    <Combobox<MediaPlatform>
      items={MEDIA_ACCOUNT_PLATFORMS}
      value={null}
      disabled={busy}
      filter={matches}
      itemToStringLabel={(platform) => t(platform)}
      onValueChange={(platform) => {
        if (platform) onAdd(platform)
      }}
      autoHighlight
    >
      <ComboboxPrimitive.Trigger render={<Button />}>
        <Icon icon={Add01Icon} size={16} />
        {t('add')}
      </ComboboxPrimitive.Trigger>
      <ComboboxContent align="end" className="flex w-72 flex-col">
        <ComboboxInput
          showTrigger={false}
          placeholder={t('searchPlatforms')}
          aria-label={t('searchPlatforms')}
          spellCheck={false}
        />
        <ComboboxList>
          {(platform: MediaPlatform) => (
            <ComboboxItem key={platform} value={platform}>
              <PlatformIcon platform={platform} />
              <span className="min-w-0 flex-1 truncate">{t(platform)}</span>
              <span className="text-hint text-muted-foreground tabular-nums">
                {counts.get(platform)?.length || ''}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
        <ComboboxEmpty>{t('noPlatforms')}</ComboboxEmpty>
      </ComboboxContent>
    </Combobox>
  )
}

function AccountList({
  accounts,
  onOpen,
  busy,
}: {
  accounts: ListedAccount[]
  onOpen: (id: string) => void
  busy: boolean
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const scale = useUiScale()
  return (
    <div data-kettu-slot="card" className="ui-sg-card min-w-0 p-1">
      <VirtualRows
        count={accounts.length}
        rowHeight={ACCOUNT_ROW_HEIGHT}
        roving
        glide={accountGlide}
        className="max-h-[55dvh]"
        label={t('accountList')}
      >
        {(index, tabIndex) => {
          const account = accounts[index]!
          const expired = account.status === 'expired'
          return (
            <button
              type="button"
              key={account.id}
              tabIndex={tabIndex}
              data-media-account={account.platform}
              className="focus-ring flex w-full min-w-0 items-center gap-3 rounded-lg px-3 text-left text-ui disabled:opacity-50"
              style={{ height: ACCOUNT_ROW_HEIGHT * scale }}
              disabled={busy}
              aria-haspopup="dialog"
              onClick={() => onOpen(account.id)}
            >
              <AccountMark account={account} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium" title={account.label}>
                    {account.label}
                  </span>
                  {account.favorite && (
                    <span
                      className="shrink-0 text-(--warning)"
                      aria-label={t('favorites')}
                      role="img"
                    >
                      <Icon icon={StarIcon} size={14} />
                    </span>
                  )}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-small text-muted-foreground">
                  <PlatformIcon platform={account.platform} />
                  <span className="truncate">{t(account.platform)}</span>
                </span>
              </span>
              <span
                className={
                  expired ? 'text-small text-(--warning)' : 'text-small text-muted-foreground'
                }
              >
                {expired ? t('expired') : t('connected')}
              </span>
              <span className="text-muted-foreground">
                <Icon icon={MoreHorizontalIcon} />
              </span>
            </button>
          )
        }}
      </VirtualRows>
    </div>
  )
}

function AccountDetails({
  account,
  close,
  media,
  remove,
}: {
  account: ListedAccount
  close: () => void
  media: ReturnType<typeof useMedia>
  remove: () => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const expired = account.status === 'expired'
  const action = 'focus-ring flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-ui'
  return (
    <Dialog
      protected
      surface="confirm"
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent showCloseButton className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('details')}</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-3">
            <AccountMark account={account} />
            <span className="min-w-0">
              <span className="block truncate font-medium text-foreground" title={account.label}>
                {account.label}
              </span>
              <span className="flex items-center gap-1.5 text-small">
                <PlatformIcon platform={account.platform} />
                {t(account.platform)} · {expired ? t('expired') : t('connected')}
              </span>
            </span>
          </DialogDescription>
        </DialogHeader>
        <div className="relative isolate" ref={actionGlide}>
          {!expired && (
            <button
              type="button"
              className={action}
              disabled={media.busy}
              onClick={() => {
                close()
                void media.run((api) => api.openAccount(account.id))
              }}
            >
              <Icon icon={LinkSquare01Icon} />
              {t('open')}
            </button>
          )}
          <button
            type="button"
            className={action}
            disabled={media.busy}
            onClick={() => {
              close()
              void media.login({ kind: 'reconnect', accountId: account.id })
            }}
          >
            <Icon icon={RefreshIcon} />
            {t('reconnect')}
          </button>
          <button
            type="button"
            className={action}
            disabled={media.busy}
            onClick={() => {
              close()
              void media.run((api) => api.setFavorite(account.id, !account.favorite))
            }}
          >
            <Icon icon={StarIcon} />
            {t(account.favorite ? 'unfavorite' : 'favorite')}
          </button>
          <button
            type="button"
            className={action + ' text-destructive'}
            disabled={media.busy}
            onClick={() => {
              close()
              remove()
            }}
          >
            <Icon icon={Delete02Icon} />
            {t('remove')}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export function MediaAccounts() {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const { t: settings } = useTranslation('settings')
  const media = useMedia()
  const [query, setQuery] = useState('')
  const [platform, setPlatform] = useState<PlatformFilter>('all')
  const [filter, setFilter] = useState<AccountFilter>('all')
  const [details, setDetails] = useState<string | null>(null)
  const [removing, setRemoving] = useState<ListedAccount | null>(null)
  if (media.failed)
    return (
      <EmptyCard
        title={t('loadError')}
        action={
          <Button size="sm" variant="outline" onClick={media.retry}>
            {t('retry')}
          </Button>
        }
      />
    )
  if (!media.data) return <Skeleton className="h-20 w-full" aria-label={t('loading')} />
  const { accounts } = media.data
  const focused = accounts.find((a) => a.id === details)
  const search = normalize(query)
  const matches = (p: MediaPlatform, input: string) =>
    normalize([t(p), p, t(`aliases.${p}`)].join(' ')).includes(normalize(input))
  const counts = Map.groupBy(accounts, (a) => a.platform)
  const scoped = platform === 'all' ? accounts : (counts.get(platform) ?? [])
  const expired = scoped.filter((a) => a.status === 'expired').length
  const visible = scoped
    .filter(
      (a) =>
        (filter === 'all' || (filter === 'favorites' ? a.favorite : a.status === 'expired')) &&
        (!search || normalize(a.label).includes(search) || matches(a.platform, search)),
    )
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite))
  const choose = (next: PlatformFilter) => {
    setPlatform(next)
    setQuery('')
    setFilter('all')
  }
  const options = [
    {
      value: 'all' as const,
      label: t('allPlatforms'),
      icon: <Icon icon={UserMultipleIcon} />,
      count: accounts.length,
    },
    ...MEDIA_ACCOUNT_PLATFORMS.map((p) => ({
      value: p,
      label: t(p),
      icon: <PlatformIcon platform={p} />,
      count: counts.get(p)?.length ?? 0,
    })),
  ]
  const add = (p: MediaPlatform) =>
    void media.login({ kind: 'add', platform: p }, () => choose(platform === 'all' ? 'all' : p))
  const addButton =
    platform === 'all' ? (
      <AddAccount busy={media.busy} counts={counts} matches={matches} onAdd={add} />
    ) : (
      <Button disabled={media.busy} onClick={() => add(platform)}>
        <Icon icon={Add01Icon} />
        {t('add')}
      </Button>
    )
  const status = media.message && (
    <p className="text-ui text-muted-foreground" role="status">
      {media.message}
    </p>
  )
  if (!accounts.length)
    return (
      <div className="k-media-accounts">
        <Empty className="rounded-xl border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Icon icon={UserMultipleIcon} size={22} />
            </EmptyMedia>
            <EmptyTitle>{t('firstAccount')}</EmptyTitle>
            <EmptyDescription>{t('firstHint')}</EmptyDescription>
          </EmptyHeader>
          <AddAccount busy={media.busy} counts={counts} matches={matches} onAdd={add} />
          {status}
        </Empty>
      </div>
    )
  return (
    <div className="k-media-accounts @container flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <FindField
          className="min-w-0 flex-1"
          label={t('searchAccounts')}
          clearLabel={settings('page.clearSearch')}
          value={query}
          onChange={setQuery}
          deferComposing
        />
        {addButton}
      </div>
      {status}
      <div className="flex min-w-0 gap-4">
        <nav
          aria-label={t('filterPlatform')}
          className="relative isolate hidden w-44 shrink-0 flex-col gap-1 @lg:flex"
          ref={platformGlide}
        >
          {options.map((o) => (
            <button
              type="button"
              className="focus-ring flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-ui aria-pressed:bg-control-on-tint aria-pressed:text-(--control-on)"
              key={o.value}
              aria-pressed={o.value === platform}
              onClick={() => choose(o.value)}
            >
              {o.icon}
              <span className="min-w-0 flex-1 text-balance wrap-anywhere">{o.label}</span>
              <span className="text-small text-muted-foreground tabular-nums">{o.count}</span>
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="@lg:hidden">
              <SettingSelect<PlatformFilter>
                label={t('filterPlatform')}
                value={platform}
                onChange={choose}
                align="start"
                options={options.map((o) => ({ ...o, label: o.label + ' · ' + o.count }))}
              />
            </div>
            <Segmented<AccountFilter>
              label={t('filterStatus')}
              value={filter}
              options={[
                { value: 'all', label: t('allAccounts') },
                { value: 'favorites', label: t('favorites') },
                { value: 'needsLogin', label: t('needsLogin') + (expired ? ' ' + expired : '') },
              ]}
              onChange={setFilter}
            />
            <span className="hidden text-small text-muted-foreground tabular-nums @lg:inline">
              {t('accountCount', { amount: visible.length })}
            </span>
          </div>
          {visible.length ? (
            <AccountList
              key={JSON.stringify([platform, filter, search])}
              accounts={visible}
              busy={media.busy}
              onOpen={setDetails}
            />
          ) : (
            <Empty className="rounded-xl border border-border">
              <EmptyDescription>
                {t(
                  search
                    ? 'noAccounts'
                    : !scoped.length
                      ? 'noConnected'
                      : filter === 'favorites'
                        ? 'noFavorites'
                        : 'noneExpired',
                )}
              </EmptyDescription>
              {(search || filter !== 'all') && (
                <Button size="sm" variant="outline" onClick={() => choose(platform)}>
                  {t('resetFilters')}
                </Button>
              )}
            </Empty>
          )}
        </div>
      </div>
      {focused && (
        <AccountDetails
          account={focused}
          close={() => setDetails(null)}
          media={media}
          remove={() => setRemoving(focused)}
        />
      )}
      <AlertDialog
        protected
        surface="confirm"
        open={!!removing}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('removeTitle', { name: removing?.label })}</AlertDialogTitle>
            <AlertDialogDescription>{t('removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={media.busy}
              onClick={() => {
                if (removing) void media.run((api) => api.remove(removing.id))
                setRemoving(null)
              }}
            >
              {t('remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
