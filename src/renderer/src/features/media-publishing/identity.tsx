import { BookOpen01Icon, TiktokIcon, WechatIcon } from '@hugeicons/core-free-icons'
import { Icon } from '@renderer/components/affect/app-shell'
import { Avatar, AvatarFallback, AvatarImage } from '@renderer/components/ui/avatar'
import { cn } from '@renderer/lib/utils'
import type { ArticleChannelName } from '@shared/article'
import type { MediaAccount } from '@shared/media-publishing'

const icons = { wechat: WechatIcon, xiaohongshu: BookOpen01Icon, douyin: TiktokIcon }
const colors = {
  wechat: 'text-(--success)',
  xiaohongshu: 'text-(--brand-xiaohongshu)',
  douyin: 'text-foreground',
}

export function PlatformIcon({ platform }: { platform: ArticleChannelName }) {
  return (
    <span className={'inline-flex shrink-0 ' + colors[platform]}>
      <Icon icon={icons[platform]} size={16} stroke={1.9} />
    </span>
  )
}

export function AccountMark({ account }: { account: MediaAccount }) {
  return (
    <Avatar aria-hidden size="sm">
      {account.avatar && <AvatarImage src={account.avatar} alt="" draggable={false} />}
      <AvatarFallback className={cn('bg-subtle font-semibold', colors[account.platform])}>
        {Array.from(account.name)[0]}
      </AvatarFallback>
    </Avatar>
  )
}
