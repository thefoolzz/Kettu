import { useState } from 'react'
import { Add01Icon, ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import type { ArticleChannelName } from '@shared/article'
import type { MediaAccount } from '@shared/media-publishing'
import { Icon } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { rowGlide } from '@renderer/lib/row-glide'
import { AccountMark } from './identity'

const glide = rowGlide('button', '[aria-pressed=true]')

export function AccountPicker({
  platform,
  accounts,
  picked,
  busy,
  locked,
  onAdd,
  onPick,
}: {
  platform: ArticleChannelName
  accounts: MediaAccount[]
  picked: MediaAccount[]
  busy: boolean
  locked: (accountId: string) => boolean
  onAdd: () => void
  onPick: (account: MediaAccount) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const [open, setOpen] = useState(false)
  const add = t('addFor', { platform: t(platform) })
  if (!accounts.length) {
    return (
      <Button
        className="k-pub-target"
        variant="outline"
        size="sm"
        aria-label={add}
        disabled={busy}
        onClick={onAdd}
      >
        <Icon icon={Add01Icon} size={14} />
        {t('add')}
      </Button>
    )
  }
  const label =
    picked.length > 1 ? t('selected', { amount: picked.length }) : (picked[0]?.name ?? t('select'))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" />}
        className="k-pub-target"
        data-picked={picked.length || undefined}
        disabled={busy}
        title={picked.map((account) => account.name).join(', ') || undefined}
        aria-label={t('target', { platform: t(platform) }) + ' · ' + label}
      >
        {!!picked.length && (
          <span className="flex shrink-0 -space-x-1.5">
            {picked.slice(0, 2).map((account) => (
              <AccountMark key={account.id} account={account} />
            ))}
          </span>
        )}
        <span className="truncate">{label}</span>
        <Icon icon={ArrowDown01Icon} size={14} />
      </PopoverTrigger>
      <PopoverContent align="end" className="max-w-[90vw] gap-1 p-1.5">
        <div ref={glide} className="relative isolate min-h-0 max-h-[45vh] overflow-auto">
          {accounts.map((account) => {
            const selected = picked.some((a) => a.id === account.id)
            const blocked = locked(account.id)
            const expired = account.status === 'expired'
            return (
              <button
                type="button"
                key={account.id}
                aria-pressed={selected}
                disabled={busy}
                className="focus-ring flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-ui aria-pressed:bg-(--control-on-tint)"
                onClick={() => {
                  if (blocked || expired || accounts.length === 1) setOpen(false)
                  onPick(account)
                }}
              >
                <AccountMark account={account} />
                <span className="min-w-0 flex-1 truncate font-medium" title={account.name}>
                  {account.name}
                </span>
                {blocked ? (
                  <span className="text-hint text-muted-foreground">{t('historyLocked')}</span>
                ) : expired ? (
                  <span className="text-hint text-(--warning)">{t('reconnect')}</span>
                ) : (
                  selected && <Icon icon={Tick02Icon} size={16} />
                )}
              </button>
            )
          })}
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="justify-start text-(--control-on)"
          disabled={busy}
          onClick={() => {
            setOpen(false)
            onAdd()
          }}
        >
          <Icon icon={Add01Icon} size={14} />
          {add}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
