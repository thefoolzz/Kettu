import { useEffect, useRef, useState } from 'react'
import { Delete02Icon, Layers01Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { returnToLatestVersion } from '@shared/artifact-compare'
import { CANVAS_SPLIT_NOTE } from '@shared/artifact-canvas'
import { Icon } from '@renderer/components/affect/app-shell'
import { toast } from '@renderer/components/ui/toast'
import { artifactHost, errorMessage, host } from '@renderer/lib/host'
import { isWeb } from '@renderer/lib/platform'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { isHostReturning, useSaysHostAway } from '@renderer/features/shell/host-notice'
import { restoreArtifact, restoreVersion } from '@renderer/stores/artifacts'
import { useConnectionStore } from '@renderer/stores/connection'
import { useSessionsStore } from '@renderer/stores/sessions'
import { openSessionWithArtifact, useViewStore } from '@renderer/stores/view'
import { saveCanvas, useCanvasUnsaved } from '../canvas-unsaved'
import { CommentBatchNotice } from '../comment-notices'
import { DaysLeft, DeletedAgo, EarlierRest, FollowNotice, Notice } from '../viewer-notice'
import type { ViewerSource, ViewerSheets } from './source'
import type { ArtifactAgentWork } from '../use-agent-work'
import type { ViewerDiscussion } from './discussion'
import type { ViewerFollow } from '../viewer-follow'

/** Keep automatic conversion and its one-shot Undo with the notice that reports it. */
function useCanvasConversion(
  { id, latest, artifact: { versions } }: ViewerSource,
  { legacyCanvas, liveCanvas }: ViewerSheets,
) {
  // A canvas in the earlier format of one HTML file turns into a canvas document the first time it
  // opens, once: a version that already did, and was undone, stays as it is.
  const [converted, setConverted] = useState<{ from: number; to: number } | null>(null)
  const [undoingConvert, setUndoingConvert] = useState(false)
  const convertAsked = useRef(false)
  useEffect(() => {
    if (!latest || !legacyCanvas || !liveCanvas.legacy || !versions || convertAsked.current) return
    convertAsked.current = true
    if (versions.some((v) => v.note === CANVAS_SPLIT_NOTE)) return
    host('artifacts.canvasConvert', { id }).then(
      (made) => {
        if (made.from !== null) setConverted({ from: made.from, to: made.version })
      },
      (reason: unknown) => console.error('An old canvas was not converted', reason),
    )
  }, [id, latest, legacyCanvas, liveCanvas.legacy, versions])

  return { converted, setConverted, undoingConvert, setUndoingConvert }
}

/** At most one notice occupies the top of the stage. A host notice still reserves its space. */
export function useViewerNotice({
  source,
  sheets,
  showEarlierBanner,
  follow,
  agentWork,
  tools,
}: {
  source: ViewerSource
  sheets: ViewerSheets
  showEarlierBanner: boolean
  follow: ViewerFollow
  agentWork: ArtifactAgentWork
  tools: Pick<ViewerDiscussion['tools'], 'focusThread' | 'startReviewWalk' | 'allLooksGood'>
}) {
  const { t } = useTranslation(['artifacts', 'common'])
  const { id, artifact, offline, hostName, states, earlier, showing, latest, panel } = source
  const { summary, versions, shown, head } = artifact
  const {
    legacyCanvas,
    liveCanvas,
    shownCanvas: { doc },
  } = sheets
  const { agents, agentWhere, followedAgent, followingNow, stopFollow, followSession } = follow
  const { converted, setConverted, undoingConvert, setUndoingConvert } = useCanvasConversion(
    source,
    sheets,
  )
  const maximized = panel?.maximized ?? false
  const canvasUnsaved = useCanvasUnsaved(id)
  const [savingCanvas, setSavingCanvas] = useState(false)
  // One restore at a time: a second click would restore over the version the first one wrote.
  const [restoring, setRestoring] = useState(false)
  const restore = (run: () => Promise<unknown>): void => {
    if (restoring) return
    setRestoring(true)
    run()
      .catch((error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' }))
      .finally(() => setRestoring(false))
  }

  const followed = followedAgent
  const followingRunningBatch =
    !!followed && agentWork.runningBatch?.sessionId === followed.sessionId
  let notice: React.ReactNode = null
  const remoteHost = artifactHost(id)
  const saysOffline = offline && !states.error
  // The window's notice says that this computer's host stopped, with what to do about it; while
  // the host comes back by itself, the pill says so in the notice's place.
  const noticeSays = useConnectionStore((s) => !isHostReturning(s.agentHost)) && remoteHost === null
  useSaysHostAway(saysOffline && remoteHost === null && !noticeSays)
  const hasBatchNotice =
    showing &&
    latest &&
    (!!agentWork.runningBatch || !!agentWork.pausedQueue || !!agentWork.reviewBatch)
  if (saysOffline) {
    notice = noticeSays ? null : (
      <Notice
        lead={hostName ? t('viewer.offline.named', { host: hostName }) : t('viewer.offline.local')}
        rest={<span>{t('viewer.offline.reconnecting')}</span>}
        keepRest
        mark={<span aria-hidden className="k-vs-pulse" />}
        actions={
          remoteHost !== null && !isWeb
            ? [
                {
                  label: t('viewer.offline.retryNow'),
                  quiet: true,
                  run: () =>
                    void window.kettu.hosts
                      .reconnect(remoteHost)
                      .catch((error: unknown) =>
                        console.error(`Could not reach ${remoteHost}`, error),
                      ),
                },
              ]
            : []
        }
      />
    )
  } else if (states.gone && summary?.deletedAt != null) {
    notice = (
      <Notice
        lead={t('viewer.deletedLead')}
        rest={<DeletedAgo deletedAt={summary.deletedAt} />}
        mark={
          <span aria-hidden className="avs-pill__icon">
            <Icon icon={Delete02Icon} size={16} />
          </span>
        }
        actions={[
          {
            label: t('menu.restore'),
            busy: restoring,
            run: () => restore(() => restoreArtifact(id)),
          },
        ]}
      />
    )
  } else if (showEarlierBanner && shown && earlier !== null && head !== null) {
    const record = versions?.find((v) => v.version === earlier)
    notice = (
      <Notice
        lead={t('viewer.earlierLead', { version: earlier, head })}
        rest={record ? <EarlierRest createdAt={record.createdAt} note={record.note} /> : null}
        actions={[
          {
            label: t('viewer.restoreVersion'),
            short: t('menu.restore'),
            busy: restoring,
            restores: true,
            run: () =>
              restore(async () => {
                // No dialog: the version is written as the newest, which Undo takes back.
                const { version: made } = await host('artifacts.restoreVersion', {
                  id,
                  version: earlier,
                  baseVersion: head,
                })
                setViewerState(id, returnToLatestVersion())
                toast(
                  t('history.restored', { version: earlier, made }),
                  {
                    label: t('edit.undo'),
                    onClick: () =>
                      void restoreVersion(id, head, made).catch((error: unknown) =>
                        toast(errorMessage(error), undefined, { tone: 'warning' }),
                      ),
                  },
                  { tone: 'success' },
                )
              }),
          },
          {
            label: t('viewer.backToLatest'),
            run: () => setViewerState(id, returnToLatestVersion()),
          },
        ]}
      />
    )
  } else if (states.inTrash && summary?.deletedAt != null) {
    notice = (
      <Notice
        lead={t('viewer.inTrash')}
        rest={<DaysLeft deletedAt={summary.deletedAt} />}
        actions={[
          {
            label: t('menu.restore'),
            busy: restoring,
            restores: true,
            run: () => restore(() => restoreArtifact(id)),
          },
        ]}
      />
    )
  } else if (canvasUnsaved && latest && shown?.doc) {
    notice = (
      <Notice
        lead={t('canvas.unsaved.lead')}
        rest={<span>{t(`canvas.unsaved.${canvasUnsaved}`)}</span>}
        keepRest
        actions={[
          {
            label: t('viewer.offline.retryNow'),
            busy: savingCanvas,
            run: () => {
              setSavingCanvas(true)
              void saveCanvas(artifactHost(id), id).finally(() => setSavingCanvas(false))
            },
          },
        ]}
      />
    )
  } else if (showing && followed && !followingRunningBatch) {
    const duplicateAgent =
      agents.filter((a) => a.agentName === followed.agentName).length > 1 &&
      followed.sessionTitle.length > 0
    const displayName = duplicateAgent
      ? `${followed.agentName} · ${followed.sessionTitle}`
      : followed.agentName
    const whereText = agentWhere(followed)
    const doingText = followed.writingNow
      ? whereText
        ? t('presence.writingWhere', { where: whereText })
        : followed.activeBatchId
          ? t('presence.workingComments')
          : t('presence.writing')
      : whereText
        ? t('presence.readingWhere', { where: whereText })
        : t('presence.reading')
    const sameBeside = panel?.panel === followed.sessionId
    const canOpenSession = !sameBeside || maximized
    notice = (
      <FollowNotice
        agent={followed}
        displayName={displayName}
        doingText={doingText}
        onOpenSession={
          canOpenSession
            ? () => {
                if (sameBeside && maximized) {
                  useViewStore.setState({ sidePaneMaximized: false })
                  return
                }
                const session = useSessionsStore.getState().byId[followed.sessionId]
                if (session) openSessionWithArtifact(session.id, session.projectPath, id)
              }
            : null
        }
        onStop={stopFollow}
      />
    )
  } else if (hasBatchNotice) {
    notice = (
      <CommentBatchNotice
        artifactId={id}
        agentWork={agentWork}
        followingSessionId={followingNow}
        canFollowSession={(sid) => agents.some((a) => a.sessionId === sid)}
        onToggleFollow={(sid) => (followingNow === sid ? stopFollow() : followSession(sid))}
        onRevealThread={(thread) => tools.focusThread(thread)}
        onStartWalk={() => tools.startReviewWalk()}
        onAllLooksGood={(list) => tools.allLooksGood(list)}
      />
    )
  } else if (showing && latest && legacyCanvas && liveCanvas.legacy) {
    notice = (
      <Notice
        lead={t('board.legacy')}
        rest={null}
        actions={[
          {
            label: t('board.legacySplit'),
            run: () =>
              liveCanvas.start([{ op: 'set', id: 'canvas-1', key: 'name', value: 'Canvas 1' }]),
          },
        ]}
      />
    )
  } else if (converted && latest && doc) {
    notice = (
      <Notice
        lead={t('pages.converted')}
        rest={
          <span>
            {' '}
            {t('pages.convertedText', {
              pages: t('pages.chipTotal', { count: doc.canvases.length }),
              frames: t('pages.frames', { count: doc.pages.length }),
            })}
          </span>
        }
        mark={
          <span aria-hidden className="avs-pill__icon">
            <Icon icon={Layers01Icon} size={16} />
          </span>
        }
        actions={[
          {
            label: t('pages.undoConvert'),
            busy: undoingConvert,
            run: () => {
              setUndoingConvert(true)
              restoreVersion(id, converted.from, converted.to)
                .then(
                  () => {
                    setConverted(null)
                    liveCanvas.reload()
                  },
                  (error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' }),
                )
                .finally(() => setUndoingConvert(false))
            },
          },
        ]}
        onClose={() => setConverted(null)}
      />
    )
  }
  // The window's notice says it in this one's place, so a canvas lands with the same room either way.
  const noticed = notice !== null || saysOffline

  return { notice, noticed }
}
