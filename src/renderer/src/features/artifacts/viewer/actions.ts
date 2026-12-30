import { useMemo, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { usePresentation } from '../presentation/use-presentation'
import { canvasPageName } from '../use-artifact'
import { useDocActions } from '../use-doc-actions'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerDiscussion } from './discussion'

export type ViewerActions = ReturnType<typeof useViewerActions>

export function useViewerActions(
  source: ViewerSource,
  sheets: ViewerSheets,
  area: RefObject<HTMLDivElement | null>,
  askFrames: ViewerDiscussion['askFrames'],
) {
  const { t } = useTranslation('artifacts')
  const {
    id,
    title,
    state,
    showing,
    states,
    type,
    atHead,
    pageFile,
    artifact: { shown, url },
  } = source
  const {
    controls,
    canvasState,
    deck,
    deckSlide,
    diagram,
    edited,
    shownCanvas: { doc },
  } = sheets
  const pageName = useMemo(
    () => (shown?.canvas ? canvasPageName(shown, (number) => t('canvas.page', { number })) : null),
    [shown, t],
  )
  const {
    present,
    from: presentFrom,
    player,
  } = usePresentation({
    id,
    url,
    shown,
    title,
    pageName,
    controls,
    state,
    canvasState,
    showing: showing && !states.gone,
    latest: atHead,
    deck: type === 'slides' && deck?.version === shown?.version ? deck : null,
    deckSlide,
    diagram: type === 'diagram' && diagram?.version === shown?.version ? edited.diagram : null,
    diagramPageId: edited.pageId,
    doc: shown?.doc ? doc : null,
  })

  const { canvasActions, legacyActions, downloadWebPage } = useDocActions({
    id,
    title,
    shown,
    latest: atHead,
    pageName,
    pageFile,
    area,
    present: presentFrom,
    askFrames,
  })
  return { present, presentFrom, player, canvasActions, legacyActions, downloadWebPage, pageName }
}
