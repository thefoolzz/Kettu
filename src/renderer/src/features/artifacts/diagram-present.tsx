import { diagramSheets } from './presentation/sheets'
import { useMemo } from 'react'
import { useDark } from '@renderer/hooks/use-dark'
import { PagePicture } from '@renderer/viewers/diagram/page-drawing'
import { PresentStage, type PresentSheet } from './present-stage'
import { drawingOf, type ReadDiagram } from './use-diagram'

/** Presenting a diagram page by page, on the stage a deck and a canvas present on. */
export function DiagramPresent({
  read,
  title,
  start,
  onExit,
}: {
  read: ReadDiagram
  title: string
  start: string
  onExit: (last: string) => void
}) {
  const { pages } = read.diagram
  const sheets = useMemo(() => diagramSheets(pages), [pages])
  // The stage is dark whatever the theme is; the page keeps the theme it is read in.
  const dark = useDark()
  const picture = (sheet: PresentSheet) => {
    const page = pages.find(({ id }) => id === sheet.key)
    return page ? (
      <div className="k-dgm-slide" data-theme={dark ? 'dark' : 'light'}>
        <PagePicture drawing={drawingOf(page)} title={page.name} margin={48} most={1.5} />
      </div>
    ) : null
  }
  return (
    <PresentStage
      title={title}
      sheets={sheets}
      start={start}
      onExit={onExit}
      renderSheet={picture}
      renderThumb={picture}
    />
  )
}
