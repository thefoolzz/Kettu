import { useTranslation } from 'react-i18next'
import { waitsForUser } from '@shared/artifact-comments'
import { slotArtifactType } from '@shared/plugin-slots'
import {
  attachArtifactToDraft,
  toAttachedArtifact,
} from '@renderer/features/session/composer/artifact-attachments'
import { newSessionDraftId } from '@renderer/features/session/composer/drafts'
import { currentComposerTarget } from '@renderer/features/files/mention-lines'
import {
  isNewSessionNoProjectPanel,
  newSessionPanelPath,
  openArtifact,
  openSessionWithArtifact,
  panelSession,
} from '@renderer/stores/view'
import { useArtifactShares } from '../artifact-host'
import { viewerActions } from '../actions/target'
import { toOwnWindow } from '../own-window'
import { errorCount } from '../page-error-handoff'
import { usePageErrors } from '../page-errors'
import { useAuthor } from '../use-versions'
import { ViewerBar, type BarPlace, type BarProps } from '../viewer-bar'
import { useViewerBackButton } from '../viewer-follow'
import { useSwitcher } from '../use-switcher'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerNavigation } from './navigation'
import type { ViewerInteraction } from './interaction'
import type { ViewerAgents } from './agents'
import type { ViewerActions } from './actions'
import type { ViewerComments } from './discussion'

/** The toolbar and More menu use the same target and disabled states in both layouts. */
export function ViewerToolbar({
  source,
  sheets,
  comments,
  interaction,
  agents,
  actions,
  walk,
  where,
  presence,
}: {
  source: ViewerSource
  sheets: ViewerSheets
  comments: ViewerComments
  interaction: ViewerInteraction
  agents: Pick<ViewerAgents, 'chatSession' | 'rewrite'>
  actions: Pick<ViewerActions, 'present' | 'downloadWebPage'>
  walk: ViewerNavigation['walk']
  where: BarPlace | null
  presence: BarProps['presence']
}) {
  const { t } = useTranslation(['artifacts', 'common'])
  const {
    id,
    where: surface,
    kind,
    title,
    panel,
    onHost,
    artifact,
    states,
    type,
    latest,
    atHead,
    earlier,
    reviewBeforeVersion,
    offline,
    hostName,
    supportedModes,
    mode,
    state,
    showing,
    webPage,
    pageFile,
  } = source
  const { summary, shown, head, versions, url } = artifact
  const { article, bookPlaces, edited } = sheets
  const { openThreads, threads } = comments
  const { setMode, toggleHistory, toggleComments, right } = interaction
  const { chatSession, rewrite } = agents
  const { present, downloadWebPage } = actions
  const rightKey = right?.key
  const shares = useArtifactShares(id, summary?.type)
  const webErrors = usePageErrors(webPage && url ? url.slice(0, -1) : null)
  const switcher = useSwitcher(summary, source.inLibrary)
  const panelSessionId = panel ? panelSession(panel.panel) : null
  const authorOf = useAuthor(id)
  const unseenBy = walk?.unseen
    ? [
        ...new Set(
          (versions ?? [])
            .filter(
              (v) => v.author !== null && v.version > walk.range.from && v.version <= walk.range.to,
            )
            .map((v) => authorOf(v.author)),
        ),
      ].join(', ')
    : null
  const { showBackButton, mainBackLabel, handleMainBack } = useViewerBackButton(surface)
  const onReference =
    panel && summary
      ? () => {
          const draft =
            currentComposerTarget(panel.panel)?.draft ??
            panelSessionId ??
            newSessionDraftId({
              projectPath: newSessionPanelPath(panel.panel) ?? panel.projectPath,
              noProject: isNewSessionNoProjectPanel(panel.panel),
              hostId: onHost,
            })
          attachArtifactToDraft(draft, toAttachedArtifact(summary))
        }
      : undefined
  const { menuTarget, share, exporting } = viewerActions({
    id,
    title,
    summary,
    shown,
    head,
    shares,
    latest: atHead,
    available: showing && !states.gone && !states.inTrash,
    sheet:
      type === 'sheet' ? (bookPlaces?.current ?? 0) : type === 'diagram' ? edited.page : undefined,
    pageFile,
  })

  const onDownloadPng = showing ? downloadWebPage : undefined
  const barProps: BarProps = {
    where: surface,
    kind,
    title,
    switcher,
    onBack: showBackButton ? handleMainBack : null,
    backLabel: showBackButton ? mainBackLabel : undefined,
    place: where,
    version: shown
      ? {
          number: shown.version,
          at: versions?.find((v) => v.version === shown.version)?.createdAt ?? null,
          of: earlier !== null ? head : null,
          unseen: unseenBy !== null ? t('viewer.unseen', { names: unseenBy }) : null,
        }
      : null,
    historyOpen: rightKey === 'history',
    onVersion: toggleHistory,
    mode,
    onMode: supportedModes.length > 1 ? setMode : null,
    article:
      article && showing
        ? {
            id,
            channels: article.channels,
            state,
            latest,
            rewrite,
          }
        : null,
    comments: { count: openThreads.length, waiting: openThreads.some(waitsForUser) },
    onComments:
      summary && (supportedModes.includes('comment') || threads?.length) ? toggleComments : null,
    commentsOpen: rightKey === 'comments',
    modesOff: !showing
      ? t('viewer.modes.off')
      : states.inTrash || states.gone
        ? t('viewer.modes.deleted')
        : earlier !== null || reviewBeforeVersion !== null
          ? t('viewer.modes.earlier', { version: head })
          : null,
    editOff: offline
      ? hostName
        ? t('viewer.offline.editPaused', { host: hostName })
        : t('viewer.offline.editPausedLocal')
      : null,
    problems: errorCount(webErrors),
    presence,
    onChat:
      surface === 'main' && chatSession
        ? () => openSessionWithArtifact(chatSession.id, chatSession.projectPath, id)
        : null,
    onPresent: present,
    onOpenMain: panel ? () => openArtifact(id) : null,
    onOwnWindow: states.gone ? null : toOwnWindow(summary, panel),
    share,
    exporting: exporting && { ...exporting, onDownloadPng },
    menu: menuTarget && {
      target: menuTarget,
      options: {
        onReference,
        onReload: artifact.reload,
        onDeleted: surface === 'main' ? handleMainBack : undefined,
        onDownloadPng,
      },
    },
    slot: {
      hostId: onHost,
      facts:
        showing && shown && summary && !summary.deletedAt && !states.gone
          ? { types: slotArtifactType(summary.type ?? null, !!shown.canvas) }
          : null,
      subject: () => ({ kind: 'artifact', id }),
      sessionId: panelSessionId ?? chatSession?.id,
    },
  }

  return <ViewerBar {...barProps} />
}
