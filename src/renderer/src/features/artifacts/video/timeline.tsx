import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { nextLoopFrame } from '@renderer/lib/beat'
import { videoLabels } from '@shared/video/resource-labels'
import { useStore } from 'zustand'
import { HugeiconsIcon } from '@hugeicons/react'
import { ClipMenu, Markers, ResizeTrack } from './timeline-controls'
import { useMarquee } from './use-marquee'
import { canTransfer, transfer, moveClips } from './state/clip-selection'
import { TimelineTools } from './timeline-tools'
import {
  BlendIcon,
  LockIcon,
  SquareUnlock02Icon,
  TextIcon,
  SubtitleIcon,
  Film01Icon,
  Mic01Icon,
  MusicNote01Icon,
  AudioWave01Icon,
  LayerIcon,
  VolumeOffIcon,
  VolumeHighIcon,
  ViewOffIcon,
  ViewIcon,
  Layers01Icon,
} from '@hugeicons/core-free-icons'
import {
  clipLocked,
  isSound,
  videoTime,
  videoLength,
  type VideoClip,
  type VideoAsset,
  type VideoTrack,
  type VideoProject,
} from '@shared/video'
import { Tool } from './controls'
import { filmstripFrame, useWorkspace } from './context'
import { SceneArtwork } from './scene-artwork'
import { movePoint, pointBounds } from '@shared/video/animation'
import { beatTargets, mainClips, sourceFrames, sourceLength } from '@shared/video/timing'
import { scenePosterFrame } from '@shared/video/scenes'
import { transitionWindow } from '@shared/video/transitions'
import { videoChangeProblem } from '@shared/video/edit'
import { clamp, end, moveShot, patch, shots, trimClip } from '@shared/video/operations'
import type { Transport, createTimelineView } from './state/transport'
import { useTimelineDrop } from './use-timeline-drop'
import { Waveform } from './waveform'
import { clipPeaks } from './audio-wave'

const icons = {
  main: Film01Icon,
  overlay: LayerIcon,
  title: TextIcon,
  subtitle: SubtitleIcon,
  voice: Mic01Icon,
  music: MusicNote01Icon,
  sfx: AudioWave01Icon,
}
const tracks: VideoTrack[] = ['title', 'overlay', 'main', 'subtitle', 'voice', 'sfx', 'music']
const units = { title: 1, overlay: 1.35, main: 2, subtitle: 1, voice: 1.35, sfx: 1.15, music: 1.35 }

/** The lane of a clip is independent of the visible range, so horizontal scrolling never moves it. */
function arrangeLanes(
  clips: readonly VideoClip[],
  showEmpty: boolean,
  dropTracks: VideoTrack[],
  heights: Partial<Record<VideoTrack, number>>,
) {
  return tracks.flatMap((track) => {
    const group = clips.filter((clip) => clip.track === track).sort((a, b) => a.start - b.start)
    if (!showEmpty && track !== 'main' && !group.length && !dropTracks.includes(track)) return []
    const ends: number[] = []
    const lanes = new Map<string, number>()
    for (const clip of group) {
      const next = ends.findIndex((at) => at <= clip.start)
      const lane = next < 0 ? ends.length : next
      lanes.set(clip.id, lane)
      ends[lane] = end(clip)
    }
    const count = Math.max(1, ends.length)
    const style = {
      '--kv-height': units[track] * count,
      '--kv-lanes': count,
      height: heights[track] === undefined ? undefined : Math.max(heights[track], count * 28),
    } as CSSProperties
    return [{ track, lanes, count, style }]
  })
}

function TrackHeader({
  track,
  style,
  settings,
}: {
  track: VideoTrack
  style: CSSProperties
  settings: ReturnType<typeof createTimelineView>
}) {
  const { doc, apply } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const title = t(`tracks.${track}`)
  const locked = doc.locked.includes(track)
  const protectedTrack =
    locked ||
    (!!doc.lockedShots?.length &&
      doc.clips.some((clip) => clip.track === track && clipLocked(doc, clip)))
  const hidden = !!doc.hidden?.includes(track)
  const audio = isSound(track)
  const visibility = audio
    ? hidden
      ? 'unmuteTrack'
      : 'muteTrack'
    : hidden
      ? 'showTrack'
      : 'hideTrack'
  const icon = audio ? (hidden ? VolumeOffIcon : VolumeHighIcon) : hidden ? ViewOffIcon : ViewIcon
  const toggle = (field: 'hidden' | 'locked') => {
    const list = doc[field] ?? []
    const changed = list.includes(track) ? list.filter((x) => x !== track) : [...list, track]
    apply({ ...doc, [field]: changed })
  }
  return (
    <div className="kv-row" data-track={track} style={style}>
      <HugeiconsIcon icon={icons[track]} strokeWidth={1.9} size={15} />
      <span className="flex-1 truncate">{title}</span>
      <Tool
        label={t(locked ? 'unlock' : 'lock') + ' · ' + title}
        icon={locked ? LockIcon : SquareUnlock02Icon}
        active={locked}
        action={() => toggle('locked')}
      />
      <Tool
        label={t(visibility, { track: title })}
        icon={icon}
        active={hidden}
        disabled={protectedTrack}
        action={() => toggle('hidden')}
      />
      <ResizeTrack track={track} settings={settings} />
    </div>
  )
}

/** Limit the tiles of long clips to the viewport, counting from the source in-point. */
function Filmstrip({
  asset,
  clip,
  scale,
  start,
  finish,
  number,
}: {
  asset: VideoAsset
  clip: VideoClip
  scale: number
  start: number
  finish: number
  number?: number
}) {
  const { posters, stills, doc } = useWorkspace()
  const samples = stills[asset.id]
  const tileWidth = clip.track === 'main' ? 104 : 56
  const count = Math.max(1, Math.round((clip.duration * scale) / tileWidth))
  const first = Math.max(0, Math.floor(((start - clip.start) * count) / clip.duration))
  const last = Math.min(count, Math.ceil(((finish - clip.start) * count) / clip.duration))
  const images = []
  for (let i = first; i < last; i++) {
    const frame = (clip.trim ?? 0) + ((i + 0.5) * sourceFrames(clip)) / count
    const sample = filmstripFrame(asset, samples, frame)
    images.push(
      <img
        key={i}
        draggable={false}
        src={sample ?? posters[asset.id]}
        alt=""
        style={{ left: (100 * i) / count + '%', width: 'calc(' + 100 / count + '% + 1px)' }}
      />,
    )
  }
  return (
    <span className="kv-filmstrip" aria-hidden>
      {images}
      <span>
        {number && String(number).padStart(2, '0')}
        <span>
          {number && ' · '}
          {(clip.duration / doc.fps).toFixed(1)}s
        </span>
      </span>
    </span>
  )
}
function Cursor({
  scale,
  play,
  dragging,
  settings,
  width,
}: {
  scale: number
  play: Transport
  dragging: boolean
  settings: ReturnType<typeof createTimelineView>
  width: number
}) {
  const frame = useStore(play.cursor)
  const line = useRef<HTMLDivElement>(null)
  // Zoom owns the scroll anchor until the playhead actually moves.
  const follow = useEffectEvent((position: number) => {
    const { left } = settings.getState()
    const x = position * scale
    if (x >= left && x <= left + width - 10) return
    const view = line.current?.closest('.kv-scroll')
    if (view) view.scrollLeft = Math.max(0, x - (play.store.getState().playing ? 0 : width / 2))
  })
  useEffect(() => {
    if (!dragging) follow(frame)
  }, [frame, dragging, width])
  return (
    <div
      ref={line}
      className="kv-cursor"
      aria-hidden
      style={{ transform: `translateX(${frame * scale}px)` }}
    >
      <span />
    </div>
  )
}
function PointMarkers({ clip }: { clip: VideoClip }) {
  const { doc, play, selected } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const frame = useStore(play.store, (s) =>
    selected?.id === clip.id && !s.playing ? s.frame - clip.start : -1,
  )
  const locked = clipLocked(doc, clip)
  return clip.keyframes
    ?.filter((p) => p.frame >= 0 && p.frame < clip.duration)
    .map((p) => {
      const time = videoTime(clip.start + p.frame, doc.fps)
      return (
        <div
          key={p.frame}
          className="kv-point"
          aria-hidden
          data-frame={p.frame}
          data-active={frame === p.frame || undefined}
          data-locked={locked || undefined}
          title={locked ? time : t('movePoint', { time })}
          style={{ '--kv-at': (p.frame / clip.duration) * 100 + '%' } as CSSProperties}
        />
      )
    })
}

function TransitionButtons({
  start,
  finish,
  scale,
  open,
}: {
  start: number
  finish: number
  scale: number
  open: (c: VideoClip) => void
}) {
  const { doc, play } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const main = useMemo(() => mainClips(doc), [doc])
  // Reserve a full hit target for selecting or trimming each side of a cut.
  const minWidth = 48
  return main.map((clip, index) => {
    if (clip.start < start || clip.start >= finish || clip.duration * scale < minWidth) return null
    const { enabled, duration } = transitionWindow(main, index, doc.fps)
    if (!enabled || main[index - 1].duration * scale < minWidth) return null
    const kind = clip.transition
    const active = kind && kind !== 'none'
    const time = videoTime(clip.start, doc.fps)
    const label = active
      ? t('editTransition', { time, name: resourceNames.cuts[kind] })
      : t('addTransition', { time })
    return (
      <button
        key={clip.id}
        type="button"
        className="kv-transition focus-ring"
        data-active={active || undefined}
        aria-label={label}
        title={label}
        disabled={clipLocked(doc, clip)}
        style={{ left: clip.start * scale }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => {
          play.pause()
          open(clip)
          play.seek(doc, clip.start + (active ? Math.floor((duration - 1) / 2) : 0))
        }}
      >
        <HugeiconsIcon icon={BlendIcon} size={12} strokeWidth={1.9} />
      </button>
    )
  })
}

// Integrate elapsed time so dragging at an edge has the same speed on high refresh displays.
function createEdgeScroll() {
  let remainder = 0
  return (view: HTMLDivElement, x: number, elapsed: number) => {
    const rect = view.getBoundingClientRect()
    const zone = Math.min(48, rect.width / 4)
    if (!zone || view.scrollWidth <= view.clientWidth) return false
    const distance = x - clamp(x, rect.left + zone, rect.right - zone)
    if (!distance) return false
    const speed = Math.sign(distance) * Math.min(1, Math.abs(distance) / zone) ** 2
    const before = view.scrollLeft
    const limit = view.scrollWidth - view.clientWidth
    if (speed < 0 ? before <= 0 : before >= limit) return false
    // Chromium can round each write to a device pixel. Carry the missing distance across ticks.
    const travel = speed * Math.min(40, elapsed) * Math.min(1.2, view.clientWidth / 800)
    const target = clamp(before + travel + remainder, 0, limit)
    view.scrollLeft = target
    remainder = target - view.scrollLeft
    return target > 0 && target < limit
  }
}

export function Timeline({
  fitHeight,
  committed,
  historyControls,
  openInspector,
  drag,
  script,
}: {
  fitHeight: () => void
  committed: VideoProject
  openInspector: (clip: VideoClip, tab: 'content' | 'motion') => void
  historyControls: ReactNode
  drag: (p: VideoProject | null) => void
  script: () => void
}) {
  const {
    doc,
    clips,
    posters,
    peaks,
    play,
    apply,
    select,
    selected,
    timelineView: settings,
  } = useWorkspace()
  const marquee = useMarquee()
  const heights = useStore(settings, (s) => s.heights)
  const [guideFrame, setGuideFrame] = useState<number>()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const zoom = useStore(settings, (s) => s.zoom)
  const snap = useStore(settings, (s) => s.snap)
  const magnetic = useStore(settings, (s) => s.magnetic)
  const allTracks = useStore(settings, (s) => s.allTracks)
  const scroll = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ left: 0, width: 0 })
  const [moving, setMoving] = useState('')
  const [movingPoint, setMovingPoint] = useState<number>()
  const [scrubbing, setScrubbing] = useState(false)
  const labels = useRef<HTMLDivElement>(null)
  const length = videoLength(doc)
  const cancelGesture = useRef<(() => void) | null>(null)
  // A new revision can replace the captured clip without a pointerup event.
  useLayoutEffect(() => () => cancelGesture.current?.(), [committed])
  useLayoutEffect(() => {
    const root = scroll.current!
    const update = () => setView({ left: root.scrollLeft, width: root.clientWidth })
    const observer = new ResizeObserver(update)
    observer.observe(root)
    update()
    return () => observer.disconnect()
  }, [])
  const measured = view.width > 0
  useLayoutEffect(() => {
    if (!measured || !scroll.current) return
    const { left, top } = settings.getState()
    scroll.current.scrollTo(left, top)
    if (labels.current) labels.current.scrollTop = top
  }, [measured, settings])
  const scale = (Math.max(1, view.width - 16) / (videoLength(committed) || doc.fps * 8)) * zoom
  const width = Math.max(view.width - 1, length * scale + 12)
  const { guide, draggingMedia, dropTracks } = useTimelineDrop(scroll, scale)
  const minStep = 68 / scale
  const step =
    [1, 2, 5, 10, Math.floor(doc.fps / 2)].find(
      (frames) => frames <= doc.fps / 2 && frames >= minStep,
    ) ?? Math.max(1, Math.ceil(minStep / doc.fps)) * doc.fps
  const start = Math.max(0, view.left - 250) / scale
  const finish = (view.left + view.width + 250) / scale
  const ticks = []
  for (let f = Math.ceil(start / step) * step; f < finish && f * scale < width - 42; f += step)
    ticks.push(f)
  const assets = useMemo(() => new Map(doc.assets.map((a) => [a.id, a])), [doc.assets])
  const scenes = useMemo(() => shots(doc), [doc])
  const sceneNumbers = useMemo(
    () => new Map(scenes.map((shot, i) => [shot.first.shot, i + 1])),
    [scenes],
  )
  const rows = useMemo(
    () => arrangeLanes(committed.clips, allTracks, dropTracks, heights),
    [committed.clips, dropTracks, allTracks, heights],
  )
  const activeTrack = dropTracks[0] ?? selected?.track ?? 'main'
  const row = rows.find((item) => item.track === activeTrack)
  const laneIndex = selected ? (row?.lanes.get(selected.id) ?? 0) : 0
  const laneCount = row?.count ?? 1
  const trackOrder = rows.map(({ track }) => track).join(',')
  useLayoutEffect(() => {
    const viewport = scroll.current
    const lane = viewport?.querySelector<HTMLElement>(`.kv-row[data-track="${activeTrack}"]`)
    const ruler = viewport?.querySelector<HTMLElement>('.kv-ruler')
    if (!viewport || !lane || !ruler) return
    // Only move on selection or layout changes. Scrolling other tracks stays manual.
    const reveal = () => {
      const height = viewport.clientHeight
      if (!height) return
      const laneHeight = lane.offsetHeight / laneCount
      const start = lane.offsetTop + laneIndex * laneHeight
      const top = Math.floor(start) - ruler.offsetHeight
      const bottom = Math.ceil(start + laneHeight) - height
      viewport.scrollTop = clamp(viewport.scrollTop, Math.min(bottom, top), top)
      if (labels.current) {
        labels.current.style.height = height + 'px'
        labels.current.scrollTop = viewport.scrollTop
      }
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(viewport)
    observer.observe(lane)
    observer.observe(ruler)
    reveal()
    return () => observer.disconnect()
  }, [activeTrack, trackOrder, laneIndex, laneCount])
  const visible = useMemo(
    () =>
      doc.clips.filter((clip) => clip.id === moving || (clip.start < finish && end(clip) > start)),
    [doc.clips, moving, finish, start],
  )
  const scrubRequest = useRef<(() => void) | undefined>(undefined)
  const scrubX = useRef(0)
  function cancelScrub() {
    scrubRequest.current?.()
    scrubRequest.current = undefined
  }
  useLayoutEffect(() => {
    window.addEventListener('blur', cancelScrub)
    return () => {
      window.removeEventListener('blur', cancelScrub)
      cancelScrub()
    }
  }, [doc, scale])
  function seek(strip: HTMLDivElement, clientX: number) {
    const rect = strip.getBoundingClientRect()
    if (!rect.width) return
    const x = ((clientX - rect.left) * strip.offsetWidth) / rect.width
    const target = clamp(Math.round(x / scale), 0, Math.max(0, length - 1))
    if (target !== play.frame() || play.rewind() !== undefined) play.seek(doc, target)
  }
  function queueScrub(
    strip: HTMLDivElement,
    pointerId: number,
    previous = performance.now(),
    edgeScroll = createEdgeScroll(),
  ) {
    scrubRequest.current = nextLoopFrame((now) => {
      scrubRequest.current = undefined
      const viewport = scroll.current
      if (!viewport || !strip.hasPointerCapture(pointerId)) return
      const moved = edgeScroll(viewport, scrubX.current, Math.max(1, now - previous))
      seek(strip, scrubX.current)
      if (moved) queueScrub(strip, pointerId, now, edgeScroll)
    })
  }
  const pendingLeft = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (pendingLeft.current === null || !scroll.current) return
    scroll.current.scrollLeft = pendingLeft.current
    pendingLeft.current = null
  }, [zoom])
  const wheel = useEffectEvent((event: WheelEvent) => {
    const viewport = scroll.current
    if (!viewport || (!event.ctrlKey && !event.metaKey && !event.altKey)) return
    event.preventDefault()
    const x = event.clientX - viewport.getBoundingClientRect().left
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
    setZoom(settings.getState().zoom * 2 ** (-delta / 240), x)
  })
  useEffect(() => {
    const node = scroll.current
    const zoomAtPointer = (e: WheelEvent) => wheel(e)
    node?.addEventListener('wheel', zoomAtPointer, { passive: false })
    return () => node?.removeEventListener('wheel', zoomAtPointer)
  }, [])
  function setZoom(value: number, x?: number) {
    const next = clamp(value, 0.25, 32)
    const viewport = scroll.current
    const current = settings.getState().zoom
    if (next === current) return
    if (viewport) {
      const left = pendingLeft.current ?? viewport.scrollLeft
      const cursor = x === undefined ? play.frame() * scale * (current / zoom) : left + x
      const anchor = clamp(cursor - left, 0, viewport.clientWidth)
      const target = Math.max(0, (cursor * next) / current - anchor)
      if (next === zoom) {
        viewport.scrollLeft = target
        pendingLeft.current = null
      } else {
        pendingLeft.current = target
      }
    }
    settings.setState({ zoom: next })
  }
  function begin(e: PointerEvent<HTMLButtonElement>, clip: VideoClip) {
    if (e.button !== 0) return
    e.stopPropagation()
    if (cancelGesture.current) return
    play.pause()
    const target = e.currentTarget
    const { handle, frame } = (e.target as HTMLElement).dataset
    const point = frame === undefined ? null : Number(frame)
    const bounds = point === null ? null : pointBounds(clip, point)
    let destination = point
    const edge = handle === 'left' || handle === 'right' ? handle : 'move'
    if (edge === 'move' && point === null && (e.shiftKey || e.ctrlKey || e.metaKey)) {
      clips.toggle(clip)
      return
    }
    const multiple =
      edge === 'move' && point === null && clips.ids.has(clip.id) && clips.ids.size > 1
    const atStart = play.frame()
    if (point !== null) {
      openInspector(clip, 'content')
      play.seek(doc, clip.start + point)
    } else {
      if (!multiple) select(clip, true)
      if (atStart < clip.start || atStart >= end(clip)) {
        if (clip.scene && edge === 'move')
          play.showPoster(scenePosterFrame(clip, doc.fps), clip.start)
        else play.seek(doc, clip.start)
      }
    }
    if (clipLocked(doc, clip) || (multiple && clips.locked)) return
    const strip = target.closest<HTMLElement>('.kv-strip')!
    const ratio = strip.offsetWidth / strip.getBoundingClientRect().width
    const sceneIndex =
      !multiple &&
      !clip.group &&
      point === null &&
      clip.track === 'main' &&
      edge === 'move' &&
      magnetic &&
      !e.altKey
        ? scenes.findIndex((s) => s.first.shot === clip.shot && s.pieces === 1)
        : -1
    const cursor = play.frame()
    const previewFrame = (project: VideoProject) => {
      if (destination !== null) return clip.start + destination
      const edited = project.clips.find((entry) => entry.id === clip.id)!
      if (edge === 'right') return end(edited) - 1
      if (edge === 'left') return edited.start
      return edited.start + cursor - clip.start
    }
    const original = edge === 'right' ? end(clip) : clip.start
    const origin = e.clientX
    const left = scroll.current!.scrollLeft
    target.setPointerCapture(e.pointerId)
    let next: VideoProject | null = null
    let lastIndex = sceneIndex
    let cancelFrame: (() => void) | undefined
    const set =
      clip.group && !multiple
        ? new Set(doc.clips.filter((c) => c.group === clip.group).map((c) => c.id))
        : clips.ids
    const atPointer = (x: number, y: number) => {
      const offset = (x - origin) * ratio + (scroll.current?.scrollLeft ?? left) - left
      if (point !== null && bounds) {
        const at = clamp(point + Math.round(offset / scale), bounds.min, bounds.max)
        if (at === destination) return next ?? doc
        destination = at
        return at === point ? doc : patch(doc, clip.id, { keyframes: movePoint(clip, point, at) })
      }
      if (edge === 'move' && (multiple || clip.group))
        return moveClips(doc, set, Math.round(offset / scale), snap ? 6 / scale : 0, cursor)
      if (sceneIndex >= 0 && scenes.length > 1) {
        const frame = ((x - strip.getBoundingClientRect().left) * ratio) / scale
        const index = clamp(
          scenes.findLastIndex((s) => s.start <= frame),
          0,
          scenes.length - 1,
        )
        if (index === lastIndex) return next ?? doc
        lastIndex = index
        return moveShot(doc, clip.shot!, index - sceneIndex)
      }
      const position = original + Math.round(offset / scale)
      const lane =
        edge === 'move'
          ? (document
              .elementsFromPoint(x, y)
              .find((node) => node.classList.contains('kv-row') && strip.contains(node)) as
              HTMLElement | undefined)
          : undefined
      const track = lane?.dataset.track as VideoTrack | undefined
      const base = track && canTransfer(clip, track) ? transfer(doc, clip, track) : doc
      return trimClip(
        base,
        clip,
        edge,
        position,
        snap ? 6 / scale : 0,
        cursor,
        magnetic && !e.altKey,
      )
    }
    const edgeScroll = createEdgeScroll()
    let pointerX = origin
    let pointerY = e.clientY
    let previous = 0
    const move = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== e.pointerId) return
      pointerX = event.clientX
      pointerY = event.clientY
      if (cancelFrame || (!next && Math.hypot(pointerX - origin, pointerY - e.clientY) < 3)) return
      setMoving(clip.id)
      previous = performance.now()
      cancelFrame = nextLoopFrame(updateDrag)
    }
    const updateDrag = (now: number) => {
      const viewport = scroll.current
      const moved = viewport && edgeScroll(viewport, pointerX, Math.max(1, now - previous))
      previous = now
      cancelFrame = moved ? nextLoopFrame(updateDrag) : undefined
      const pending = atPointer(pointerX, pointerY)
      if (pending === next) return
      next = pending
      if (videoChangeProblem(doc, next)) {
        drag(null)
        return
      }
      if (destination !== null) setMovingPoint(destination)
      const edited = next.clips.find((c) => c.id === clip.id)!
      const edges =
        edge === 'left'
          ? [edited.start]
          : edge === 'right'
            ? [end(edited)]
            : [edited.start, end(edited)]
      setGuideFrame(
        snap
          ? edges.find(
              (n) =>
                n === cursor ||
                doc.markers?.includes(n) ||
                beatTargets(doc, n, clip).includes(n) ||
                doc.clips.some((c) => c.id !== clip.id && (n === c.start || n === end(c))),
            )
          : undefined,
      )
      play.seek(next, previewFrame(next))
      drag(next === doc ? null : next)
    }
    const cancel = () => finish(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    const release = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== e.pointerId) return
      if (cancelFrame && event.type === 'pointerup') next = atPointer(event.clientX, event.clientY)
      finish(event.type === 'pointerup')
    }
    const finish = (commit: boolean) => {
      cancelFrame?.()
      target.removeEventListener('pointermove', move)
      target.removeEventListener('lostpointercapture', release)
      target.removeEventListener('pointerup', release)
      target.removeEventListener('pointercancel', release)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      cancelGesture.current = null
      if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId)
      setMovingPoint(undefined)
      setGuideFrame(undefined)
      setMoving('')
      drag(null)
      if (!next) return
      if (next === doc || !commit || !apply(next)) {
        play.seek(doc, cursor)
        return
      }
      play.seek(next, previewFrame(next))
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('lostpointercapture', release)
    target.addEventListener('pointerup', release)
    target.addEventListener('pointercancel', release)
    cancelGesture.current = cancel
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
  }
  return (
    <section className="kv-timeline" data-dropping={draggingMedia || undefined}>
      <TimelineTools
        historyControls={historyControls}
        script={script}
        settings={settings}
        setZoom={setZoom}
        fit={() => {
          setZoom(1)
          fitHeight()
        }}
        shotCount={sceneNumbers.size}
      />
      <div className="kv-tracks">
        <div ref={labels} className="kv-labels">
          <div className="kv-ruler">
            <Tool
              label={t(allTracks ? 'lessTracks' : 'moreTracks')}
              icon={Layers01Icon}
              disabled={draggingMedia}
              active={allTracks || draggingMedia}
              action={() => settings.setState({ allTracks: !allTracks })}
            >
              <span>{t('trackList')}</span>
            </Tool>
          </div>
          {rows.map(({ track, style }) => (
            <TrackHeader settings={settings} key={track} track={track} style={style} />
          ))}
        </div>
        <div
          className="kv-scroll"
          ref={scroll}
          onScroll={(e) => {
            const root = e.currentTarget
            settings.setState({ left: root.scrollLeft, top: root.scrollTop })
            if (labels.current) labels.current.scrollTop = root.scrollTop
            if (Math.abs(root.scrollLeft - view.left) > 100)
              setView({ left: root.scrollLeft, width: root.clientWidth })
          }}
        >
          <div
            style={{ width }}
            className="kv-strip"
            tabIndex={-1}
            data-scrubbing={scrubbing || undefined}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.currentTarget.focus({ preventScroll: true })
              e.currentTarget.setPointerCapture(e.pointerId)
              if (!marquee.start(e)) {
                play.pause()
                setScrubbing(true)
                seek(e.currentTarget, e.clientX)
              }
            }}
            onPointerUp={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              cancelScrub()
              if (marquee.finish(e) || scrubbing) seek(e.currentTarget, e.clientX)
            }}
            onLostPointerCapture={(e) => {
              if (e.currentTarget === e.target) {
                cancelScrub()
                marquee.cancel()
                setScrubbing(false)
              }
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId) || marquee.move(e)) return
              scrubX.current = e.clientX
              if (scrubRequest.current !== undefined) return
              queueScrub(e.currentTarget, e.pointerId)
            }}
          >
            <div
              className="kv-ruler"
              style={{ '--kv-tick': (step * scale) / 5 + 'px' } as CSSProperties}
            >
              <Markers scale={scale} start={start} finish={finish} />
              {ticks.map((f) => (
                <span key={f} style={{ left: f * scale }}>
                  {videoTime(f, doc.fps, step < doc.fps)}
                </span>
              ))}
            </div>
            {rows.map(({ track, lanes, count, style }) => (
              <div
                className="kv-row"
                data-track={track}
                key={track}
                data-hidden={doc.hidden?.includes(track) || undefined}
                data-locked={doc.locked.includes(track) || undefined}
                style={style}
              >
                {visible
                  .filter((clip) => clip.track === track)
                  .map((clip) => {
                    const asset = assets.get(clip.asset ?? '')
                    const waveform = isSound(track) ? clipPeaks(clip, peaks) : undefined
                    const frames = waveform ? sourceLength(doc, clip) : undefined
                    const label =
                      (clip.sound && resourceNames.sounds[clip.sound]) ||
                      clip.scene?.title ||
                      clip.text ||
                      asset?.name ||
                      clip.prompt ||
                      t(clip.scene?.kind ?? 'blank')
                    return (
                      <ClipMenu key={clip.id} clip={clip} magnetic={magnetic}>
                        <button
                          type="button"
                          className="kv-clip"
                          aria-label={label}
                          data-id={clip.id}
                          data-moving={moving === clip.id || undefined}
                          aria-pressed={clips.ids.has(clip.id)}
                          data-group={clip.group}
                          title={
                            label +
                            ' · ' +
                            videoTime(clip.start, doc.fps) +
                            ' – ' +
                            videoTime(end(clip), doc.fps)
                          }
                          style={{
                            ...(count > 1 && {
                              top:
                                'calc(' +
                                ((lanes.get(clip.id) ?? 0) * 100) / count +
                                '% + var(--spacing))',
                              height: 'calc(' + 100 / count + '% - 2 * var(--spacing))',
                              bottom: 'auto',
                            }),
                            left: clip.start * scale,
                            width: Math.max(3, clip.duration * scale - 1),
                          }}
                          onPointerDown={(e) => begin(e, clip)}
                          onDoubleClick={(event) => {
                            if ((event.target as HTMLElement).dataset.frame !== undefined) return
                            const bounds = event.currentTarget.getBoundingClientRect()
                            const offset = Math.floor(
                              ((event.clientX - bounds.left) * clip.duration) / bounds.width,
                            )
                            play.seek(doc, clamp(clip.start + offset, clip.start, end(clip) - 1))
                          }}
                          onClick={(e) => {
                            if (!e.detail) select(clip)
                          }}
                        >
                          {clip.scene ? (
                            <span className="kv-clip-scene">
                              <span className="kv-artwork" aria-hidden>
                                <SceneArtwork scene={clip.scene} />
                              </span>
                              <span className="kv-clip-info">
                                <span className="kv-clip-name truncate">{label}</span>
                                <span className="kv-clip-detail">
                                  <span className="truncate">{t(clip.scene.kind)}</span>
                                  <span>{Number((clip.duration / doc.fps).toFixed(2))}s</span>
                                </span>
                              </span>
                            </span>
                          ) : asset &&
                            posters[asset.id] &&
                            (track === 'main' || track === 'overlay') ? (
                            <Filmstrip
                              asset={asset}
                              number={
                                clip.track === 'main' ? sceneNumbers.get(clip.shot) : undefined
                              }
                              clip={clip}
                              scale={scale}
                              start={start}
                              finish={finish}
                            />
                          ) : frames && waveform ? (
                            <Waveform
                              data={waveform}
                              fps={doc.fps}
                              frames={frames}
                              clip={clip}
                              width={clip.duration * scale}
                            />
                          ) : (
                            <span className="truncate">{label}</span>
                          )}
                          <i
                            data-handle="left"
                            title={
                              videoTime(clip.start, doc.fps) +
                              (track === 'main' && magnetic ? ' · ' + t('magneticTrim') : '')
                            }
                          />
                          <i
                            data-handle="right"
                            title={
                              videoTime(end(clip), doc.fps) +
                              (track === 'main' && magnetic ? ' · ' + t('magneticTrim') : '')
                            }
                          />
                          {!!clip.keyframes?.length && <PointMarkers clip={clip} />}
                          {moving === clip.id && (
                            <span className="kv-trim-clock">
                              {movingPoint === undefined
                                ? videoTime(clip.start, doc.fps) +
                                  ' – ' +
                                  videoTime(end(clip), doc.fps)
                                : videoTime(clip.start + movingPoint, doc.fps)}
                            </span>
                          )}
                        </button>
                      </ClipMenu>
                    )
                  })}
                {track === 'main' && count === 1 && !doc.hidden?.includes(track) && (
                  <TransitionButtons
                    start={start}
                    finish={finish}
                    scale={scale}
                    open={(clip) => openInspector(clip, 'motion')}
                  />
                )}
              </div>
            ))}
            {measured && (
              <Cursor
                scale={scale}
                play={play}
                dragging={!!moving || scrubbing}
                settings={settings}
                width={view.width}
              />
            )}
            <div ref={marquee.box} className="kv-marquee" hidden aria-hidden />
            {guideFrame !== undefined && (
              <div className="kv-snap-line" style={{ left: guideFrame * scale }} aria-hidden />
            )}
            <div ref={guide} className="kv-insertion" hidden aria-hidden />
          </div>
        </div>
      </div>
    </section>
  )
}
