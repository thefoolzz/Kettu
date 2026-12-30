import {
  BookOpen01Icon,
  Clock01Icon,
  File02Icon,
  Image01Icon,
  RefreshIcon,
  SentIcon,
} from '@hugeicons/core-free-icons'
import { artifactHost } from '@renderer/lib/host'
import { isArticleChannel, type ArticleChannelName } from '@shared/article'
import { isPublishingPlatform } from '@shared/media-publishing'
import type { MenuItem } from '@renderer/components/affect/app-shell'
import { i18n } from '@renderer/lib/i18n'
import { setViewerState, type ViewerState } from '@renderer/stores/artifact-viewer'

export interface ArticleActions {
  id: string
  channels: ArticleChannelName[]
  state: Pick<ViewerState, 'opened' | 'selection' | 'articleCovers' | 'mode'>
  latest: boolean
  rewrite: ((prompt: string) => void) | null
}

export function articlePreview(
  channels: ArticleChannelName[],
  opened: string | null,
  selected?: string,
) {
  if (opened === 'base') return null
  if (isArticleChannel(opened) && channels.includes(opened)) return opened
  return isArticleChannel(selected) && channels.includes(selected)
    ? selected
    : (channels[0] ?? null)
}

export function articleActions(
  { id, channels, state, rewrite, latest }: ArticleActions,
  narrow: boolean,
) {
  const { opened, articleCovers } = state
  const channel = articlePreview(channels, opened, state.selection[0])
  const toggle =
    channel && state.mode !== 'comment'
      ? {
          label: i18n.t(articleCovers ? 'artifacts:article.body' : 'artifacts:article.cover'),
          icon: articleCovers ? BookOpen01Icon : Image01Icon,
          onSelect: () => setViewerState(id, { articleCovers: !articleCovers }),
        }
      : null
  const items: MenuItem[] = []
  if (channel && !narrow) {
    items.push({
      label: i18n.t('artifacts:article.base'),
      icon: File02Icon,
      onSelect: () => setViewerState(id, { opened: 'base' }),
    })
  }
  if (channel && (opened || narrow) && rewrite && !articleCovers) {
    items.push({
      label: i18n.t('artifacts:article.regenerate', {
        channel: i18n.t(`artifacts:article.${channel}`),
      }),
      icon: RefreshIcon,
      onSelect: () => rewrite(i18n.t('artifacts:article.prompt', { channel })),
    })
  }
  const canPublish = channels.some(isPublishingPlatform)
  const publish =
    latest && state.mode === 'view' && window.kettu.publishing && !artifactHost(id)
      ? {
          id,
          channels,
          label: i18n.t(canPublish ? 'artifacts:publishing.title' : 'artifacts:publishing.history'),
          icon: canPublish ? SentIcon : Clock01Icon,
        }
      : null
  return { toggle, items, publish }
}
