import {
  BrowserIcon,
  File01Icon,
  Film01Icon,
  GridTableIcon,
  HierarchySquare02Icon,
  News01Icon,
  PaintBoardIcon,
  Presentation01Icon,
} from '@hugeicons/core-free-icons'
import type { ArtifactSummary } from '@shared/artifacts'
import { i18n } from '@renderer/lib/i18n'
import { ARTIFACT_KINDS, type ArtifactKind } from '@shared/artifact-types'
import type { IconSvgElement } from '@hugeicons/react'
import type { TFunction } from 'i18next'
import type { OutlineKind } from './place-outline'

type KindUI = {
  [Kind in ArtifactKind]: {
    icon: IconSvgElement
    widePanel: boolean
    contents: 'outline.short' | 'deck.slides' | 'sheet.sheets' | 'sheet.files' | 'pages.title'
    outline: Kind extends OutlineKind ? Kind : null
  }
}

/** Renderer-only choices shared by the library, search, side panel and links in replies. */
export const KIND_UI = {
  document: { icon: File01Icon, widePanel: false, contents: 'outline.short', outline: 'document' },
  slides: { icon: Presentation01Icon, widePanel: true, contents: 'deck.slides', outline: 'slides' },
  sheet: { icon: GridTableIcon, widePanel: true, contents: 'sheet.sheets', outline: null },
  diagram: {
    icon: HierarchySquare02Icon,
    widePanel: true,
    contents: 'pages.title',
    outline: 'diagram',
  },
  video: { icon: Film01Icon, widePanel: true, contents: 'pages.title', outline: null },
  article: { icon: News01Icon, widePanel: false, contents: 'outline.short', outline: 'article' },
  web: { icon: BrowserIcon, widePanel: true, contents: 'sheet.files', outline: null },
  canvas: { icon: PaintBoardIcon, widePanel: true, contents: 'pages.title', outline: 'canvas' },
} as const satisfies KindUI

export const KIND_ICON = Object.fromEntries(
  ARTIFACT_KINDS.map((kind) => [kind, KIND_UI[kind].icon]),
) as Record<ArtifactKind, IconSvgElement>

export function contentsTitle(kind: ArtifactKind, t: TFunction<['artifacts', 'common']>): string {
  return t(KIND_UI[kind].contents)
}

/** A short count for narrow rows, and the actual channel names where there is room. */
export function articleLabel(summary?: ArtifactSummary | null, detail = false): string | undefined {
  if (summary?.type !== 'article') return
  const title = i18n.t('artifacts:page.kinds.article')
  const channels = summary.articleChannels
  if (!channels) return title
  if (!channels.length) return title
  const previews =
    detail || channels.length === 1
      ? channels.map((name) => i18n.t(`artifacts:article.${name}`)).join(' · ')
      : i18n.t('artifacts:article.count', { ready: channels.length })
  return `${title} · ${previews}`
}
