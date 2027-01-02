import { useMemo } from 'react'
import { lazyPart } from '@renderer/components/lazy-part'
import { PartBoundary } from '@renderer/components/part-boundary'
import { useTranslation } from 'react-i18next'
import { DOCUMENT_ENTRY } from '@shared/artifact-document-anchors'
import { ARTIFACT_ENTRY } from '@shared/artifact-files'
import { Button } from '@renderer/components/affect/button'
import { host } from '@renderer/lib/host'
import { useHostHasRecord } from '@renderer/lib/host-features'
import { useSessionsStore } from '@renderer/stores/sessions'
import { keepDoc, openSessionWithArtifact, panelSession } from '@renderer/stores/view'
import { normalizeWebPageFile } from '../change-walk'
import { CanvasEditor } from '../canvas-editor'
import { DeckSheet } from '../deck-sheet'
import { ArticleSheet } from '../article-sheet'
import { DiagramSheet } from '../diagram-sheet'
import { DocumentSheet } from '../document-sheet'
import { WorkbookSheet } from '../workbook-sheet'
import { WriterBadge } from '../row-marks'
import { Waiting } from '../viewer-states'
import { PageSheet } from '../page-sheet'
import { useOpenArtifactLink, useOpenDiagram } from '../use-open-diagram'
import { noteAuthor } from '../use-present-agents'
import { ViewerDock } from '../viewer-dock'
import { LegacyCanvasTools } from '../viewer-tools-other'
import { ArtifactSurface, ViewerEmpty } from '../viewer-parts'
import type { ViewerSource, ViewerSheets } from './source'
import type { ViewerNavigation } from './navigation'
import type { ViewerInteraction } from './interaction'
import type { ViewerAgents } from './agents'
import type { ViewerContents } from './contents'
import type { ViewerActions } from './actions'
import type { ViewerDiscussion } from './discussion'
import type { ViewerFollow } from '../viewer-follow'
import type { ViewerEditor } from './editing'
import { ViewerFailure } from './failure'

const VideoEditor = lazyPart(() => import('../video/editor'))

interface SurfaceProps {
  source: ViewerSource
  sheets: ViewerSheets
  editing: ViewerEditor
  navigation: ViewerNavigation
  follow: ViewerFollow
  agents: ViewerAgents
  discussion: Pick<ViewerDiscussion, 'inline' | 'docFocus' | 'askAnchor'>
  interaction: Pick<ViewerInteraction, 'setMode' | 'toggleComments'>
  actions: Pick<ViewerActions, 'canvasActions' | 'legacyActions' | 'presentFrom' | 'pageName'>
  contents: Pick<ViewerContents, 'fileRows' | 'onPageFile'>
  noticed: boolean
}

/** Branches for the supported surfaces, with the framed reader as a fallback for new types. */
export function ViewerSurface({
  source,
  sheets,
  editing,
  navigation,
  follow,
  agents,
  discussion,
  interaction,
  actions,
  contents,
  noticed,
}: SurfaceProps) {
  const { t } = useTranslation(['artifacts', 'common'])
  const { id, kind, type, title, state, artifact, latest, mode, modes, viewerPanel, since } = source
  const { shown, url, summary } = artifact
  const { shownCanvas, controls, diagram, onOutline } = sheets
  const { walk, walkAsk, pageAsked, askShown, onDocHere, comparison } = navigation
  const { docFocus, askAnchor, inline } = discussion
  const { writer, followSession, jumpAsk, clearJumpAsk } = follow
  const { agentFollow, dockAsk, sheetAgent, writerMark, writerName } = agents
  const { setMode, toggleComments } = interaction
  const { doc } = shownCanvas
  const { threads } = inline
  const besidePanel = source.panel?.panel ?? null
  const docBlocks = useHostHasRecord('documentSheet') === true
  const openEmbeddedDiagram = useOpenDiagram(id, besidePanel)
  const openArtifactLink = useOpenArtifactLink(id, besidePanel)
  const skipInitialScrollRestore = navigation.positioned || docFocus !== null
  // Which frames count as changed: those of the range walked, else those the agent's last write changed.
  const frameChanges = walk?.changes ?? comparison.pageChanges
  const changedFrames = useMemo<ReadonlySet<string>>(
    () => new Set(frameChanges?.kind === 'frames' ? frameChanges.frames.map((f) => f.id) : []),
    [frameChanges],
  )
  const frameComments = useMemo(() => {
    const out = new Map<string, number>()
    if (!doc || !threads) return out
    for (const thread of threads) {
      if (thread.resolvedAt !== null) continue
      for (const page of doc.pages) {
        if (page.file === thread.anchor.path) out.set(page.id, (out.get(page.id) ?? 0) + 1)
      }
    }
    return out
  }, [doc, threads])

  if (source.states.error)
    return <ViewerFailure source={source} agents={agents} error={source.states.error} />
  if (artifact.stopped && !(url && source.webPage)) {
    return (
      <ViewerEmpty title={t('viewer.stoppedTitle')} text={t('viewer.stoppedDescription')}>
        <Button variant="secondary" size="sm" onClick={artifact.restart}>
          {t('viewer.reload')}
        </Button>
      </ViewerEmpty>
    )
  }
  // A stored canvas arrives before the editable document. Keep the same cover until the
  // editor can lay out the right page and restore its camera.
  const waitingForCanvas = !!shown?.doc && !doc
  if (waitingForCanvas && (shownCanvas.failed || shownCanvas.version !== null)) {
    return (
      <ViewerEmpty danger title={t('viewer.failed.canvas')} text={t('viewer.error.failed')}>
        <Button size="sm" onClick={shownCanvas.reload}>
          {t('viewer.retry')}
        </Button>
      </ViewerEmpty>
    )
  }
  if (!url || !shown || waitingForCanvas) {
    return (
      <Waiting
        since={since}
        id={id}
        look={kind === 'web' || kind === 'document' ? 'sheet' : 'card'}
      />
    )
  }
  const frame = { url, shown, title, reloads: artifact.reloads, since }
  const surface = { ...frame, controls, editor: latest ? (editing.editor ?? undefined) : undefined }
  const sheet = {
    id,
    mode,
    walk: navigation.sheetWalk,
    comments: inline,
    ask: dockAsk,
    onAsked: askShown,
    focusThread: docFocus,
    follow: agentFollow,
  }
  if (type === 'video')
    return (
      <PartBoundary fallback={<Waiting since={since} id={id} look="card" />}>
        <VideoEditor
          key={id + (source.atHead ? '' : ':' + shown.version)}
          id={id}
          version={shown.version}
          sums={shown.sums}
          atHead={source.atHead}
          agentVersion={artifact.versions?.[0]?.author ? artifact.versions[0].version : undefined}
          editable={modes.includes('edit')}
          editing={mode === 'edit'}
          title={title}
          panel={besidePanel}
          summary={summary ?? null}
          session={agents.targetSession}
          onEdit={() => setMode('edit')}
        />
      </PartBoundary>
    )
  if (shown.doc)
    return (
      <CanvasEditor
        artifactId={id}
        pictureBoard={source.pictureBoard}
        pictureSession={
          (source.panel && panelSession(source.panel.panel)) ?? agents.chatSession?.id ?? null
        }
        panel={viewerPanel}
        url={url}
        version={shown.version}
        loadFrom={shown.loadFrom}
        title={title}
        canvas={shownCanvas}
        files={shown.paths}
        sums={shown.sums}
        readOnly={!source.atHead || (source.pictureBoard && source.offline)}
        mode={mode}
        controls={controls}
        editor={surface.editor}
        actions={actions.canvasActions}
        agents={latest ? follow.agents : []}
        following={follow.followingNow}
        follow={agentFollow}
        onViewPage={(page) => void host('artifacts.view', { id, page }).catch(() => {})}
        sessionName={(session) => noteAuthor(follow.agents, session, t('board.note.agent'))}
        reloads={artifact.reloads}
        show={
          walkAsk?.frame
            ? {
                pageId: walkAsk.frame,
                seq: walkAsk.seq,
                open: walkAsk.open,
                flash: walkAsk.flash,
              }
            : (jumpAsk ?? pageAsked)
        }
        onShown={(seq) => {
          if (jumpAsk?.seq === seq) clearJumpAsk(seq)
          else askShown(seq)
        }}
        pill={noticed}
        ask={dockAsk}
        changed={changedFrames}
        marking={navigation.marking}
        marks={walk?.marks}
        comments={frameComments}
        compare={comparison.compare}
        states={agents.canvasStates}
      />
    )
  if (shown.canvas)
    return (
      <>
        <ArtifactSurface
          {...surface}
          top={NOTICE_ROOM}
          bottom={DOCK_ROOM}
          actions={actions.legacyActions}
          onPageChosen={editing.choosePage}
        />
        {actions.pageName && <LegacyCanvasTools controls={controls} ask={dockAsk} />}
      </>
    )
  if (type === 'slides')
    return (
      <DeckSheet
        {...frame}
        {...sheet}
        latest={latest}
        where={source.where}
        deck={sheets.deck ?? null}
        agent={sheetAgent}
        onAsk={(anchor) => askAnchor(anchor, null)}
        onPresent={(slide) => actions.presentFrom(String(slide))}
        asked={walkAsk?.slide !== undefined ? walkAsk : pageAsked}
        writing={
          writer && writerName !== null && writerMark
            ? {
                sessionId: writer.sessionId,
                slides: agents.deckWriting,
                name: writerName,
                mark: writerMark,
                badge: (
                  <WriterBadge
                    agentId={writer.agentId}
                    hostId={writer.hostId}
                    name={writerName}
                    size={12}
                  />
                ),
                live: writer.writing?.live === true,
                onFollow: () => followSession(writer.sessionId),
              }
            : null
        }
        project={summary?.project ?? null}
        onOpenDiagram={openEmbeddedDiagram}
        compare={comparison.pageSwitch}
      />
    )
  if (type === 'sheet')
    return (
      <WorkbookSheet
        {...frame}
        {...sheet}
        latest={latest}
        book={sheets.book ?? null}
        onAsk={(anchor) => askAnchor(anchor, null)}
        asked={walkAsk?.sheet !== undefined || walkAsk?.start ? walkAsk : null}
        followThread={follow.bookFollowThread}
        held={
          writer && latest
            ? {
                sessionId: writer.sessionId,
                name: writer.name,
                live: writer.writing?.live === true,
                onFollow: () => followSession(writer.sessionId),
              }
            : null
        }
        writerOf={agents.bookWriterOf}
        onPlaces={sheets.setBookPlaces}
      />
    )
  if (type === 'diagram' && diagram !== null) {
    if (!diagram)
      return (
        <>
          <Waiting since={since} id={id} look="card" />
          <ViewerDock tools={[]} ask={dockAsk} />
        </>
      )
    return (
      <DiagramSheet
        {...sheet}
        read={diagram}
        editor={sheets.edited.editor}
        pageId={state.page}
        latest={modes.includes('comment')}
        right={state.right}
        onMode={setMode}
        onAddPage={sheets.addDiagramPage}
        onOpenSession={(sessionId) => {
          const session = useSessionsStore.getState().byId[sessionId]
          if (session) openSessionWithArtifact(session.id, session.projectPath, id)
        }}
        onAsk={(anchor) => askAnchor(anchor, null)}
        asked={
          diagram.version !== shown.version
            ? null
            : (walkAsk ??
              (pageAsked && { seq: pageAsked.seq, page: pageAsked.pageId, flash: false }))
        }
        writer={writer}
        followThread={follow.diagramFollowThread}
      />
    )
  }
  if (type === 'article')
    return (
      <ArticleSheet
        key={id}
        {...frame}
        {...sheet}
        content={sheets.article}
        panel={viewerPanel}
        controls={controls}
        asked={walkAsk}
        onOutline={onOutline}
        onHere={onDocHere}
        onEditCover={modes.includes('edit') ? () => setMode('edit') : null}
      />
    )
  if (type === 'document')
    return (
      <DocumentSheet
        {...frame}
        {...sheet}
        panel={viewerPanel}
        latest={latest}
        onMode={setMode}
        asked={walkAsk?.at !== undefined || walkAsk?.section !== undefined ? walkAsk : null}
        comments={{ ...inline, shown: latest, blocks: docBlocks }}
        agent={sheetAgent}
        onAsk={(anchor, at) => askAnchor(anchor, at, docBlocks ? DOCUMENT_ENTRY : ARTIFACT_ENTRY)}
        onOutline={onOutline}
        followThread={follow.docFollowThread}
        writing={agents.docWriting}
        writerMarks={agents.docWriterMarks}
        onHeldAttempt={agents.onDocHeldAttempt}
        byline={agents.docByline}
        onComments={toggleComments}
        onTyped={() => {
          if (besidePanel) keepDoc(besidePanel, `artifact:${id}`)
        }}
        onHere={onDocHere}
        skipInitialRestore={skipInitialScrollRestore}
        project={summary?.project ?? null}
        onOpenDiagram={openEmbeddedDiagram}
        onOpenArtifact={openArtifactLink}
      />
    )
  if (type)
    return (
      <>
        <div className="avs-paper avs-paper--typed">
          <ArtifactSurface
            {...surface}
            top={0}
            scrollTarget={{
              panel: viewerPanel,
              artifactId: id,
              version: shown.version,
              page: ARTIFACT_ENTRY,
            }}
            skipInitialRestore={skipInitialScrollRestore}
          />
        </div>
        <ViewerDock tools={[]} ask={dockAsk} />
      </>
    )
  return (
    <PageSheet
      {...frame}
      id={id}
      panel={viewerPanel}
      editor={surface.editor}
      before={comparison.comparing ? source.earlier : null}
      stopped={artifact.stopped}
      onRestart={artifact.restart}
      onReload={artifact.reload}
      compare={comparison.pageSwitch}
      agent={sheetAgent}
      ask={dockAsk}
      rows={contents.fileRows}
      writer={writer && latest && writerMark ? { name: writer.name, mark: writerMark } : null}
      file={normalizeWebPageFile(state.file)}
      onFile={contents.onPageFile}
      follow={agentFollow}
      skipInitialRestore={skipInitialScrollRestore}
    />
  )
}

/** The room a notice and the tools take over a canvas of one file, which its fit keeps clear. */
const NOTICE_ROOM = 56
const DOCK_ROOM = 48
