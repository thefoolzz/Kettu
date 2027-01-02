import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AgentCursorStyles } from '@renderer/components/affect/agent-cursors'
import { PaneBody } from '@renderer/features/shell/panel-button'
import { CommentSurfaceContext } from './comment-surface-context'
import { FollowControlContext } from './agent-follow-model'
import { ModeKeysContext } from './mode-keys'
import { useStageFollowStop, useViewerFollow } from './viewer-follow'
import { OpeningTools } from './viewer-tools-other'
import { ArtifactShell, ViewerSlot } from './viewer-shell'
import { DockAfterContext } from './viewer-shell-context'
import { SkeletonRows } from './viewer-states'
import { useViewerSource, useViewerSheets, type ViewerPlace } from './viewer/source'
import { useViewerEditor } from './viewer/editing'
import { useViewerComments, useViewerDiscussion } from './viewer/discussion'
import { useViewerNavigation } from './viewer/navigation'
import { useViewerInteraction } from './viewer/interaction'
import { useViewerNotice } from './viewer/notice'
import { useViewerAgents } from './viewer/agents'
import { useViewerActions } from './viewer/actions'
import { useViewerContents } from './viewer/contents'
import { ViewerSurface } from './viewer/surface'
import { ViewerToolbar } from './viewer/toolbar'
import './viewer.css'

export type { ViewerPlace } from './viewer/source'

/** Both layouts share one viewer. Each surface owns its content inside the same shell. */
export default function ArtifactViewer(place: ViewerPlace) {
  const { t } = useTranslation('artifacts')
  const frame = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const source = useViewerSource(place)
  const { id, panel, kind, artifact, states, showing } = source
  const { shown, summary, url } = artifact
  const sheets = useViewerSheets(source)
  const editing = useViewerEditor(source)
  const comments = useViewerComments(source)
  const { agentWork, threads } = comments
  const navigation = useViewerNavigation(source, sheets, comments.commentBatches)
  const follow = useViewerFollow({
    id,
    presence: artifact.presence,
    deleted: summary?.deletedAt != null,
    runningBatch: agentWork.runningBatch,
    latest: source.latest,
    showing,
    threads,
    docShown: !!shown?.doc,
    doc: sheets.shownCanvas.doc,
    docOutline: sheets.docOutline,
    deck: sheets.deck,
    diagram: sheets.diagram,
    type: source.type,
    webPage: source.webPage,
    currentPage: source.state.page,
    editor: editing.editor,
  })
  useStageFollowStop(area, follow.followingNow, follow.stopFollow)
  const discussion = useViewerDiscussion({
    source,
    sheets,
    navigation,
    editing,
    comments,
    followSession: follow.followSession,
    area,
    frame,
  })
  const { tools, dockAfter } = discussion
  const agents = useViewerAgents(source, sheets, follow, threads, discussion.askWhole)
  const interaction = useViewerInteraction({
    source,
    chatSession: agents.chatSession,
    sheets,
    follow,
    tools,
    editor: editing.editor,
    frame,
    threads,
  })
  const { notice, noticed } = useViewerNotice({
    source,
    sheets,
    showEarlierBanner: navigation.comparison.showEarlierBanner,
    follow,
    agentWork,
    tools,
  })
  const actions = useViewerActions(source, sheets, area, discussion.askFrames)
  const contents = useViewerContents({
    source,
    sheets,
    follow,
    writerMark: agents.writerMark,
    pageName: actions.pageName,
    threads,
    navigation,
  })
  // A canvas document and a diagram draw their own dots.
  const dotted =
    (kind === 'canvas' && (!!states.error || !(url && shown) || !shown?.doc)) ||
    (kind === 'diagram' && (!!states.error || !sheets.diagram))
  // What shows beside the content where it makes room for a card, and before it arrives.
  const ground =
    kind === 'slides' ? 'stage' : kind === 'document' ? 'paper' : dotted ? 'dots' : 'plain'

  const bar = (
    <ViewerToolbar
      source={source}
      sheets={sheets}
      comments={comments}
      interaction={interaction}
      agents={agents}
      actions={actions}
      walk={navigation.walk}
      where={contents.where}
      presence={follow.viewerPresence}
    />
  )
  const shell = (
    <ModeKeysContext.Provider value={interaction.pageModes}>
      <FollowControlContext.Provider value={follow.followControl}>
        <CommentSurfaceContext.Provider value={tools.commentSurface}>
          <DockAfterContext.Provider value={dockAfter}>
            <ArtifactShell
              where={place.where}
              bar={bar}
              version={shown?.version ?? null}
              frameYields={kind === 'web' || kind === 'sheet'}
              ground={ground}
              left={contents.leftCard}
              right={interaction.right}
              expanded={panel?.maximized}
            >
              <div
                ref={area}
                className="avs-stage"
                data-fault={states.gone ? 'deleted' : undefined}
              >
                {showing && <AgentCursorStyles />}
                <ViewerSurface
                  source={source}
                  sheets={sheets}
                  editing={editing}
                  navigation={navigation}
                  follow={follow}
                  agents={agents}
                  discussion={discussion}
                  interaction={interaction}
                  actions={actions}
                  contents={contents}
                  noticed={noticed}
                />
                {agents.followLayer}
                {showing && tools.overlay}
              </div>
              {notice && <ViewerSlot slot="pill">{notice}</ViewerSlot>}
              {source.opening && (
                <>
                  <ViewerSlot slot="left">
                    <SkeletonRows nested={kind === 'canvas' || kind === 'diagram'} />
                  </ViewerSlot>
                  <OpeningTools
                    agent={agents.targetName || null}
                    off={agents.askOff ?? t('ask.opening')}
                  />
                </>
              )}
            </ArtifactShell>
          </DockAfterContext.Provider>
        </CommentSurfaceContext.Provider>
      </FollowControlContext.Provider>
    </ModeKeysContext.Provider>
  )

  return (
    <div ref={frame} className="contents">
      {panel ? (
        <PaneBody aria-label={source.title || undefined} className="avs-pane">
          {shell}
        </PaneBody>
      ) : (
        <div data-kettu-region="artifact" className="avs-main">
          {shell}
        </div>
      )}
      {actions.player}
    </div>
  )
}
