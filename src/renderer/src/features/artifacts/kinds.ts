import {
  BrowserIcon,
  File01Icon,
  GridTableIcon,
  HierarchySquare02Icon,
  News01Icon,
  PaintBoardIcon,
  Presentation01Icon,
} from '@hugeicons/core-free-icons'
import { ARTICLE_CHANNELS } from '@shared/article'
import type { ArtifactSummary } from '@shared/artifacts'
import { i18n } from '@renderer/lib/i18n'
import type { MenuItem } from '@renderer/components/affect/app-shell'
import type { ArtifactKind } from './model'

/** Each kind's icon on the Artifacts page: its tabs, menus and the kinds to ask for. */
export const KIND_ICON: Record<ArtifactKind, NonNullable<MenuItem['icon']>> = {
  document: File01Icon,
  slides: Presentation01Icon,
  sheet: GridTableIcon,
  diagram: HierarchySquare02Icon,
  article: News01Icon,
  web: BrowserIcon,
  canvas: PaintBoardIcon,
}

/** A short count for narrow rows, and the actual channel names where there is room. */
export function articleLabel(summary?: ArtifactSummary | null, detail = false): string | undefined {
  if (summary?.type !== 'article') return
  const title = i18n.t('artifacts:page.kinds.article')
  const channels = summary.articleChannels
  if (!channels) return title
  const previews = detail
    ? channels.map((name) => i18n.t(`artifacts:article.${name}`)).join(' · ') ||
      i18n.t('artifacts:article.none')
    : i18n.t('artifacts:article.count', { ready: channels.length, total: ARTICLE_CHANNELS.length })
  return `${title} · ${previews}`
}
