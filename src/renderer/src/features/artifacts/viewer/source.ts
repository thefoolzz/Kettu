import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isPictureBoard } from '@shared/picture-board'
import { exitCompareMode } from '@shared/artifact-compare'
import { hintArtifactHost } from '@renderer/lib/host'
import { hostOfPath } from '@renderer/lib/host-paths'
import { ownTab } from '@renderer/lib/window-role'
import { setViewerState, useViewerState, type ViewerMode } from '@renderer/stores/artifact-viewer'
import { useDeckSlide } from '@renderer/stores/artifact-deck'
import { isNewSessionPanel, newSessionPanelHost, MAIN_ARTIFACT_PANEL } from '@renderer/stores/view'
import { useArtifactHostConnected, useArtifactHostName } from '../artifact-host'
import { resolveWebPageFile } from '../change-walk'
import { CanvasControls, useCanvasState } from '../canvas-controls'
import { useArticle } from '../use-article'
import type { DocOutline } from '../document-sheet'
import { useWorkbook } from '../use-workbook'
import type { BookPlaces } from '../workbook-sheet'
import { artifactKind } from '../model'
import { availableModes, modesOf } from '../viewer-modes'
import { useArtifactTitle } from '../unsaved'
import { useArtifact, useArtifactStates, useListsRead } from '../use-artifact'
import { registerMountedArtifact } from '../comment-stash'
import { useDeck } from '../use-deck'
import { useDiagram } from '../use-diagram'
import { useEditedDiagram } from '../use-edited-diagram'
import { staticCanvas, useCanvasDoc } from '../use-canvas-doc'

/** Where the viewer shows: the main area, or a session's side panel beside its thread. */
export type ViewerPlace =
  | { where: 'main'; id: string; history?: boolean }
  | { where: 'panel'; id: string; panel: string; projectPath: string | null; maximized: boolean }

export type ViewerSource = ReturnType<typeof useViewerSource>

/** The version on screen can differ from both the head and the version picked in history. */
export function useViewerSource(place: ViewerPlace) {
  const { id } = place
  const panel = place.where === 'panel' ? place : null
  // A session's panel hints the host it runs on when the artifact's owner is not yet known.
  const onHost = panel
    ? panel.projectPath !== null
      ? hostOfPath(panel.projectPath)
      : isNewSessionPanel(panel.panel)
        ? newSessionPanelHost(panel.panel)
        : null
    : null
  hintArtifactHost(id, onHost)

  const opened = useRef(place.where === 'main' && place.history === true)
  useEffect(() => {
    if (opened.current) setViewerState(id, { right: 'history', ...exitCompareMode() })
    opened.current = false
  }, [id])

  const state = useViewerState(
    id,
    useShallow((s) => ({
      mode: s.mode,
      left: s.left,
      right: s.right,
      version: s.version,
      compare: s.compare,
      page: s.page,
      opened: s.opened,
      file: s.file,
      selection: s.selection,
      articleCovers: s.articleCovers,
    })),
  )
  const picked = state.version
  // Transient in-place before-version preview toggled inside a changed comment thread popover.
  const [reviewBefore, setReviewBefore] = useState<{ id: string; version: number } | null>(null)
  const reviewBeforeVersion = reviewBefore?.id === id ? reviewBefore.version : null
  const onPreviewBefore = useCallback(
    (version: number | null) => setReviewBefore(version === null ? null : { id, version }),
    [id],
  )
  useEffect(() => registerMountedArtifact(id), [id])
  const [since] = useState(() => performance.now())
  const artifact = useArtifact(id, reviewBeforeVersion ?? picked, state.right === 'history')
  const listsRead = useListsRead(id)

  const { summary, shown, url, head } = artifact
  const states = useArtifactStates(artifact, listsRead)
  // Offline: the computer the artifact is kept on, another host or this one's agent host.
  const offline = !useArtifactHostConnected(id)
  const hostName = useArtifactHostName(id)
  const earlier = picked !== null && head !== null && picked < head ? picked : null
  const title = summary?.title ?? shown?.title ?? ''
  useArtifactTitle(id, title)
  const kind = summary ? artifactKind(summary) : null
  // The shell knows the kind before the version has loaded. Start readers only for a shown version.
  const type = shown ? (summary?.type ?? null) : null
  const webPage = !!shown && !shown.canvas && !type
  const pageFile = webPage && shown ? resolveWebPageFile(state.file, shown.paths) : undefined
  // A version just written counts as the latest while it loads, so editing goes on across it.
  const latest = !!shown && earlier === null && !states.inTrash && !states.gone
  const atHead = latest && reviewBeforeVersion === null
  const viewerPanel = panel?.panel ?? MAIN_ARTIFACT_PANEL
  const pictureBoard = useMemo(
    () => !!shown?.doc && !!shown.sums && isPictureBoard(shown.doc, shown.sums),
    [shown],
  )
  // Comment and Edit act on the latest version only; elsewhere the viewer only shows. Edit pauses
  // while the computer is away, and comes back on its own when it returns.
  const supportedModes = modesOf(kind, pictureBoard)
  const modes = useMemo(
    () => availableModes(supportedModes, atHead, offline),
    [supportedModes, atHead, offline],
  )
  // A library preview opens the video editor beside its chat. A detached tab edits in place.
  const inLibrary = !panel && !ownTab()
  const requested = kind === 'video' && inLibrary ? 'view' : state.mode
  const mode: ViewerMode = modes.includes(requested)
    ? requested
    : offline && requested === 'edit' && modes.includes('comment')
      ? 'comment'
      : 'view'
  // Deleted while it shows, it stays on screen, dimmed, until it is restored or left.
  const showing = !!(url && shown) && !states.error && !artifact.stopped

  const opening = !showing && !states.error && !artifact.stopped
  return {
    id,
    where: place.where,
    inLibrary,
    panel,
    viewerPanel,
    onHost,
    since,
    state,
    artifact,
    states,
    title,
    kind,
    type,
    webPage,
    pageFile,
    pictureBoard,
    offline,
    hostName,
    earlier,
    latest,
    atHead,
    reviewBeforeVersion,
    onPreviewBefore,
    supportedModes,
    modes,
    mode,
    showing,
    opening,
  }
}

export type ViewerSheets = ReturnType<typeof useViewerSheets>

/** Keep the outline used for navigation and the contents shown in the editor on the same read. */
export function useViewerSheets({ id, type, artifact, state, mode, modes, atHead }: ViewerSource) {
  const { shown } = artifact
  const version = shown?.version ?? null
  const article = useArticle(id, type === 'article' ? version : null, artifact.reloads)
  const book = useWorkbook(id, type === 'sheet' ? version : null)
  const [bookPlaces, setBookPlaces] = useState<BookPlaces | null>(null)
  const deck = useDeck(id, type === 'slides' ? version : null)
  const deckSlide = useDeckSlide(id)
  const diagram = useDiagram(id, type === 'diagram' ? version : null)
  const edited = useEditedDiagram(
    id,
    diagram ?? null,
    state.page,
    type === 'diagram' && modes.includes('edit'),
  )
  const addDiagramPage = type === 'diagram' && mode === 'edit' ? edited.addPage : null
  const [outline, setOutline] = useState<{ id: string; of: DocOutline | null } | null>(null)
  const onOutline = useCallback((of: DocOutline | null) => setOutline({ id, of }), [id])
  const docOutline = outline?.id === id ? outline.of : null
  const controls = useMemo(() => new CanvasControls(), [])
  const canvasState = useCanvasState(controls)
  // A canvas document: the latest is edited live on the host, an earlier one only shown.
  const docShown = shown?.doc ?? null
  const legacyCanvas = !!shown?.canvas && !docShown
  const liveCanvas = useCanvasDoc(id, atHead && (!!docShown || legacyCanvas))
  const shownCanvas = useMemo(
    () => (atHead || !docShown ? liveCanvas : staticCanvas(docShown)),
    [atHead, docShown, liveCanvas],
  )

  return {
    article,
    book,
    bookPlaces,
    setBookPlaces,
    deck,
    deckSlide,
    diagram,
    edited,
    addDiagramPage,
    docOutline,
    onOutline,
    controls,
    canvasState,
    liveCanvas,
    shownCanvas,
    legacyCanvas,
  }
}
