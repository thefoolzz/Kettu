import type { MediaPlatform, PublishingPlatform } from '@shared/media-publishing'
import type { AccountAdapter, AdapterFor } from './adapter'
import { bilibili } from './bilibili'
import { douyin } from './douyin'
import { kuaishou } from './kuaishou'
import { wechat } from './wechat'
import { wechatChannels } from './wechat-channels'
import { xiaohongshu } from './xiaohongshu'

export const adapters = { wechat, xiaohongshu, douyin } satisfies {
  [P in PublishingPlatform]: AdapterFor<P>
}

export const accountAdapters: Record<MediaPlatform, AccountAdapter> = {
  ...adapters,
  kuaishou,
  bilibili,
  wechat_channels: wechatChannels,
}
