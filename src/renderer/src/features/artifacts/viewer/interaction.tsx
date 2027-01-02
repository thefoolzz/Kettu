import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { exitCompareMode, returnToLatestVersion } from '@shared/artifact-compare'
import { isPending } from '@shared/artifact-comments'
import { toast } from '@renderer/components/ui/toast'
import { useNarrowWindow, usePhoneWindow } from '@renderer/features/shell/narrow'
import { isMod } from '@renderer/lib/platform'
import { sendErrorMessage } from '@renderer/lib/send-once'
import { setViewerState, viewerStateOf, type ViewerMode } from '@renderer/stores/artifact-viewer'
import { useSessionsStore } from '@renderer/stores/sessions'
import { getUnsavedGuardSnapshot } from '@renderer/stores/unsaved-guard'
import { guardViewChange, openSessionWithArtifact, useViewStore } from '@renderer/stores/view'
import type { ModeKey } from '@shared/artifact-runtime/page-messages'
import { isEditable, modeKey } from '../keys'
import { guardArtifactLeave } from '../unsaved'
import { openArtifactInChat } from '../send-targets'
import { HeldCard } from '../edit-panel'
import type { RightContent } from '../viewer-shell'
import { tierOf } from '../viewer-shell-context'
import type { ViewerSource, ViewerSheets } from './source'
import type { CommentThread } from '@shared/artifact-comments'
import type { ViewerDiscussion } from './discussion'
import type { ViewerFollow } from '../viewer-follow'
import type { ViewerEditor } from './editing'
import type { ViewerAgents } from './agents'

export type ViewerInteraction = ReturnType<typeof useViewerInteraction>

function useRightCard(
  source: ViewerSource,
  sheets: ViewerSheets,
  { writers, followSession }: ViewerFollow,
  tools: ViewerDiscussion['tools'],
) {
  const {
    id,
    mode,
    state,
    type,
    pictureBoard,
    artifact: { shown },
  } = source
  const { deckSlide, diagram } = sheets
  // Edit on a slide an agent is writing: the card says it is locked with Follow, until closed.
  // Documents allow editing any other section freely and show the unified held toast on held sections.
  const [heldClosed, setHeldClosed] = useState<string | null>(null)
  const heldSlideWriter =
    type === 'slides'
      ? writers.find(
          (w) =>
            (w.pieces ?? []).some((p) => p.kind === 'slide' && p.number === deckSlide) ||
            (w.writing?.place?.kind === 'slide' && w.writing.place.number === deckSlide),
        )
      : undefined
  const heldShown = mode === 'edit' && !!heldSlideWriter && heldClosed !== heldSlideWriter.sessionId
  const heldRight: RightContent | null =
    heldShown && heldSlideWriter
      ? {
          key: `held:${heldSlideWriter.sessionId}`,
          body: (
            <HeldCard
              heldBy={{
                sessionId: heldSlideWriter.sessionId,
                piece: 'slide',
                agent: {
                  name: heldSlideWriter.name,
                  id: heldSlideWriter.agentId,
                  hostId: heldSlideWriter.hostId,
                },
              }}
              onFollow={followSession}
              onOpenSession={(sessionId) => {
                const session = useSessionsStore.getState().byId[sessionId]
                if (session) openSessionWithArtifact(session.id, session.projectPath, id)
              }}
            />
          ),
          onClose: () => setHeldClosed(heldSlideWriter.sessionId),
        }
      : null
  const right: RightContent | null =
    tools.right ??
    heldRight ??
    (state.right === 'tweaks' && shown?.doc && !pictureBoard
      ? { key: 'tweaks', body: null, onClose: () => setViewerState(id, { right: null }) }
      : (state.right === 'mermaid' || state.right === 'props') && type === 'diagram' && diagram
        ? { key: state.right, body: null, onClose: () => setViewerState(id, { right: null }) }
        : null)
  const rightKey = right?.key ?? null

  // Read when called, from a key, a card close button, or the Outline opening in its place.
  const rightNow = useRef(right)
  useLayoutEffect(() => {
    rightNow.current = right
  })
  const closeRight = useCallback(
    (after?: () => void) => {
      const key = rightNow.current?.key ?? null
      if (key === null) {
        after?.()
        return
      }
      const finish = () => {
        if (rightNow.current?.key === key) rightNow.current.onClose()
        after?.()
      }
      if (key === 'tweaks' || key.startsWith('props:')) {
        guardArtifactLeave(id, finish)
      } else {
        finish()
      }
    },
    [id],
  )
  const shellRight: RightContent | null = right ? { ...right, onClose: () => closeRight() } : null

  return { rightKey, closeRight, shellRight }
}

/** Shell buttons, page key messages and keyboard shortcuts share the same mode guard. */
export function useViewerInteraction({
  source,
  chatSession,
  sheets,
  follow,
  tools,
  editor,
  frame,
  threads,
}: {
  source: ViewerSource
  chatSession: ViewerAgents['chatSession']
  sheets: ViewerSheets
  follow: ViewerFollow
  tools: ViewerDiscussion['tools']
  editor: ViewerEditor['editor']
  frame: RefObject<HTMLDivElement | null>
  threads: readonly CommentThread[] | null
}) {
  const { id, where, inLibrary, kind, type, latest, mode, modes, state, panel } = source
  const { summary } = source.artifact
  const { followingNow, stopFollow } = follow
  const { rightKey, closeRight, shellRight } = useRightCard(source, sheets, follow, tools)
  const narrow = useNarrowWindow()
  const phone = usePhoneWindow()
  const setMode = useCallback(
    (next: ViewerMode) => {
      if (!modes.includes(next)) return false
      if (kind === 'video' && inLibrary && next === 'edit') {
        if (!summary) return false
        guardViewChange(() => {
          void openArtifactInChat(summary, chatSession)
            .then((targetPanel) => {
              if (targetPanel)
                setViewerState(id, {
                  mode: 'edit',
                  right: null,
                  focusVideo: { panel: targetPanel, target: 'editor' },
                })
            })
            .catch((error: unknown) =>
              toast(sendErrorMessage(error), undefined, { tone: 'warning' }),
            )
        })
        return true
      }
      tools.leftComment(next)
      const roomy = tierOf(frame.current?.querySelector('.avs')?.clientWidth ?? 0) === 'wide'
      setViewerState(id, (s) => ({
        mode: next,
        // Comment opens the comments where both fit, and leaving it puts them away.
        right:
          next === 'comment'
            ? roomy
              ? 'comments'
              : s.right
            : s.right === 'comments'
              ? null
              : s.right,
      }))
      return true
    },
    [frame, id, tools, modes, kind, inLibrary, summary, chatSession],
  )
  const toggleHistory = () =>
    setViewerState(id, (s) =>
      s.right === 'history'
        ? { right: null, ...returnToLatestVersion() }
        : { right: 'history', ...exitCompareMode() },
    )

  const toggleComments = () =>
    setViewerState(id, (s) => ({ right: s.right === 'comments' ? null : 'comments' }))

  const maximized = panel?.maximized ?? false

  // In View the page owns its keys, but a sheet's has none; in Comment and Edit it passes V, C and
  // E on.
  const pageModes = useMemo(
    () =>
      mode === 'view' && kind !== 'sheet' && kind !== 'article' && kind !== 'video'
        ? null
        : (key: ModeKey) => void setMode(key === 'v' ? 'view' : key === 'c' ? 'comment' : 'edit'),
    [mode, kind, setMode],
  )

  // Esc goes back one layer at a time: the pick, the opened frame or the selection, the right
  // card, Comment, then the expanded panel. It never closes the side panel or leaves the viewer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || isEditable(event.target)) return
      if (getUnsavedGuardSnapshot().pending !== null) return
      const root = frame.current
      const active = document.activeElement
      const mine =
        !!root &&
        (root.contains(active) || (where === 'main' && (!active || active === document.body)))
      if (!mine) return
      const key = modeKey(event)
      if (key) {
        if (type === 'diagram' && mode === 'edit' && key === 'view') return
        if (setMode(key)) event.preventDefault()
        return
      }
      // Mod+Enter opens the comment-batch send popover when unsent drafts exist.
      if (
        event.key === 'Enter' &&
        isMod(event) &&
        !event.altKey &&
        latest &&
        !tools.hasOpenPopover &&
        (threads ?? []).some(isPending)
      ) {
        event.preventDefault()
        tools.openSendPopover()
        return
      }
      // N / Shift+N steps through open comments (or the active review round).
      if (
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'n' &&
        (mode === 'comment' || state.right === 'comments' || tools.hasOpenPopover) &&
        (threads ?? []).some((th) => th.resolvedAt === null)
      ) {
        event.preventDefault()
        tools.stepThread(event.shiftKey ? -1 : 1)
        return
      }
      // Enter types the picked element's text in place.
      const pickedSelection = editor?.get().picked?.selection
      if (
        event.key === 'Enter' &&
        mode === 'edit' &&
        editor &&
        pickedSelection?.textOnly &&
        !pickedSelection.scriptedText
      ) {
        event.preventDefault()
        editor.textEdit(true)
        return
      }
      if (event.key !== 'Escape') return
      const now = viewerStateOf(id)
      if (tools.escape()) {
        // A popover closed.
      } else if (editor?.escape()) {
        // The pick let go of.
      } else if (followingNow) stopFollow()
      else if (now.opened !== null) setViewerState(id, { opened: null })
      else if (now.selection.length > 0) setViewerState(id, { selection: [] })
      else if (rightKey) closeRight()
      else if (mode === 'comment') setMode('view')
      else if (panel && maximized && !phone && !narrow)
        useViewStore.setState({ sidePaneMaximized: false })
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    editor,
    frame,
    setMode,
    id,
    followingNow,
    stopFollow,
    rightKey,
    closeRight,
    panel,
    maximized,
    narrow,
    phone,
    where,
    tools,
    mode,
    type,
    latest,
    state.right,
    threads,
  ])

  return { right: shellRight, pageModes, setMode, toggleHistory, toggleComments }
}
