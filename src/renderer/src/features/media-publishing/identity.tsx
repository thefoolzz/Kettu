import bilibili from '@renderer/assets/media/bilibili.png'
import douyin from '@renderer/assets/media/douyin.png'
import kuaishou from '@renderer/assets/media/kuaishou.png'
import wechat from '@renderer/assets/media/wechat.png'
import wechatChannels from '@renderer/assets/media/wechat-channels.png'
import xiaohongshu from '@renderer/assets/media/xiaohongshu.png'
import { Avatar, AvatarFallback, AvatarImage } from '@renderer/components/ui/avatar'
import { cn } from '@renderer/lib/utils'
import type { MediaAccount, MediaPlatform } from '@shared/media-publishing'

// Bundled site icons from the platforms' public pages, so rendering an account stays offline.
const icons = {
  wechat, // https://mp.weixin.qq.com/
  xiaohongshu, // https://www.xiaohongshu.com/
  douyin, // https://creator.douyin.com/
  kuaishou, // https://cp.kuaishou.com/
  bilibili, // https://www.bilibili.com/favicon.ico
  wechat_channels: wechatChannels, // https://channels.weixin.qq.com/login.html
} satisfies Record<MediaPlatform, string>

const colors = {
  wechat: 'text-(--success)',
  xiaohongshu: 'text-(--brand-xiaohongshu)',
  douyin: 'text-foreground',
  kuaishou: 'text-(--brand-kuaishou)',
  bilibili: 'text-(--brand-bilibili)',
  wechat_channels: 'text-(--brand-wechat-channels)',
}

export function PlatformIcon({ platform }: { platform: MediaPlatform }) {
  return (
    <img
      src={icons[platform]}
      alt=""
      draggable={false}
      className="size-4 shrink-0 rounded-sm object-contain"
    />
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
