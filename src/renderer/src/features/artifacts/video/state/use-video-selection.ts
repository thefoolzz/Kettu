import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ArtifactSummary } from '@shared/artifacts'
import { videoLength, type VideoProject, type VideoClip } from '@shared/video'
import { defaultAt, end, shots } from '@shared/video/operations'
import { openingVisual, scenePosterFrame } from '@shared/video/scenes'
import { transitionSources, transitionFrame } from '@shared/video/transitions'
import { TRANSITION_KEYS } from '@shared/video/transition-catalog'
import { pairedTemplateClip } from '@shared/video/templates'
import { emitAppEvent, onAppEvent } from '@renderer/app/events'
import { toast } from '@renderer/components/ui/toast'
import { readJson, writeJson } from '@renderer/lib/storage'
import { setPaneSelection } from '@renderer/stores/artifacts'
import {
  openArtifactTab,
  openSessionWithArtifact,
  panelSession,
  shownPanel,
  useViewStore,
} from '@renderer/stores/view'
import { useSessionsStore } from '@renderer/stores/sessions'
import { toAttachedArtifact } from '@renderer/features/session/composer/artifact-attachments'
import { editInNewSession } from '../../send-targets'
import type { TemplateAction } from '../reference'
import type { View } from '../workbench'
import type { DocumentHistory, Snapshot } from './project-history'
import { transport } from './transport'
import {
  clipSelection,
  offeredTemplate,
  offeredVideo,
  offerVideo,
  templateSelection,
} from './video-context'

interface ViewState {
  view: View
  frame: number
  rewind?: number
  selection?: string
  pin?: string
  quoted?: number
  session?: string
}
const positions = new Map<string, ViewState>()
const POSITION_KEY = 'kettu.video.positions'
type Resume = Pick<ViewState, 'view' | 'frame' | 'rewind' | 'selection'> & { key: string }
function recentPositions(): Resume[] {
  const data = readJson<Resume[]>(POSITION_KEY, [])
  return Array.isArray(data)
    ? data.filter(
        (r) =>
          r &&
          typeof r.key === 'string' &&
          Number.isSafeInteger(r.frame) &&
          (r.view === 'timeline' || r.view === 'story'),
      )
    : []
}

function startingPoint(key: string, doc: VideoProject): ViewState {
  const live = positions.get(key)
  if (live) return live
  const last = recentPositions().find((r) => r.key === key)
  const opening = last ? undefined : openingVisual(doc)
  const poster =
    opening?.scene && !opening.start && !opening.trim ? scenePosterFrame(opening, doc.fps) : 0
  return {
    view: last?.view ?? 'timeline',
    frame: last?.frame ?? poster,
    rewind: poster > 0 ? 0 : last?.rewind,
    selection: doc.clips.find((c) => c.id === last?.selection)?.id,
  }
}

export function useVideoSelection({
  id,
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
  wide,
  inspect,
  showMedia,
}: {
  id: string
  title: string
  panel: string | null
  session?: string
  summary: ArtifactSummary | null
  history: DocumentHistory
  state: Snapshot
  agentVersion?: number
  project: VideoProject
  posters: Record<string, string>
  inStudio: boolean
  compact: boolean
  wide: boolean
  inspect: (value: boolean) => void
  showMedia: (value: boolean) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, version } = state
  const key = history.latest ? id : id + ':' + version
  const [position] = useState(() => startingPoint(key, doc))
  const [play] = useState(() => {
    const frame = defaultAt(doc, position.frame)
    const rewind = position.rewind
    return transport(
      frame,
      rewind !== undefined && Number.isSafeInteger(rewind) && rewind >= 0 && rewind <= frame
        ? rewind
        : undefined,
    )
  })
  const [view, setView] = useState<View>(position.view)
  const [selected, choose] = useState(position.selection)
  const [pin, pinTo] = useState(position.pin)
  const [quoted, quote] = useState(position.quoted)
  const picked = project.clips.find((c) => c.id === selected)
  const link = project.clips.find((c) => c.id === (pin ?? selected))
  const list = useMemo(() => shots(project), [project])
  const duration = videoLength(doc)
  const sessionId = session ?? position.session
  const chat = useSessionsStore((s) => (sessionId ? s.byId[sessionId] : undefined))
  const wasEditing = useRef(false)
  const previous = useRef(state)

  useEffect(() => {
    if (state.status !== 'saved' || state.version === previous.current.version) return
    const before = previous.current
    previous.current = state
    if (state.version !== agentVersion || !history.latest || play.store.getState().playing) return
    const old = new Map(before.doc.clips.map((c) => [c.id, c]))
    const visible = state.doc.clips
      .filter((clip) => !state.doc.hidden?.includes(clip.track))
      .sort((a, b) => a.start - b.start)
    const target =
      visible.find(
        (clip) =>
          clip.scene && JSON.stringify(old.get(clip.id)?.scene) !== JSON.stringify(clip.scene),
      ) ??
      visible.find((clip) => {
        const prior = old.get(clip.id)
        return !prior || JSON.stringify({ ...prior, start: clip.start }) !== JSON.stringify(clip)
      })
    if (!target) return
    choose(target.id)
    if (offeredTemplate(id, panel)) setPaneSelection(null)
    const pair = pairedTemplateClip(state.doc, target)
    const visual = pair?.scene && !state.doc.hidden?.includes(pair.track) ? pair : target
    const prior = old.get(target.id)
    const cut =
      prior && TRANSITION_KEYS.some((k) => prior[k] !== target[k])
        ? transitionSources(state.doc).get(target.id)
        : null
    if (cut) play.showPoster(transitionFrame(target, cut.duration), target.start)
    else if (visual.scene) play.showPoster(scenePosterFrame(visual, state.doc.fps), target.start)
    else play.seek(state.doc, target.start)
    if (!wide) showMedia(false)
    if (!compact) inspect(true)
  }, [state, agentVersion, history, play, id, panel, compact, wide, inspect, showMedia])

  useEffect(() => {
    if (inStudio && !wasEditing.current && !picked) {
      const frame = play.frame()
      const current = list.findLast((shot) => shot.start <= frame && shot.end > frame)
      choose(current?.first.id ?? project.clips.find((c) => c.start <= frame && frame < end(c))?.id)
    }
    wasEditing.current = inStudio
  }, [inStudio, list, picked, play, project.clips])

  useEffect(() => {
    if (play.frame() >= duration) play.seek(doc, duration - 1)
  }, [doc, duration, play])
  useEffect(() => {
    positions.set(key, {
      view,
      selection: selected,
      pin,
      quoted,
      frame: play.frame(),
      rewind: play.rewind(),
      session: session ?? position.session,
    })
    if (positions.size > 120) positions.delete(positions.keys().next().value!)
    const savePosition = () => {
      const frame = play.frame()
      const rewind = play.rewind()
      const prev = positions.get(key)
      if (prev) {
        prev.frame = frame
        prev.rewind = rewind
      }
      const recent = recentPositions()
        .filter((r) => r.key !== key)
        .slice(0, 59)
      writeJson(POSITION_KEY, [{ key, view, frame, rewind, selection: selected }, ...recent])
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = play.store.subscribe(({ playing }) => {
      if (playing) return
      clearTimeout(timer)
      timer = setTimeout(savePosition, 300)
    })
    window.addEventListener('pagehide', savePosition)
    return () => {
      off()
      window.removeEventListener('pagehide', savePosition)
      clearTimeout(timer)
      savePosition()
    }
  }, [key, view, selected, pin, quoted, play, session, position])
  useEffect(() => {
    if (!panel) return
    return onAppEvent((target) => {
      if (target.kind !== 'pin-video-clip' && target.kind !== 'seek-video-clip') return
      if (target.id !== id || target.panel !== panel) return
      if (target.kind === 'pin-video-clip') {
        pinTo(target.pinned ? target.clip : undefined)
        if (!target.pinned) quote(undefined)
      } else {
        const c = doc.clips.find((c) => c.id === target.clip)
        if (c) {
          choose(c.id)
          play.pause()
          const frame = c.start + Math.min(target.offset ?? 0, c.duration - 1)
          if (!pin) quote(target.offset === undefined ? undefined : frame)
          play.seek(doc, frame)
          inspect(!compact)
          showMedia(false)
        } else toast(t('deleted'), undefined, { tone: 'warning' })
      }
    })
  }, [doc, id, panel, t, play, compact, pin, inspect, showMedia])
  useEffect(() => {
    if (!panel || project !== doc) return
    // A sent or dismissed reference is gone. Autosave and new agent versions only refresh
    // an existing reference, unless the user explicitly pinned a clip.
    const current = offeredVideo(id, panel)
    if (!current && !pin) return
    if (!current || !('operation' in current)) {
      if (link)
        offerVideo(title, clipSelection(id, panel, state, link, quoted, !!pin, posters, list))
      else if (current) setPaneSelection(null)
      return
    }
    const next = templateSelection(
      id,
      panel,
      state,
      current.operation,
      !!current.browsing,
      current.focusedSlot,
    )
    if (next) offerVideo(title, next)
    else setPaneSelection(null)
  }, [panel, link, project, doc, id, state, title, list, pin, quoted, posters])

  function warn(message: string) {
    toast(message, undefined, { tone: 'warning' })
  }
  function pick(c: VideoClip | undefined, snapshot: Snapshot) {
    choose(c?.id)
    if (pin) return
    quote(undefined)
    if (!panel) return
    if (c)
      offerVideo(
        title,
        clipSelection(
          id,
          panel,
          snapshot,
          c,
          undefined,
          false,
          posters,
          snapshot === state ? list : undefined,
        ),
      )
    else if (offeredVideo(id, panel)) setPaneSelection(null)
  }
  function select(c?: VideoClip, keepFrame = false) {
    pick(c, state)
    if (c) {
      if (!wide && view === 'timeline') showMedia(false)
      if (!compact) inspect(true)
      play.pause()
      if (!keepFrame) {
        if (c.scene) play.showPoster(scenePosterFrame(c, project.fps), c.start)
        else play.seek(project, c.start)
      }
    }
  }
  function afterChange(next: VideoProject, selectedId?: string) {
    if (offeredTemplate(id, panel)) setPaneSelection(null)
    if (selectedId) {
      const c = next.clips.find((c) => c.id === selectedId)
      if (c) {
        pick(c, history.read()!)
        play.pause()
        play.seek(next, c.start)
        if (!wide && view === 'timeline') showMedia(false)
        if (!compact) inspect(true)
      }
    } else if (!next.clips.some((c) => c.id === selected)) choose(undefined)
    if (pin && !next.clips.some((c) => c.id === pin)) pinTo(undefined)
  }
  async function reference(
    frame?: number,
    clip = picked,
    operation?: TemplateAction,
    focusedSlot?: number,
  ) {
    if (!(await history.save())) {
      warn(t(history.read()?.status === 'conflict' ? 'changed' : 'failed'))
      return
    }
    const saved = history.read()
    if (saved?.doc !== doc) {
      warn(t('templateUpdated'))
      return
    }
    pinTo(undefined)
    quote(frame)
    let side = panel
    if (!side) {
      const prev = positions.get(key)
      if (prev) {
        prev.pin = undefined
        prev.quoted = frame
      }
      if (chat && !chat.archivedAt) {
        openSessionWithArtifact(chat.id, chat.projectPath, id)
        side = chat.id
      } else if (summary) {
        await editInNewSession(summary.project, toAttachedArtifact(summary))
        side = shownPanel(useViewStore.getState())
        if (side) openArtifactTab(side, id)
      }
    }
    if (!side) return warn(t('openFailed'))
    if (operation) {
      const item = templateSelection(id, side, saved, operation, false, focusedSlot)
      if (!item) return warn(t('templateUpdated'))
      offerVideo(title, item)
    } else if (clip) {
      offerVideo(title, clipSelection(id, side, saved, clip, frame, false, posters, list))
    }
    const sessionId = panelSession(side)
    requestAnimationFrame(() => emitAppEvent({ kind: 'focus-composer', sessionId }))
  }
  function referenceTemplate(
    operation: TemplateAction,
    intent: 'browse' | 'sync' | 'chat' = 'chat',
    focusedSlot?: number,
  ) {
    const current = offeredTemplate(id, panel)
    if (intent !== 'chat' && (!panel || pin || (intent === 'sync' && !current))) return
    if (JSON.stringify(operation).length > 63000) {
      if (current) setPaneSelection(null)
      if (intent === 'chat') warn(t('templateTooLong'))
      return
    }
    if (intent === 'chat') {
      play.pause()
      void reference(undefined, undefined, operation, focusedSlot).catch(() =>
        warn(t('openFailed')),
      )
    } else if (panel) {
      const item = templateSelection(
        id,
        panel,
        state,
        operation,
        intent === 'browse' || !!current?.browsing,
        focusedSlot,
      )
      if (!item) return
      offerVideo(title, item)
    }
  }
  const clearTemplate = useCallback(() => {
    if (offeredTemplate(id, panel)?.browsing) setPaneSelection(null)
  }, [id, panel])
  return {
    play,
    view,
    setView,
    picked,
    list,
    select,
    afterChange,
    reference: (frame?: number, clip?: VideoClip) =>
      void reference(frame, clip).catch(() => warn(t('openFailed'))),
    referenceTemplate,
    clearTemplate,
  }
}
