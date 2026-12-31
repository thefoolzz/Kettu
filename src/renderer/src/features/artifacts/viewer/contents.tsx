import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { ARTIFACT_ENTRY, isWebPageFile } from '@shared/artifact-files'
import { useNarrowWindow } from '@renderer/features/shell/narrow'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { resetTocWidth, setTocWidth, useTocWidth } from '@renderer/stores/toc-width'
import { normalizeWebPageFile } from '../change-walk'
import { useDiagramPlace } from '../diagram-place'
import type { ContentsRow } from '../contents-parts'
import { contentsTitle } from '../kinds'
import { fileWriterMarks } from '../writer-marks'
import { legacyCanvasPlace, outlinePlace, sheetPlace, slidePlace } from '../viewer-places'
import { pageChipCount } from '../page-names'
import type { BarPlace } from '../viewer-bar'
import { usePageTitles } from '../page-titles'
import type { LeftCard } from '../viewer-shell'
import { LEFT_W } from '../viewer-shell-context'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerNavigation } from './navigation'
import type { ViewerAgents } from './agents'
import type { ViewerActions } from './actions'
import type { ViewerFollow } from '../viewer-follow'
import type { ViewerComments } from './discussion'
import type { TFunction } from 'i18next'

export type ViewerContents = ReturnType<typeof useViewerContents>

function contentsCount(
  t: TFunction<['artifacts', 'common']>,
  { kind, opening, showing, type, artifact: { shown } }: ViewerSource,
  { docOutline, shownCanvas: { doc }, edited, deck, bookPlaces }: ViewerSheets,
  fileCount: number,
): string | null | undefined {
  // A missing count keeps the heading while the list's skeleton is visible.
  if (opening && kind && kind !== 'web') return null
  if (!showing || !kind || type === 'video') return undefined
  if (type === 'document' || type === 'article') {
    return docOutline ? t('outline.count', { count: docOutline.sections.length }) : undefined
  }
  if (shown?.doc) {
    return (
      doc &&
      t('pages.heading', {
        pages: t('pages.chipTotal', { count: doc.canvases.length }),
        frames: t('pages.frames', { count: doc.pages.length }),
      })
    )
  }
  if (edited.diagram) {
    return t('pages.heading', {
      pages: t('pages.chipTotal', { count: edited.pages }),
      frames: t('diagram.nodes', {
        count: edited.diagram.pages.reduce((sum, p) => sum + p.nodes.length, 0),
      }),
    })
  }
  if (type === 'slides' && deck && deck.slides.length > 0)
    return t('card.slides', { count: deck.slides.length })
  const count = type === 'sheet' ? (bookPlaces?.sheets.length ?? 0) : fileCount
  return count > 1 ? String(count) : undefined
}

/** One list feeds the file menu, the site outline and the page body. */
export function useViewerContents({
  source,
  sheets,
  follow,
  writerMark,
  pageName,
  threads,
  navigation,
}: {
  source: ViewerSource
  sheets: ViewerSheets
  follow: ViewerFollow
  writerMark: ViewerAgents['writerMark']
  pageName: ViewerActions['pageName']
  threads: ViewerComments['threads']
  navigation: ViewerNavigation
}) {
  const { t } = useTranslation(['artifacts', 'common'])
  const {
    id,
    artifact: { shown },
    kind,
    where: surface,
    type,
    showing,
    state,
    webPage,
    latest,
    pageFile,
  } = source
  const {
    deck,
    deckSlide,
    bookPlaces,
    docOutline,
    edited,
    addDiagramPage,
    controls,
    canvasState,
    shownCanvas: { doc },
  } = sheets
  const { diagram: activeDiagram, page: diagramPage } = edited
  const { writers, writer, writing } = follow
  const { walk, marking } = navigation
  const narrow = useNarrowWindow()
  const isDocument = type === 'document'
  const isArticle = type === 'article'
  const onPageFile = useCallback(
    (file: string | null) => setViewerState(id, { file: normalizeWebPageFile(file) }),
    [id],
  )
  // A website's pages, the entry first: the contents list and the bar's menu go to them.
  const htmlFiles =
    webPage && shown
      ? [...shown.paths]
          .filter(isWebPageFile)
          .sort((a, b) =>
            a === ARTIFACT_ENTRY ? -1 : b === ARTIFACT_ENTRY ? 1 : a.localeCompare(b),
          )
      : []
  const changedFiles = new Set(walk?.changes.kind === 'files' ? walk.changes.paths : [])
  const writingFile = writing?.live && writing.place?.kind === 'file' ? writing.place.path : null
  // Read for the list alone, while it can be open.
  const pageTitles = usePageTitles(
    id,
    shown?.version ?? null,
    state.left && htmlFiles.length > 1 ? htmlFiles : [],
  )
  const fileWriterBadges = fileWriterMarks(writers, latest)
  const fileRows = htmlFiles.map((file): ContentsRow => ({
    id: file,
    name: file,
    note: pageTitles.get(file) || undefined,
    changed: changedFiles.has(file),
    mark:
      marking && walk && changedFiles.has(file)
        ? t('pages.version', { version: walk.marks.get(file) ?? walk.range.to })
        : null,
    comments:
      threads?.filter((thread) => thread.resolvedAt === null && thread.anchor.path === file)
        .length ?? 0,
    writer: fileWriterBadges.get(file) ?? null,
  }))
  // The canvas page holding the frame an agent's call writes now.
  const writingFrame = writing?.live && writing.place?.kind === 'frame' ? writing.place.id : null
  const writingPage =
    (writingFrame && doc?.pages.find((p) => p.id === writingFrame)?.canvas) || null
  // Where in it the user is, whose menu goes to another place.
  const counted = (at: number, count: number) => t('sheet.changeAt', { number: at + 1, count })
  const diagramWhere = useDiagramPlace(
    id,
    activeDiagram,
    diagramPage,
    writer && writerMark ? { name: writer.name, mark: writerMark } : null,
    writing?.live && writing.place?.kind === 'node' ? writing.place.page : null,
    addDiagramPage,
  )
  let where: BarPlace | null = null
  if (showing && doc) {
    const at = Math.max(
      0,
      doc.canvases.findIndex((c) => c.id === state.page),
    )
    const current = doc.canvases[at]
    if (current) {
      const place = pageChipCount(current.name, at, doc.canvases.length)
      where = {
        key: current.id,
        name: current.name,
        sub: state.opened ? (doc.pages.find((p) => p.id === state.opened)?.name ?? null) : null,
        count:
          place.kind === 'total'
            ? t('pages.chipTotal', { count: place.count })
            : counted(at, place.count),
        label: t('pages.title'),
        items: doc.canvases.map((canvas) => ({
          label: canvas.name,
          checked: canvas.id === current.id,
          onSelect: () => setViewerState(id, { page: canvas.id, selection: [], opened: null }),
        })),
        writer:
          writer && writerMark && writingPage !== null && writingPage !== current.id
            ? { name: writer.name, mark: writerMark }
            : null,
      }
    }
  } else if (showing && diagramWhere) {
    where = diagramWhere
  } else if (showing && pageName && shown?.canvas && canvasState.focused !== null) {
    where = legacyCanvasPlace(t, canvasState.focused, shown.canvas.pages.length, pageName, controls)
  } else if (showing && (isDocument || (isArticle && (state.opened || narrow))) && docOutline) {
    where = outlinePlace(t, docOutline)
  } else if (showing && type === 'slides' && deck && deck.slides.length > 0) {
    where = slidePlace(t, id, deck, deckSlide)
  } else if (showing && type === 'sheet' && bookPlaces) {
    where = sheetPlace(t, bookPlaces)
  } else if (showing && htmlFiles.length > 1 && pageFile !== undefined) {
    const current = pageFile
    where = {
      key: current,
      name: current,
      count: counted(htmlFiles.indexOf(current), htmlFiles.length),
      label: t('sheet.files'),
      items: htmlFiles.map((file) => ({
        label: file,
        description: file === writingFile ? t('viewer.writing.row') : undefined,
        checked: file === current,
        onSelect: () => onPageFile(file),
      })),
    }
  }

  const tocWidth = useTocWidth((s) => (s.own ? s.width : LEFT_W))

  const count = contentsCount(t, source, sheets, htmlFiles.length)
  const leftCard: LeftCard | null =
    kind && count !== undefined
      ? {
          title: (
            <>
              {contentsTitle(kind, t)}
              {count && <small className="ads-count">{count}</small>}
            </>
          ),
          // A document's sections can be long, so its list can be drawn wider.
          resizable:
            (isDocument || isArticle) && surface === 'main'
              ? { width: tocWidth, onCommit: setTocWidth, onReset: resetTocWidth }
              : undefined,
          // Slides are found by their pictures, so they show where there is room; the rest is asked for.
          byDefault: kind === 'slides',
          open: state.left,
          onOpenChange: (open) => setViewerState(id, { left: open }),
        }
      : null
  return { where, leftCard, fileRows, onPageFile }
}
