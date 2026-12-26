import { useState } from 'react'
import { Add01Icon, MoreHorizontalIcon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { ARTICLE_CHANNELS } from '@shared/article'
import type { MediaAccount } from '@shared/media-publishing'
import { Icon } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/ui/button'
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { AccountMark, PlatformIcon } from '@renderer/features/media-publishing/identity'
import { useMedia } from '@renderer/features/media-publishing/use-media'
import { EmptyRow, RowFrame, RowGroup, Thing } from './rows'

export function MediaAccounts() {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const media = useMedia()
  const [removing, setRemoving] = useState<MediaAccount | null>(null)
  if (media.failed)
    return (
      <EmptyRow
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
  return (
    <div className="k-groups k-media-accounts">
      {media.message && (
        <p role="status" className="text-ui text-muted-foreground">
          {media.message}
        </p>
      )}
      {ARTICLE_CHANNELS.map((platform) => {
        const rows = accounts.filter((a) => a.platform === platform)
        const label = t(platform)
        const add = () => void media.login({ kind: 'add', platform })
        return (
          <section key={platform}>
            <header className="ui-sg-head ui-ss-head">
              <h2 className="flex items-center gap-2">
                <PlatformIcon platform={platform} />
                {label}
              </h2>
              {rows.length > 0 && (
                <span className="k-head-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-(--control-on)"
                    aria-label={t('addFor', { platform: label })}
                    disabled={media.busy}
                    onClick={add}
                  >
                    <Icon icon={Add01Icon} size={15} />
                    {t('add')}
                  </Button>
                </span>
              )}
            </header>
            <RowGroup label={label}>
              {!rows.length && (
                <EmptyRow
                  title={t(`empty.${platform}`)}
                  action={
                    <Button variant="outline" size="sm" disabled={media.busy} onClick={add}>
                      {t('login', { platform: label })}
                    </Button>
                  }
                />
              )}
              {rows.map((account) => (
                <RowFrame
                  key={account.id}
                  text={
                    <Thing
                      mark={<AccountMark account={account} />}
                      name={
                        <span className="k-name" title={account.name}>
                          {account.name}
                        </span>
                      }
                    />
                  }
                >
                  {account.status === 'expired' ? (
                    <>
                      <span className="text-hint text-(--warning)">{t('expired')}</span>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={media.busy}
                        onClick={() =>
                          void media.login({ kind: 'reconnect', accountId: account.id })
                        }
                      >
                        {t('reconnect')}
                      </Button>
                    </>
                  ) : (
                    <span className="text-hint text-muted-foreground">{t('connected')}</span>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          disabled={media.busy}
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('more', { name: account.name })}
                        />
                      }
                    >
                      <Icon icon={MoreHorizontalIcon} size={16} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() => void media.run((api) => api.openAccount(account.id))}
                      >
                        {t('open')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() =>
                          void media.login({ kind: 'reconnect', accountId: account.id })
                        }
                      >
                        {t('reconnect')}
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onClick={() => setRemoving(account)}>
                        {t('remove')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </RowFrame>
              ))}
            </RowGroup>
          </section>
        )
      })}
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
            <AlertDialogTitle>{t('removeTitle', { name: removing?.name })}</AlertDialogTitle>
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
