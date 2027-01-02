import './editor.css'
import './workbench.css'
import { DragDropProvider } from '@dnd-kit/react'
import { pressSensors } from '@renderer/components/tab-sensors'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Message01Icon,
  ArrowTurnBackwardIcon,
  ArrowTurnForwardIcon,
} from '@hugeicons/core-free-icons'
import type { ArtifactSummary } from '@shared/artifacts'
import { clipLocked, videoLength, type VideoProject, type VideoAsset } from '@shared/video'
import type { VideoSource } from '@shared/video-api'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { toast } from '@renderer/components/ui/toast'
import { isMod } from '@renderer/lib/platform'
import { useUiScale } from '@renderer/lib/ui-scale'
import { setViewerState, useViewerState } from '@renderer/stores/artifact-viewer'
import { isEditable } from '../keys'
import { Tool } from './controls'
import { StageBar, VideoToolbar, Workbench, type Library, type View } from './workbench'
import { StoryFields } from './story-fields'
import { toggleMarker, useClipSet } from './state/clip-selection'
import type { DocumentHistory, Snapshot } from './state/project-history'
import { useVideoSelection } from './state/use-video-selection'
import { useVideoCatalog } from './state/use-video-catalog'
import { useProject } from './use-project'
import { useSources } from './use-sources'
import { WorkspaceContext, type Workspace } from './context'
import {
  end,
  adjacentCut,
  duplicate,
  insertMedia,
  replaceAsset,
  split,
} from '@shared/video/operations'
import { editClip } from '@shared/video/edit'
import { hostAt } from '@renderer/lib/host'
import { captions, transcriptCues } from '@shared/video/captions'
import { Inspector, type InspectorTab } from './inspector'
import { ShotList } from './shot-list'
import { ShotGallery } from './shot-gallery'
import { Preview } from './player'
import { VisualPanel } from './visual-panel'
import { TextPanel } from './text-panel'
import { AudioPanel } from './audio-panel'
import { TransitionPanel } from './transition-panel'
import { TemplatePanel } from './template-panel'
import { MediaPanel } from './media'
import { importSources } from './import-sources'
import { ScriptDialog } from './script-dialog'
import { ExportControl } from './export-control'
import { Generation, type RequestMedia } from './generation'

interface Props {
  id: string
  title: string
  version: number
  sums: ReadonlyMap<string, string> | null
  agentVersion?: number
  editing: boolean
  editable: boolean
  atHead: boolean
  panel: string | null
  session?: string
  summary: ArtifactSummary | null
  onEdit: () => void
}
const DRAFT_ACTION = { failed: 'retry', recovered: 'saveDraft', conflict: 'discard' } as const

export default function VideoEditor(props: Props) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { history, state, error, reload } = useProject(
    props.id,
    props.version,
    props.atHead,
    props.agentVersion,
  )
  if (error)
    return (
      <Empty>
        <EmptyTitle>{t('openFailed')}</EmptyTitle>
        <Button size="sm" onClick={reload}>
          {t('retry')}
        </Button>
      </Empty>
    )
  if (!state) return <Skeleton className="size-full" />
  return <Studio {...props} history={history} state={state} reload={reload} />
}

function Studio({
  id,
  title,
  sums,
  version: shownVersion,
  editing,
  editable,
  panel,
  session,
  summary,
  onEdit,
  history,
  state,
  agentVersion,
  reload,
}: Props & {
  history: DocumentHistory
  state: Snapshot
  reload: () => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, status, version } = state
  const draft = status === 'saved' || status === 'saving' ? null : status
  // The file list arrives before video.json on an agent edit. Keep displaying the
  // current version's media until the matching timeline has loaded.
  const [previousSums, rememberSums] = useState(version < shownVersion ? null : sums)
  const mediaSums = version < shownVersion ? previousSums : sums
  if (previousSums !== mediaSums) rememberSums(mediaSums)
  const { local, sources, posters, stills, peaks, remember, ready, failed, retry, previewMedia } =
    useSources(id, version, doc, mediaSums)
  const srt = useRef<HTMLInputElement>(null)
  const [showInspector, inspect] = useState(true)
  const [comparing, compare] = useState<string>()
  const [section, setSection] = useState<{ clip: string; tab: InspectorTab }>()
  const exitPreview = useRef<(() => void) | null>(null)
  const [script, writeScript] = useState(false)
  const [importing, busy] = useState(false)
  const [drag, dragging] = useState<VideoProject | null>(null)
  const [requests, generate] = useState<RequestMedia[]>([])
  const queue = useRef(Promise.resolve())
  const [room, resize] = useState<'compact' | 'single' | 'wide'>('wide')
  const scale = useUiScale()
  const compact = room === 'compact'
  const root = useRef<HTMLDivElement>(null)

  const project = drag ?? doc
  const inStudio = editing && editable
  const resources = useVideoCatalog(window.kettu.video, inStudio)
  const focusEditor = useViewerState(
    id,
    (s) => s.focusVideo?.panel === panel && s.focusVideo.target === 'editor',
  )
  useEffect(() => {
    if (!inStudio && !focusEditor) return
    if (focusEditor) setViewerState(id, { focusVideo: undefined })
    const active = document.activeElement
    if (
      focusEditor ||
      active === document.body ||
      active?.closest('.kv-modes, [data-kettu-slot="tab"]')
    ) {
      root.current?.focus({ preventScroll: true })
    }
  }, [id, inStudio, focusEditor])
  const {
    play,
    timelineView,
    library,
    setLibrary,
    showMedia,
    view,
    setView,
    picked,
    list,
    select: selectOne,
    afterChange,
    reference,
    referenceTemplate,
    clearTemplate,
  } = useVideoSelection({
    id,
    catalog: resources.catalog,
    title,
    panel,
    session,
    summary,
    history,
    state,
    agentVersion,
    project,
    posters,
    inStudio,
    compact,
    wide: room === 'wide',
    inspect,
  })
  const media = library !== null
  const [templateId, chooseTemplate] = useState(() =>
    library === 'templates'
      ? timelineView.getState().template?.draft.operation.template.id
      : undefined,
  )
  const absent =
    ready && local
      ? doc.assets.find(
          (a) =>
            !Object.hasOwn(sources, a.id) &&
            doc.clips.some((c) => c.asset === a.id && !doc.hidden?.includes(c.track)),
        )
      : undefined
  const missing = !!absent
  const empty = !project.clips.length
  useEffect(() => {
    let previous: boolean | undefined
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width / scale
      const narrow = width < 700
      resize(narrow ? 'compact' : width < 850 ? 'single' : 'wide')
      if (narrow !== previous) inspect(!narrow)
      previous = narrow
    })
    if (root.current) observer.observe(root.current)
    return () => observer.disconnect()
  }, [scale])
  function warn(message: string) {
    toast(message, undefined, { tone: 'warning' })
  }
  function apply(next: VideoProject, selectedId?: string, group?: string) {
    if (!inStudio || next === doc) return false
    if (history.read()?.doc !== doc) {
      warn(t('changed'))
      return false
    }
    const problem = history.commit(next, group)
    if (problem) {
      warn(t(problem))
      return false
    }
    afterChange(next, selectedId)
    return true
  }
  function toggleLibrary(next: Library) {
    if (library === 'templates') clearTemplate()
    setLibrary(library === next ? null : next)
    if (compact) inspect(false)
  }
  const clips = useClipSet(timelineView, project, picked, selectOne, apply)
  const select: Workspace['select'] = (clip, keep) => {
    clips.clear()
    selectOne(clip, keep)
  }
  async function relink(key: string) {
    if (!local || importing) return
    busy(true)
    try {
      const source = await local.relink(id, key)
      if (!source) return
      remember(
        Object.fromEntries(doc.assets.filter((a) => a.key === key).map((a) => [a.id, source.url])),
      )
      retry()
    } catch {
      warn(t('wrongFile'))
    } finally {
      busy(false)
    }
  }
  async function importMedia(load: () => Promise<VideoSource[]>, addClips: boolean) {
    if (importing) return
    busy(true)
    try {
      const items = await load()
      if (!items.length) return
      const current = history.read()!.doc
      const result = await importSources(current, items)
      if (history.read()!.doc !== current) {
        warn(t('stale'))
        return
      }
      remember(result.urls)
      let next = result.doc
      let pick: string | undefined
      if (addClips) {
        let audioAt = play.frame()
        for (const asset of result.added) {
          const track = asset.kind === 'audio' ? 'music' : 'main'
          if (next.locked.includes(track)) continue
          next = insertMedia(next, asset, track, audioAt)
          if (track === 'music') audioAt = end(next.clips.at(-1)!)
          pick ??= next.clips.at(-1)!.id
        }
      }
      apply(next, pick)
      if (!pick) showMedia(true)
    } catch {
      warn(t('importFailed'))
    } finally {
      busy(false)
    }
  }
  function placeAsset(
    a: VideoAsset,
    track: Parameters<Workspace['placeAsset']>[1],
    frame?: number,
  ) {
    if (track === 'replace') {
      if (picked) apply(replaceAsset(doc, picked, a), picked.id)
    } else {
      const next = insertMedia(doc, a, track, frame ?? play.frame(), frame !== undefined)
      apply(next, next.clips.at(-1)?.id)
    }
    if (compact || view === 'story') showMedia(false)
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.keyCode === 229 ||
      isEditable(e.target) ||
      !root.current?.contains(e.target as Node)
    )
      return
    if (exitPreview.current && e.key === 'Escape') {
      exitPreview.current()
      e.stopPropagation()
      e.preventDefault()
      return
    }
    if ((e.target as HTMLElement).closest('.kv-template-view, .kv-templates')) return
    if (exitPreview.current && !(e.target as Element).closest('.kv-timeline')) return
    const mod = isMod(e)
    if (e.code === 'Space' && !mod) {
      const button = (e.target as HTMLElement).closest('button')
      if (
        button &&
        !button.matches(
          '.kv-clip[aria-pressed="true"], .kv-shot > [aria-pressed="true"], .kv-scene[aria-current]',
        )
      )
        return
      if (!e.repeat) {
        if (!play.store.getState().playing && play.frame() >= videoLength(project) - 1)
          play.seek(project, 0)
        play.toggle()
      }
    } else if (!mod && (e.key === 'Home' || e.key === 'End')) {
      play.pause()
      play.seek(project, e.key === 'Home' ? 0 : videoLength(project) - 1)
    } else if (!mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      play.pause()
      play.seek(project, adjacentCut(project, play.frame(), e.key === 'ArrowUp' ? -1 : 1))
    } else if (!mod && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      play.pause()
      const step = e.shiftKey ? project.fps : 1
      play.seek(project, play.frame() + (e.key === 'ArrowLeft' ? -step : step))
    } else if (inStudio) {
      const cutOrCopy = mod && (e.code === 'KeyB' || e.code === 'KeyD')
      const remove = e.key === 'Backspace' || e.key === 'Delete'
      if (mod && e.code === 'KeyZ') history.step(e.shiftKey)
      else if (mod && e.code === 'KeyS') void history.save()
      else if (view === 'timeline' && !mod && e.code === 'KeyM' && !e.repeat && doc.clips.length)
        apply(toggleMarker(doc, play.frame()))
      else if (view === 'timeline' && mod && e.code === 'KeyG' && clips.ids.size > 1) clips.group()
      else if (view === 'timeline' && mod && e.code === 'KeyA') clips.pick(doc.clips)
      else if (e.key === 'Escape' && clips.ids.size > 1) select(undefined, true)
      else if (!picked || (!cutOrCopy && !remove)) return
      else if (clipLocked(doc, picked) || (remove && clips.locked)) warn(t('locked'))
      else if (remove) clips.remove(timelineView.getState().magnetic)
      else {
        const next = e.code === 'KeyB' ? split(doc, picked, play.frame()) : duplicate(doc, picked)
        apply(next, next.clips.at(-1)?.id)
      }
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const context: Workspace = {
    ...resources,
    rememberSources: remember,
    id,
    version,
    timelineView,
    doc: project,
    play,
    sources,
    posters,
    stills,
    peaks,
    selected: picked,
    clips,
    apply,
    select,
    placeAsset,
    reference,
    referenceTemplate,
    clearTemplate,
    compare,
    inspectVisual: (clip, tab) => {
      if (room !== 'wide') showMedia(false)
      setSection({ clip, tab })
      inspect(true)
    },
    inspectTransition: (clip) => {
      setSection({ clip, tab: 'motion' })
      if (view === 'timeline' && !compact) inspect(true)
    },
    change: (fields, group) => {
      if (picked)
        apply(editClip(doc, picked, fields), undefined, group ? picked.id + ':' + group : undefined)
    },
    transcribe: local
      ? async (clip) => {
          if (!(await history.save()) || history.read()?.doc !== doc) {
            warn(t('changed'))
            return
          }
          const { transcript } = await hostAt(null, 'artifacts.transcribeVideo', {
            id,
            clip: clip.id,
            version: history.read()!.version,
          })
          const result = transcriptCues(doc, clip, transcript)
          const cue = result.clips.find((c) => c.track === 'subtitle' && !doc.clips.includes(c))
          if (apply(result, cue?.id) && cue) play.seek(result, cue.start)
        }
      : undefined,
    normalize: local
      ? async (clip) => {
          if (!(await history.save()) || history.read()?.doc !== doc) {
            warn(t('changed'))
            return
          }
          const result = await local.levels(id, history.read()!.version, clip.id)
          if (!result) throw new Error()
          const target = clip.track === 'voice' ? -16 : clip.track === 'music' ? -18 : -21
          const gain = Math.max(
            -24,
            Math.min(12, Math.round(target - result.lufs), Math.floor(-1 - result.peak)),
          )
          if (gain !== (clip.gain ?? 0) && !apply(editClip(doc, clip, { gain }))) return
          toast(t('audioLevelResult', { level: (result.lufs + gain).toFixed(1) }))
        }
      : undefined,
    importMedia: () => {
      if (local) void importMedia(() => local.pick(id), !media || empty)
    },
    media: () => {
      showMedia(true)
      if (compact) inspect(false)
    },
    generate: (target, kind) => {
      if (!local) return
      generate((list) => {
        const active = list.find((item) => item.target.id === target.id && item.kind === kind)
        return active
          ? list.map((item) => (item === active ? { ...item } : item))
          : [...list, { target, kind }]
      })
    },
  }
  const timeline = inStudio && view === 'timeline'
  const storyboard = inStudio && view === 'story'
  const showProps = timeline && showInspector && picked && (room === 'wide' || !media)
  const historyControls = (
    <>
      <Tool
        label={t('undo')}
        icon={ArrowTurnBackwardIcon}
        disabled={!state.undo}
        action={() => history.step()}
      />
      <Tool
        label={t('redo')}
        icon={ArrowTurnForwardIcon}
        disabled={!state.redo}
        action={() => history.step(true)}
      />
    </>
  )
  const chooseView = (v: View) => {
    clips.clear()
    clearTemplate()
    setView(v)
    showMedia(false)
    if (compact) inspect(false)
  }
  return (
    <WorkspaceContext value={context}>
      <DragDropProvider sensors={pressSensors}>
        <div
          ref={root}
          className="kv-editor"
          tabIndex={-1}
          onBlur={(event) => {
            if (status === 'saving' && !event.currentTarget.contains(event.relatedTarget))
              void history.save()
          }}
          onKeyDown={keys}
          onPointerDownCapture={(event) => {
            if (event.button === 0 && (event.target as Element).closest('.kv-timeline'))
              exitPreview.current?.()
          }}
          onFocusCapture={(event) => {
            if (event.target.closest('.kv-timeline')) exitPreview.current?.()
          }}
          onDragOver={(e) => {
            if (local && inStudio && e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              e.stopPropagation()
              e.dataTransfer.dropEffect = 'copy'
            }
          }}
          onDrop={(e) => {
            if (!local || !inStudio || !e.dataTransfer.files.length) return
            e.preventDefault()
            e.stopPropagation()
            const files = Array.from(e.dataTransfer.files)
            void importMedia(() => local.drop(id, files), true)
          }}
          data-studio={inStudio || undefined}
          data-view={inStudio ? view : 'preview'}
        >
          <VideoToolbar editing={inStudio} view={view} choose={chooseView}>
            <span className="kv-saved truncate" role="status">
              {importing
                ? t('importing')
                : status === 'saving'
                  ? t('saving')
                  : inStudio && status === 'saved' && t('saved')}
            </span>
            {!panel && summary && (
              <Tool icon={Message01Icon} label={t('chat')} action={() => context.reference()} />
            )}
            {local && <ExportControl local={local} history={history} missing={missing} />}
          </VideoToolbar>
          {draft && (
            <div
              role={draft === 'recovered' ? 'status' : 'alert'}
              className={draft === 'recovered' ? 'kv-recovered' : 'kv-info'}
            >
              {t(draft === 'conflict' ? 'changed' : draft)}
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  if (draft === 'conflict') reload()
                  else void history.save()
                }}
              >
                {t(DRAFT_ACTION[draft])}
              </Button>
            </div>
          )}
          {local && !!requests.length && (
            <div className="kv-top">
              {requests.map((request) => (
                <Generation
                  key={request.target.id + ':' + request.kind}
                  request={request}
                  number={list.findIndex((s) => s.first.shot === request.target.shot) + 1}
                  readOnly={!inStudio}
                  enqueue={(task) => {
                    queue.current = queue.current.then(task, task)
                  }}
                  local={local}
                  history={history}
                  remember={remember}
                  close={() => generate((list) => list.filter((item) => item !== request))}
                />
              ))}
            </div>
          )}
          {(!local || missing || failed) && (
            <div className="kv-info" role="alert">
              <span className="min-w-0 truncate" title={absent?.name}>
                {absent?.name && <b>{absent.name} · </b>}
                {t(!local ? 'localOnly' : 'missingHint')}
              </span>
              {local && (
                <Button size="xs" variant="outline" onClick={retry}>
                  {t('retry')}
                </Button>
              )}
              {local && inStudio && (
                <Button
                  size="xs"
                  disabled={importing}
                  onClick={() =>
                    absent?.key
                      ? void relink(absent.key)
                      : void importMedia(() => local.pick(id), false)
                  }
                >
                  {t(absent?.key ? 'relink' : 'import')}
                </Button>
              )}
            </div>
          )}
          <Workbench
            timeline={
              timeline && {
                committed: doc,
                historyControls,
                openInspector: (clip, tab) => {
                  select(clip, true)
                  if (room !== 'wide') showMedia(false)
                  inspect(true)
                  setSection({ clip: clip.id, tab })
                  const group = tab === 'content' ? '.kv-keyframes' : '.kv-transition-fields'
                  requestAnimationFrame(() => {
                    root.current?.querySelector(group)?.scrollIntoView({ block: 'nearest' })
                  })
                },
                drag: dragging,
                script: () => writeScript(true),
              }
            }
          >
            {inStudio && library === 'templates' && (
              <TemplatePanel
                ref={exitPreview}
                choice={templateId || picked?.template?.resource?.id || picked?.template?.id || ''}
                choose={chooseTemplate}
                draggable={timeline}
                close={() => showMedia(false)}
                done={() => {
                  if (room !== 'wide' || storyboard) showMedia(false)
                  root.current?.focus({ preventScroll: true })
                }}
              />
            )}
            {inStudio && (library === 'effects' || library === 'filters') && (
              <VisualPanel key={library} kind={library} close={() => showMedia(false)} />
            )}
            {inStudio && library === 'text' && (
              <TextPanel close={() => showMedia(false)} importSrt={() => srt.current?.click()} />
            )}
            {inStudio && library === 'audio' && (
              <AudioPanel timeline={timeline} close={() => showMedia(false)} />
            )}
            {inStudio && library === 'transitions' && (
              <TransitionPanel timeline={timeline} close={() => showMedia(false)} />
            )}
            {inStudio && library === 'media' && (
              <MediaPanel
                draggable={timeline}
                local={local}
                relink={(key) => void relink(key)}
                reuse={(key) => {
                  if (local) void importMedia(async () => [await local.reuse(id, key)], false)
                }}
                srt={() => srt.current?.click()}
                close={() => showMedia(false)}
              />
            )}
            <div className="kv-viewer">
              <Preview
                project={
                  comparing && comparing === picked?.id
                    ? {
                        ...project,
                        clips: project.clips.map((c) =>
                          c.id === comparing ? { ...c, grade: undefined, effects: undefined } : c,
                        ),
                      }
                    : project
                }
                ready={ready}
                editing={inStudio}
                drag={timeline ? dragging : undefined}
                editable={editable}
                script={() => writeScript(true)}
                edit={onEdit}
                previewMedia={previewMedia}
                header={(tools) => (
                  <StageBar
                    tools={tools}
                    editing={inStudio}
                    library={library}
                    toggle={toggleLibrary}
                    inspecting={!!showProps}
                    inspect={
                      timeline
                        ? () => {
                            inspect(!showProps)
                            if (room !== 'wide') showMedia(false)
                          }
                        : undefined
                    }
                  />
                )}
              />
              {storyboard && <StoryFields />}
            </div>
            {storyboard && !media && (
              <ShotList historyControls={historyControls} newScript={() => writeScript(true)} />
            )}
            {showProps && (
              <div className="kv-side">
                <Inspector
                  key={picked.id}
                  tab={section?.clip === picked.id ? section.tab : 'content'}
                  setTab={(tab) => setSection({ clip: picked.id, tab })}
                  close={() => inspect(false)}
                />
              </div>
            )}
          </Workbench>
          {!inStudio && (
            <ShotGallery
              edit={
                editable
                  ? () => {
                      chooseView('story')
                      onEdit()
                    }
                  : undefined
              }
            />
          )}
          {script && (
            <ScriptDialog
              local={local}
              history={history}
              remember={remember}
              close={(added) => {
                writeScript(false)
                if (added) chooseView('story')
              }}
            />
          )}
          <input
            ref={srt}
            hidden
            type="file"
            accept=".srt"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (file.size > 2 * 1024 * 1024) {
                warn(t('srtError'))
                return
              }
              void file
                .text()
                .then((text) => {
                  const current = history.read()!.doc
                  const next = captions(current, text)
                  if (next === current) warn(t('srtError'))
                  else apply(next, next.clips[current.clips.length].id)
                })
                .catch(() => warn(t('srtError')))
            }}
          />
        </div>
      </DragDropProvider>
    </WorkspaceContext>
  )
}
