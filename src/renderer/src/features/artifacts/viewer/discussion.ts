import { useMemo, useState, type RefObject } from 'react'
import { useStableCallback } from '@renderer/features/session/composer/use-stable-callback'
import { isPending } from '@shared/artifact-comments'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { viewerToolContent } from '../comment-surface-context'
import { useComments } from '../use-comments'
import { useArtifactAgentWork, useCommentBatches } from '../use-agent-work'
import { invokeCanvasRevealHandler } from '../comment-stash'
import { useViewerTools, type ToolContent } from '../viewer-tools'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerNavigation } from './navigation'
import type { ViewerFollow } from '../viewer-follow'
import type { ViewerEditor } from './editing'

export type ViewerComments = ReturnType<typeof useViewerComments>
export type ViewerDiscussion = ReturnType<typeof useViewerDiscussion>

export function useViewerComments({ id, artifact, states, mode, state }: ViewerSource) {
  const commentBatches = useCommentBatches(id)
  const { threads, error: commentsError } = useComments(id)
  const agentWork = useArtifactAgentWork(
    artifact.presence,
    threads,
    commentBatches,
    states.inTrash || states.gone,
  )
  const commentsShown =
    state.right === 'comments' ||
    mode === 'comment' ||
    !!agentWork.runningBatch ||
    !!agentWork.pausedQueue ||
    !!agentWork.reviewBatch

  const openThreads = threads?.filter((thread) => thread.resolvedAt === null) ?? []
  return { threads, commentsError, commentBatches, agentWork, commentsShown, openThreads }
}

/** A sheet owns its inline pins. The surrounding tools own the thread and review state. */
export function useViewerDiscussion({
  source,
  sheets,
  navigation,
  editing: { editor, editing },
  comments,
  followSession,
  area,
  frame,
}: {
  source: ViewerSource
  sheets: ViewerSheets
  navigation: ViewerNavigation
  editing: ViewerEditor
  comments: ViewerComments
  followSession: ViewerFollow['followSession']
  area: RefObject<HTMLDivElement | null>
  frame: RefObject<HTMLDivElement | null>
}) {
  const {
    id,
    title,
    artifact,
    type,
    viewerPanel,
    panel,
    latest,
    states,
    earlier,
    mode,
    state,
    modes,
    reviewBeforeVersion,
    onPreviewBefore,
    kind,
  } = source
  const { summary, shown, head, versions, versionsError } = artifact
  const {
    shownCanvas: { doc },
    controls,
    deck,
  } = sheets
  const { threads, commentsError, commentBatches, agentWork, commentsShown } = comments
  const [docFocus, setDocFocus] = useState<{ thread: string; seq: number } | null>(null)
  const deckSlides = deck?.slides.length ?? 0
  const content = useMemo<ToolContent>(
    () =>
      viewerToolContent({
        id,
        doc,
        shown: shown ?? null,
        panel: viewerPanel,
        editor,
        focusLegacy: (index) => controls.commands?.focus(index),
        revealCanvasThread: (thread) => invokeCanvasRevealHandler(id, thread),
        type,
        latest,
        commentsShown,
        deckSlides,
        focusInline: (thread) => setDocFocus((was) => ({ thread, seq: (was?.seq ?? 0) + 1 })),
      }),
    [id, doc, shown, viewerPanel, editor, controls, type, latest, commentsShown, deckSlides],
  )
  const tools = useViewerTools({
    id,
    title,
    summary: summary ?? null,
    shown: shown ?? null,
    head,
    latest,
    editable: states.inTrash || states.gone ? 'deleted' : earlier !== null ? 'earlier' : 'yes',
    mode,
    right: state.right,
    picked: state.version,
    editor,
    editing,
    threads,
    batches: commentBatches,
    agentWork,
    commentsError,
    versions,
    versionsError,
    reviewBeforeVersion,
    onPreviewBefore,
    onEnterCommentMode: modes.includes('comment')
      ? () => setViewerState(id, { mode: 'comment', right: 'comments' })
      : undefined,
    walk: navigation.walk,
    onStep: navigation.step,
    presence: artifact.presence ?? null,
    doc,
    page: state.page,
    opened: state.opened,
    controls,
    beside: panel?.projectPath ? { panel: panel.panel, projectPath: panel.projectPath } : null,
    content,
    area,
    root: frame,
    onFollowSession: followSession,
  })
  const dockAfter = useMemo(
    () =>
      latest && !states.inTrash && !states.gone
        ? {
            mode,
            kind,
            hasDrafts: (threads ?? []).some(isPending),
            control: tools.sendControl,
          }
        : null,
    [latest, states.inTrash, states.gone, mode, kind, threads, tools.sendControl],
  )

  const inline = {
    threads,
    shown: latest && commentsShown,
    draft: tools.docDraft,
    thread: tools.docThread,
  }
  // Long-lived frame and sheet actions must use the latest selection and draft.
  const askFrames = useStableCallback(tools.askFrames)
  const askWhole = useStableCallback(tools.askWhole)
  const askAnchor = useStableCallback(tools.askAnchor)
  return { tools, docFocus, inline, dockAfter, askFrames, askWhole, askAnchor }
}
