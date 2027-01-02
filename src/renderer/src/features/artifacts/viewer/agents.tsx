import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ARTIFACT_ENTRY } from '@shared/artifact-files'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { NO_SESSION } from '@shared/artifacts'
import { AgentMark } from '@renderer/components/agents/agent-mark'
import { toast } from '@renderer/components/ui/toast'
import { artifactHost } from '@renderer/lib/host'
import { sendErrorMessage } from '@renderer/lib/send-once'
import { hostOfPath } from '@renderer/lib/host-paths'
import { agentName } from '@renderer/stores/agents'
import { useSessionsStore } from '@renderer/stores/sessions'
import type { CanvasStates } from '../canvas-editor'
import { AgentFollowLayer } from '../agent-follow'
import type { AgentFollow } from '../agent-follow-model'
import { canvasWriterMarks, documentWriterMarks } from '../writer-marks'
import { handOffPageErrors, handOffRepair } from '../page-error-handoff'
import { openedBeside } from '../own-window'
import type { SheetAgent } from '../page-sheet'
import { useDocByline } from '../use-doc-byline'
import {
  buildDeckWriting,
  buildDocWriting,
  useDocHeldAttempt,
  type ViewerFollow,
} from '../viewer-follow'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerComments, ViewerDiscussion } from './discussion'

export type ViewerAgents = ReturnType<typeof useViewerAgents>

/** Resolve the target session once for Ask and repair. A side panel uses its own session. */
export function useViewerAgents(
  source: ViewerSource,
  sheets: ViewerSheets,
  follow: ViewerFollow,
  threads: ViewerComments['threads'],
  ask: ViewerDiscussion['askWhole'],
) {
  const { t } = useTranslation(['artifacts', 'common'])
  const { id, artifact, title, latest, showing, panel, offline, hostName, type } = source
  const { summary, shown, versions } = artifact
  const {
    shownCanvas: { doc },
    docOutline,
  } = sheets
  const {
    writers,
    writer,
    followedAgent,
    followSession,
    stopFollow,
    followTarget,
    writing,
    followingTarget,
    agentSight,
    onAgentSight,
    reveal,
  } = follow
  // Chat opens the session writing it, or the one that wrote it last, with it beside the thread.
  const sessionId =
    artifact.presence?.sessions.find((s) => s.editing)?.sessionId ??
    (summary && summary.sessionId !== NO_SESSION ? summary.sessionId : null)
  const chatSession = useSessionsStore((s) => (sessionId ? (s.byId[sessionId] ?? null) : null))

  // A web page asks, and hands its errors to, the session it sits beside, or else the chat's.
  const besideSession = useSessionsStore((s) => s.byId[openedBeside(panel)?.panel ?? ''] ?? null)
  const target = besideSession ?? chatSession
  const sheetAgent = useMemo<SheetAgent | null>(() => {
    if (!target || !summary || !shown) return null
    const hostId = hostOfPath(target.projectPath)
    return {
      name: agentName(target.agentId, hostId),
      mark: <AgentMark agent={target.agentId} size={14} hostId={hostId} />,
      ask: () => ask(),
      fixErrors: (pages) =>
        handOffPageErrors({
          artifact: { id, title, version: shown.version, project: summary.project },
          pages,
          session: target.id,
        }),
    }
  }, [target, summary, shown, id, title, ask])
  const targetName = target ? agentName(target.agentId, hostOfPath(target.projectPath)) : ''
  const repair = useCallback(
    (file: string | null, reason: string) => {
      if (!summary || !shown) return
      void handOffRepair({
        artifact: { id, title, version: shown.version, project: summary.project },
        file,
        reason,
        session: target?.id ?? null,
      })
        .then((sent) => {
          if (sent) toast(t('viewer.repairSent', { agent: targetName }))
        })
        .catch((error: unknown) => toast(sendErrorMessage(error), undefined, { tone: 'warning' }))
    },
    [summary, shown, id, title, target, targetName, t],
  )
  const followAgentId = followTarget?.agentId ?? null
  const followHost = followTarget?.hostId ?? null
  const followMark = useMemo(
    () =>
      followAgentId ? (
        <AgentMark agent={followAgentId} size={13} hostId={followHost} mono dot={null} />
      ) : null,
    [followAgentId, followHost],
  )
  const writerAgentId = writer?.agentId ?? null
  const writerHost = writer?.hostId ?? null
  const writerMark = useMemo(
    () =>
      writerAgentId ? (
        <AgentMark agent={writerAgentId} size={13} hostId={writerHost} mono dot={null} />
      ) : null,
    [writerAgentId, writerHost],
  )
  const writerSession = followTarget?.sessionId ?? writer?.sessionId ?? null
  const agentFollow = useMemo((): AgentFollow | null => {
    if (!followTarget || !writing || !latest || !followMark) return null
    return {
      writing,
      agentId: followTarget.agentId,
      hostId: followTarget.hostId,
      name: followTarget.name,
      mark: followMark,
      following: followingTarget,
      reveal,
      onSight: onAgentSight,
      onMoved: stopFollow,
    }
  }, [followTarget, writing, latest, followMark, followingTarget, reveal, onAgentSight, stopFollow])
  const followLayer =
    showing && latest ? (
      <AgentFollowLayer
        following={!!followedAgent}
        chip={
          agentFollow && writing?.live && writerSession
            ? {
                name: agentFollow.name,
                mark: agentFollow.mark,
                place: agentSight.label,
                sight: agentSight.sight,
                onFollow: () => followSession(writerSession),
              }
            : null
        }
      />
    ) : null
  // What a document or a deck marks while an agent writes it; a piece of another kind holds all.
  const writerName = writer && latest ? writer.name : null
  const writerPieces = writer?.pieces ?? null
  const docByline = useDocByline(
    type === 'document' && shown ? shown.version : null,
    summary ?? null,
    versions,
    artifactHost(id),
  )
  const writerAgent = writer?.agentId ?? null
  // Who wrote a version, as a changed cell's card names it.
  const bookWriterOf = useCallback(
    (version: number) => {
      const author = versions?.find((v) => v.version === version)?.author
      const session = author ? useSessionsStore.getState().byId[author] : null
      if (!session) return null
      const hostId = hostOfPath(session.projectPath)
      return {
        name: agentName(session.agentId, hostId),
        mark: <AgentMark agent={session.agentId} size={12} hostId={hostId} />,
      }
    },
    [versions],
  )
  const docWriting = useMemo(
    () => buildDocWriting(writerName, writerPieces, writing, writerAgent, t),
    [writerName, writerPieces, writing, writerAgent, t],
  )
  const deckWriting = useMemo(
    () => buildDeckWriting(writerName, writerPieces, writing),
    [writerName, writerPieces, writing],
  )
  const waitingFor = offline
    ? hostName
      ? t('viewer.offline.waiting', { host: hostName })
      : t('viewer.offline.waitingLocal')
    : null

  const hasDoc = !!shown?.doc
  const wholePath =
    type === 'video'
      ? CONTENT_ENTRIES.video
      : type === 'article'
        ? CONTENT_ENTRIES.article
        : ARTIFACT_ENTRY
  const askWhole = useCallback(() => ask(wholePath), [ask, wholePath])
  // Asking is the last tool of every kind; a kind asks about what is selected in it, else the whole.
  // Its computer gone, its record goes too, and the button stays to say so.
  const askOff = offline
    ? hostName
      ? t('ask.offline', { host: hostName })
      : t('ask.offlineLocal')
    : summary
      ? null
      : t('ask.opening')
  const dockAsk = latest ? { agent: targetName || null, off: askOff, onAsk: askWhole } : null
  const docWriterMarks = useMemo(() => {
    return documentWriterMarks(writers, latest)
  }, [writers, latest])
  const onDocHeldAttempt = useDocHeldAttempt({ latest, writers, docOutline, followSession })
  const canvasStates = useMemo<CanvasStates | null>(() => {
    if (!hasDoc) return null
    return {
      ...canvasWriterMarks(writers, latest, doc, threads),
      onFollowSession: (sid) => followSession(sid),
      waitingFor,
      ask:
        target && summary
          ? {
              agent: targetName,
              mark: (
                <AgentMark
                  agent={target.agentId}
                  size={14}
                  hostId={hostOfPath(target.projectPath)}
                />
              ),
              whole: askWhole,
              repair,
            }
          : null,
    }
  }, [
    hasDoc,
    writers,
    latest,
    threads,
    doc,
    followSession,
    waitingFor,
    target,
    summary,
    targetName,
    askWhole,
    repair,
  ])

  const rewrite = latest && !askOff ? (prompt: string) => ask(wholePath, prompt) : null
  return {
    chatSession,
    targetName,
    targetSession: target?.id,
    sheetAgent,
    dockAsk,
    askOff,
    rewrite,
    agentFollow,
    followLayer,
    writerMark,
    writerName,
    docByline,
    bookWriterOf,
    docWriting,
    deckWriting,
    docWriterMarks,
    onDocHeldAttempt,
    canvasStates,
  }
}
