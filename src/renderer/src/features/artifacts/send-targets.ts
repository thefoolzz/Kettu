// Where comments and a request about a selection go: one session of those that wrote the
// artifact, the one writing it first, or a new one; and sending to it as one user message.

import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import type { SessionSummary } from '@shared/agent-host'
import type { ArtifactSummary, VersionSummary } from '@shared/artifacts'
import type { CommentBatchMessage } from '@shared/artifact-comments'
import type { UserContent } from '@shared/thread'
import { emitAppEvent } from '@renderer/app/events'
import {
  artifactReference,
  attachArtifactToDraft,
  hydrateDraftArtifactAttachments,
  type AttachedArtifact,
} from '@renderer/features/session/composer/artifact-attachments'
import {
  flushDraft,
  newSessionDraftId,
  readDraft,
  writeDraft,
} from '@renderer/features/session/composer/drafts'
import { sendSessionMessage } from '@renderer/features/session/send-with-switch'
import { skipNextNewSessionAutoFocus } from '@renderer/features/session/new-session-focus'
import { newSessionPaneDraft } from '@renderer/features/split/new-session-project'
import { focusedPane } from '@renderer/features/split/layout'
import { basename } from '@renderer/lib/format'
import { botKey } from '@renderer/lib/host'
import { hostOfPath, hostPath } from '@renderer/lib/host-paths'
import { useArtifactsStore } from '@renderer/stores/artifacts'
import { useBotsStore } from '@renderer/stores/bots'
import {
  activeProjects,
  findProjectForPath,
  projectOwnsPath,
  useProjectsStore,
} from '@renderer/stores/projects'
import { isScratchFolder, sessionArchived, useSessionsStore } from '@renderer/stores/sessions'
import {
  closeArtifact,
  openArtifactTab,
  openNewSession,
  openSessionWithArtifact,
  panelOf,
  useViewStore,
} from '@renderer/stores/view'
import type { Presence } from './use-artifact'

/** A new session, in place of one that wrote the artifact. */
export const NEW_SESSION = 'new'

export interface SendTargets {
  /** The sessions offered, the default first. */
  sessions: SessionSummary[]
  /** The sessions whose running turn writes the artifact now. */
  writing: ReadonlySet<string>
  /** The session beside the artifact, which the menu calls this session. */
  beside: string | null
}

/**
 * The sessions to send to: the one beside the artifact, then those writing it now, then those that
 * wrote it, the latest first. A session archived or gone is left out.
 */
export function useSendTargets(input: {
  versions: readonly VersionSummary[] | null
  presence: Presence | null | undefined
  lastWriter: string | null
  beside: string | null
}): SendTargets {
  const { versions, presence, lastWriter, beside } = input
  const writing = useMemo(
    () => new Set(presence?.sessions.filter((s) => s.editing).map((s) => s.sessionId) ?? []),
    [presence],
  )
  const order = useMemo(() => {
    const ids: string[] = []
    const add = (id: string | null | undefined) => {
      if (id && !ids.includes(id)) ids.push(id)
    }
    add(beside)
    for (const id of writing) add(id)
    for (const v of versions ?? []) add(v.author)
    add(lastWriter)
    return ids
  }, [beside, writing, versions, lastWriter])
  const sessions = useSessionsStore(
    useShallow((s) =>
      order
        .map((id) => s.byId[id])
        .filter((session): session is SessionSummary => !!session && session.archivedAt === null),
    ),
  )
  return useMemo(() => ({ sessions, writing, beside }), [sessions, writing, beside])
}

/** The Bot whose own space the folder is, `bots/<id>/workspace` in its host's data; null for none. */
function botOfFolder(folder: string): string | null {
  const id = /[\\/]bots[\\/]([^\\/]+)[\\/]workspace$/.exec(hostPath(folder))?.[1]
  if (!id) return null
  const key = botKey(hostOfPath(folder), id)
  return key in useBotsStore.getState().byId ? key : null
}

function isNoProjectFolder(folder: string): boolean {
  return (
    !!useArtifactsStore.getState().list?.some((a) => a.scratch && a.project === folder) ||
    isScratchFolder(useSessionsStore.getState().byId, folder)
  )
}

/**
 * A session only reaches the artifacts of its own folder. Use its Bot or scratch folder,
 * or list the project again if archived or removed.
 */
async function newSessionForFolder(folder: string, scratch = isNoProjectFolder(folder)) {
  const botId = botOfFolder(folder)
  let draftKey: string
  let open: () => void
  if (botId) {
    draftKey = newSessionDraftId({ botId })
    open = () => openNewSession(null, null, false, undefined, { botId })
  } else if (scratch) {
    const hostId = hostOfPath(folder)
    draftKey = newSessionDraftId({ noProject: true, hostId, scratchFolder: folder })
    open = () => openNewSession(null, null, true, hostId, { scratchFolder: folder })
  } else {
    let path = folder
    if (!findProjectForPath(activeProjects(useProjectsStore.getState().projects), folder)) {
      const project = await useProjectsStore.getState().add(folder)
      if (!projectOwnsPath(project, folder)) path = project.path
    }
    draftKey = newSessionPaneDraft(
      { kind: 'new', agentId: null, projectPath: path, noProject: false },
      null,
      useProjectsStore.getState().projects,
    )
    open = () => openNewSession(path, null)
  }
  return { draftKey, open }
}

async function draftInNewSession(folder: string, fill: (draft: string) => void): Promise<void> {
  const { draftKey, open } = await newSessionForFolder(folder)
  fill(draftKey)
  open()
  emitAppEvent({ kind: 'draft-written', draft: draftKey })
}

function attachToDraft(draft: string, artifact: AttachedArtifact) {
  // A draft not opened yet may have attachments saved, which attaching would replace.
  hydrateDraftArtifactAttachments(draft)
  attachArtifactToDraft(draft, artifact)
}

/** Opens New session where the artifact is, with the artifact attached to its message. */
export function editInNewSession(folder: string, artifact: AttachedArtifact): Promise<void> {
  return draftInNewSession(folder, (draft) => attachToDraft(draft, artifact))
}

/** Move a library preview into a persistent tab beside its conversation. */
export async function openArtifactInChat(
  artifact: ArtifactSummary,
  session: SessionSummary | null,
  attachment?: AttachedArtifact,
): Promise<string | null> {
  const target =
    session &&
    session.origin !== 'bot_main' &&
    session.origin !== 'subagent' &&
    !sessionArchived(useSessionsStore.getState().byId, session.id)
      ? { session }
      : await newSessionForFolder(artifact.project, artifact.scratch)
  const { main } = useViewStore.getState()
  if (main.kind !== 'artifact' || main.id !== artifact.id) return null
  if (main.back.kind === 'artifacts') closeArtifact()
  if ('session' in target) {
    const { id, projectPath } = target.session
    openSessionWithArtifact(id, projectPath, artifact.id)
    return id
  }
  if (attachment) attachToDraft(target.draftKey, attachment)
  skipNextNewSessionAutoFocus()
  target.open()
  const { layout, projectPath } = useViewStore.getState()
  const panel = panelOf(focusedPane(layout).view, projectPath, useProjectsStore.getState().projects)
  if (panel) openArtifactTab(panel, artifact.id)
  return panel
}

/** What Copy reference copies: the artifact and the project, or the Bot's space, it is in. */
export function referenceText(
  artifact: { id: string; title: string },
  folder: string,
  scratch: boolean,
): string {
  const botId = botOfFolder(folder)
  if (botId) {
    return artifactReference(artifact, `Bot: ${useBotsStore.getState().byId[botId]!.name}`)
  }
  if (scratch) return artifactReference(artifact, 'No project')
  const project = findProjectForPath(useProjectsStore.getState().projects, folder)
  return artifactReference(artifact, `project: ${project?.name ?? basename(folder)}`)
}

/** Sends a message to a session, or drafts it in New session when the target is a new one. */
export async function sendToSession(
  project: string,
  target: string,
  text: string,
  images: UserContent[] = [],
  options?: { requestId?: string; commentBatch?: CommentBatchMessage; onArrived?: () => void },
): Promise<'sent' | 'drafted'> {
  if (target === NEW_SESSION) {
    await draftInNewSession(project, (key) => {
      const draft = readDraft(key)
      writeDraft(key, draft.trim() ? `${draft}\n\n${text}` : text)
      flushDraft(key)
    })
    return 'drafted'
  }
  const content: UserContent[] = [{ type: 'text', text }, ...images]
  await sendSessionMessage({
    sessionId: target,
    content,
    method: 'queue',
    place: 'to-session',
    sent: content,
    ...(options?.commentBatch ? { queueExtra: { commentBatch: options.commentBatch } } : {}),
    ...(options?.requestId !== undefined ? { requestId: options.requestId } : {}),
    onArrived: options?.onArrived,
  })
  return 'sent'
}

/** The name a target goes by in the menu and on what was sent. */
export function useTargetName(): (targets: SendTargets, target: string) => string {
  const { t } = useTranslation(['artifacts', 'common'])
  return (targets, target) => {
    if (target === NEW_SESSION) return t('comments.newSession')
    if (target === targets.beside) return t('send.thisSession')
    const session = targets.sessions.find((s) => s.id === target)
    return session?.title ?? t('common:untitledSession')
  }
}
