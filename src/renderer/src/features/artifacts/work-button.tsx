import { useState } from 'react'
import { lazyPart } from '@renderer/components/lazy-part'
import { PartBoundary } from '@renderer/components/part-boundary'
import { CloudIcon, Share08Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { Icon } from '@renderer/components/affect/app-shell'
import { Button } from '@renderer/components/affect/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { hostScope, LOCAL_SCOPE } from '@renderer/stores/host-scope'
import type { Sharing } from '@renderer/stores/sharing'
import type { ShareProps } from './use-share'

const WorkDialog = lazyPart(() => import('./work-dialog'))

export function WorkLibraryButton({ hostId }: { hostId: string | null }) {
  const { t } = useTranslation('artifacts')
  const [open, setOpen] = useState(false)
  const sharing = (hostId === null ? LOCAL_SCOPE : hostScope(hostId)).sharing
  const account = sharing.useSharingStore((s) =>
    s.status?.kettu.works ? s.status.kettu.account?.email : null,
  )
  if (!account) return null
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setOpen(true)}
        icon={<Icon icon={CloudIcon} size={14} />}
      >
        {t('works.library')}
      </Button>
      {open && (
        <PartBoundary>
          <WorkDialog
            key={JSON.stringify([hostId, account])}
            sharing={sharing}
            onClose={() => setOpen(false)}
          />
        </PartBoundary>
      )}
    </>
  )
}

export function WorkShareButton({
  open: shown,
  onOpenChange,
  showButton,
  compact,
  sharing,
  ...artifact
}: ShareProps & {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  showButton?: boolean
  compact?: boolean
  sharing: Sharing
}) {
  const { t } = useTranslation('artifacts')
  const [local, setLocal] = useState(false)
  const open = shown ?? local
  const change = onOpenChange ?? setLocal
  const label = t('share.button')
  return (
    <span className="ui-as-anchor k-share">
      {(showButton ?? shown === undefined) && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="secondary"
                size="sm"
                aria-label={label}
                aria-expanded={open}
                data-compact={compact || undefined}
                icon={<Icon icon={Share08Icon} size={14} />}
                onClick={() => change(true)}
              />
            }
          >
            {compact ? null : label}
          </TooltipTrigger>
          <TooltipContent>{t('works.title')}</TooltipContent>
        </Tooltip>
      )}
      {open && (
        <PartBoundary>
          <WorkDialog sharing={sharing} onClose={() => change(false)} artifact={artifact} />
        </PartBoundary>
      )}
    </span>
  )
}
