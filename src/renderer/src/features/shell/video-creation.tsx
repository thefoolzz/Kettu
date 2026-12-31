import { useTranslation } from 'react-i18next'
import { Film01Icon, SidebarRightIcon } from '@hugeicons/core-free-icons'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { cn } from '@renderer/lib/utils'
import { PaneIcon, PaneSpinner, PanelButton } from './panel-button'
import { SHEET_HEAD } from './sheet'
import type { PendingVideo } from './use-video-creation'

export function VideoCreation({ title, dismiss }: PendingVideo) {
  const { t } = useTranslation(['artifacts', 'common'])
  return (
    <>
      <div className={cn('kp-head kp-head--tabs app-region-drag', SHEET_HEAD)}>
        <div className="kp-head__main gap-2 px-2">
          <PaneIcon icon={Film01Icon} />
          <span className="truncate text-sm">{title}</span>
        </div>
        <PanelButton
          label={t('common:pane.collapse')}
          onClick={dismiss}
          className="app-region-no-drag"
        >
          <PaneIcon icon={SidebarRightIcon} size={16} />
        </PanelButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-4 overflow-hidden p-4">
        <Skeleton className="aspect-video max-h-2/3 w-full rounded-card" />
        <div className="text-muted flex items-center justify-center gap-2 text-sm" role="status">
          <PaneSpinner />
          {t('video.preparing')}
        </div>
      </div>
    </>
  )
}
