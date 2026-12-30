import { useCallback, useEffect, useMemo, useState } from 'react'
import { DOCUMENT_ENTRY } from '@shared/artifact-document-anchors'
import { ARTIFACT_ENTRY } from '@shared/artifact-files'
import { headingSlug } from '@shared/artifact-links'
import {
  exitCompareMode,
  resolveArtifactCompareView,
  returnToLatestVersion,
  shouldClearStaleCompare,
  toggleCompareMode,
} from '@shared/artifact-compare'
import type { ArtifactPosition } from '@shared/artifact-positions'
import type { ArtifactScrollTarget } from '@shared/artifact-scroll'
import { useChanges } from '@renderer/features/session/entries/artifact-changes'
import {
  hasSavedArtifactScroll,
  savedCamera,
  setViewerState,
} from '@renderer/stores/artifact-viewer'
import { artifactPageShown, useViewStore } from '@renderer/stores/view'
import { useArtifactWalk } from '@renderer/stores/artifact-walk'
import { useChangeWalk } from '../use-change-walk'
import { landingPlace, normalizeWebPageFile, type PlaceAsk, type SheetWalk } from '../change-walk'
import { keepPosition } from '../positions'
import { changeCount } from '../change-words'
import type { ViewerSource, ViewerSheets } from './source'
import type { CommentBatch } from '@shared/artifact-comments'

/** A finished comment batch spans all its writes. Otherwise compare the unseen changes or last write. */
function useComparison(
  source: ViewerSource,
  deckSlide: number,
  commentBatches: readonly CommentBatch[],
) {
  const { id, state, webPage, earlier, latest, type, artifact } = source
  const { versions, head, shown } = artifact
  const picked = state.version
  const isDeck = type === 'slides'
  const lastWrite = versions?.[0] ?? null
  const agentWrite =
    lastWrite && lastWrite.author !== null && lastWrite.version > 1 && lastWrite.version === head
      ? { before: lastWrite.version - 1, after: lastWrite.version }
      : null
  const latestBatch = commentBatches[0] ?? null
  const batchCompare =
    latestBatch &&
    (latestBatch.status === 'completed' || latestBatch.status === 'stopped') &&
    latestBatch.afterVersion !== null &&
    latestBatch.afterVersion === head &&
    latestBatch.beforeVersion < latestBatch.afterVersion
      ? { before: latestBatch.beforeVersion, after: latestBatch.afterVersion }
      : null
  const walkRange = useArtifactWalk((s) => s.ranges[id] ?? null)
  const compareRange =
    batchCompare ??
    (walkRange && walkRange.to === head
      ? { before: walkRange.from, after: walkRange.to }
      : agentWrite)
  const pageChanges = useChanges(
    id,
    compareRange?.before ?? null,
    compareRange?.after ?? null,
    (webPage || isDeck || !!shown?.canvas) && compareRange !== null,
  )
  // A web page compares when the agent changed it at all, a deck when it changed the slide shown.
  const pageCompare =
    compareRange && pageChanges && changeCount(pageChanges).count > 0
      ? webPage ||
        (isDeck &&
          pageChanges.kind === 'slides' &&
          pageChanges.slides.some((s) => s.number === deckSlide))
        ? compareRange
        : null
      : null
  const compareView = resolveArtifactCompareView({
    compare: state.compare,
    pageCompare,
    earlier,
    head,
    hasShown: !!shown,
    isDeck,
    deckSlide,
  })
  const comparing = compareView.comparing
  // Turning to another slide leaves slide comparison and returns to latest; stale compare state
  // (for example after a newer version arrives) clears without discarding the viewed version.
  useEffect(() => {
    if (compareView.resettingComparedSlide) {
      setViewerState(id, returnToLatestVersion())
      return
    }
    if (shouldClearStaleCompare(state.compare, head, picked)) {
      setViewerState(id, exitCompareMode())
    }
  }, [id, compareView.resettingComparedSlide, state.compare, head, picked])
  const compareBefore = compareRange?.before ?? null
  const compareAfter = compareRange?.after ?? null
  const compare = useMemo(
    () =>
      latest && compareBefore !== null && compareAfter !== null
        ? { before: compareBefore, after: compareAfter }
        : null,
    [latest, compareBefore, compareAfter],
  )

  const pageSwitch =
    pageCompare && compareView.showCompareSwitch
      ? {
          from: pageCompare.before,
          to: pageCompare.after,
          showingBefore: comparing,
          onChange: (before: boolean) =>
            setViewerState(id, toggleCompareMode(before, pageCompare, isDeck ? deckSlide : null)),
        }
      : null
  return {
    pageSwitch,
    compare,
    pageChanges,
    comparing,
    showEarlierBanner: compareView.showEarlierBanner,
  }
}

function scrollTarget({
  viewerPanel: panel,
  id: artifactId,
  artifact: { shown },
  state,
  type,
  pageFile,
}: ViewerSource): ArtifactScrollTarget | null {
  if (!shown) return null
  const at = { panel, artifactId, version: shown.version }
  if (type === 'document') return { ...at, page: DOCUMENT_ENTRY }
  if (pageFile !== undefined) return { ...at, page: pageFile }
  if (shown.doc && state.opened) return { ...at, page: 'frame:' + state.opened }
  if (
    !shown.canvas &&
    type &&
    type !== 'slides' &&
    type !== 'sheet' &&
    type !== 'diagram' &&
    type !== 'article'
  )
    return { ...at, page: ARTIFACT_ENTRY }
  return null
}

export type ViewerNavigation = ReturnType<typeof useViewerNavigation>

export function useViewerNavigation(
  source: ViewerSource,
  sheets: ViewerSheets,
  commentBatches: readonly CommentBatch[],
) {
  const { id, viewerPanel, artifact, state, states, latest, earlier, webPage, type } = source
  const { summary, shown, versions, versionsError } = artifact
  const { deck, deckSlide } = sheets
  const isDeck = type === 'slides'
  const isDocument = type === 'document'
  const comparison = useComparison(source, deckSlide, commentBatches)
  const { comparing } = comparison
  const pageAsked = useViewStore((s) => {
    const asked = s.sideArtifactPage[viewerPanel]
    return asked?.artifactId === id ? asked : null
  })

  const activeScrollTarget = scrollTarget(source)
  const hasSavedScroll = activeScrollTarget !== null && hasSavedArtifactScroll(activeScrollTarget)
  // What changed, which History walks and the dot by the version says is new, and where it lands.
  const changeWalk = useChangeWalk({
    id,
    panel: viewerPanel,
    summary: summary ?? null,
    versions,
    versionsFailed: versionsError !== null,
    history: state.right === 'history',
    ready: !!shown && (latest || comparing) && !states.error,
    positioned: pageAsked !== null,
    latest: !states.inTrash && (earlier === null || comparing),
    hasSavedScroll,
  })
  const walk = changeWalk.walk
  const doneAsk = changeWalk.done
  // A request's place as each kind finds it: a slide by its title in this version, and the start
  // of a deck or a document.
  const asked = changeWalk.ask
  const walkAsk = useMemo((): PlaceAsk | null => {
    if (!asked) return null
    if (asked.start && isDeck) return { ...asked, slide: 1 }
    if (asked.start && isDocument) return { ...asked, at: 0 }
    if (asked.slide === undefined || asked.slug === undefined) return asked
    if (deck === undefined) return null
    const slides = deck?.slides.map((s, i) => ({ number: i + 1, title: s.title })) ?? null
    const place = landingPlace(
      { kind: 'slide', number: asked.slide, slug: asked.slug },
      slides ? { slides } : null,
    )
    return place.kind === 'slide' ? { ...asked, slide: place.number } : asked
  }, [asked, isDeck, isDocument, deck])
  // A canvas's page and a web page's file are the viewer's own to show.
  const docShownNow = !!shown?.doc
  useEffect(() => {
    if (!walkAsk) return
    if (docShownNow && (walkAsk.page !== undefined || walkAsk.start)) {
      setViewerState(id, { page: walkAsk.page ?? null, opened: null, selection: [] })
    } else if (webPage && (walkAsk.file !== undefined || walkAsk.start)) {
      const file = walkAsk.start ? null : normalizeWebPageFile(walkAsk.file)
      setViewerState(id, { file })
    } else return
    doneAsk(walkAsk.seq)
  }, [walkAsk, docShownNow, webPage, id, doneAsk])
  // Marks in the contents and on the content help find what changed: until it was seen, and while
  // the history is open.
  const marking = !!walk && (walk.unseen || state.right === 'history')
  const sheetWalk = useMemo<SheetWalk | null>(
    () =>
      walk
        ? {
            from: walk.range.from,
            to: walk.range.to,
            changes: walk.changes,
            marks: walk.marks,
            marking,
          }
        : null,
    [walk, marking],
  )
  const askShown = useCallback(
    (seq: number) => {
      if (seq < 0) doneAsk(seq)
      else artifactPageShown(viewerPanel, seq)
    },
    [doneAsk, viewerPanel],
  )

  const onDocHere = useViewerPosition(source, sheets, changeWalk.landed)
  const request = changeWalk.request
  // Explicit destinations take precedence over an in-memory scroll offset.
  const positioned =
    walkAsk !== null ||
    pageAsked !== null ||
    (request !== null &&
      (request.place !== null || request.source === 'created' || request.source === 'updated'))
  return {
    comparison,
    walk,
    walkAsk,
    pageAsked,
    askShown,
    sheetWalk,
    marking,
    onDocHere,
    positioned,
    step: (direction: 1 | -1) => changeWalk.step(direction, state.opened !== null),
  }
}

function useViewerPosition(source: ViewerSource, sheets: ViewerSheets, landed: boolean) {
  const {
    id,
    state,
    artifact: { shown },
    type,
    latest,
    pageFile,
  } = source
  const {
    deck,
    deckSlide,
    edited: { pageId: diagramPageId },
    canvasState,
    shownCanvas: { doc },
  } = sheets
  const isDeck = type === 'slides'
  const isDocument = type === 'document'
  const isArticle = type === 'article'
  const docShown = shown?.doc
  // Where this device is in it, kept on its host for the next time a list opens it: a canvas page
  // with its camera or the frame open on it, a slide, a web page's file. Only once it landed, so the
  // place it shows first is never kept over the one it lands on.
  const canvasPage =
    docShown && doc
      ? ((doc.canvases.find((c) => c.id === state.page) ?? doc.canvases[0])?.id ?? null)
      : null
  const slideTitle = isDeck ? (deck?.slides[deckSlide - 1]?.title ?? null) : null
  const deckRead = !!deck
  // The document's section and paragraph on screen, as its sheet says.
  const [docHere, setDocHere] = useState<{
    id: string
    place: ArtifactPosition['place'] | null
  } | null>(null)
  const docHereKey = docHere?.id === id && docHere.place ? JSON.stringify(docHere.place) : null
  const onDocHere = useCallback(
    (place: ArtifactPosition['place'] | null) => setDocHere({ id, place }),
    [id],
  )

  const webFile = pageFile ?? null
  const here = useMemo((): ArtifactPosition['place'] | null => {
    if (!latest || !landed) return null
    if (canvasPage !== null) {
      return state.opened ? { kind: 'frame', id: state.opened } : { kind: 'page', id: canvasPage }
    }
    if (isDeck && deckRead) {
      return {
        kind: 'slide',
        number: deckSlide,
        slug: (slideTitle && headingSlug(slideTitle)) || null,
      }
    }
    if (webFile !== null) return { kind: 'file', path: webFile }
    if (diagramPageId !== null) return { kind: 'page', id: diagramPageId }
    if ((isDocument || isArticle) && docHereKey)
      return JSON.parse(docHereKey) as ArtifactPosition['place']
    return null
  }, [
    isDocument,
    isArticle,
    docHereKey,
    latest,
    landed,
    canvasPage,
    state.opened,
    isDeck,
    deckRead,
    deckSlide,
    slideTitle,
    webFile,
    diagramPageId,
  ])
  // The camera moves without a render: what it is when the place changes, zooms or the viewer
  // closes is kept.
  const zoom = canvasState.zoom
  useEffect(() => {
    if (!here) return
    const keep = (): void =>
      keepPosition(id, {
        place: here,
        camera: here.kind === 'page' ? savedCamera(id, here.id) : null,
      })
    keep()
    return keep
  }, [id, here, zoom])

  return onDocHere
}
