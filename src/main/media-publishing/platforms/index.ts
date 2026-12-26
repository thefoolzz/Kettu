import type { ArticleChannelName } from '@shared/article'
import type { AdapterFor } from './adapter'
import { douyin } from './douyin'
import { wechat } from './wechat'
import { xiaohongshu } from './xiaohongshu'

export const adapters = { wechat, xiaohongshu, douyin } satisfies {
  [P in ArticleChannelName]: AdapterFor<P>
}
