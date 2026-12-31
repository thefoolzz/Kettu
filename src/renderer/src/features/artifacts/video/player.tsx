import { MediaRange } from '@renderer/components/media-range'
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import { Player } from '@remotion/player'
import {
  PlayIcon,
  PauseIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  PreviousIcon,
  NextIcon,
  VideoReplayIcon,
  ArrowShrink01Icon,
  FullScreenIcon,
  VolumeHighIcon,
  VolumeOffIcon,
  MessageAdd01Icon,
  FolderOpenIcon,
  Film01Icon,
  TextIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  clipLocked,
  MAX_KEYFRAMES,
  videoLength,
  videoTime,
  videoSize,
  type VideoProject,
} from '@shared/video'
import {
  Empty,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
} from '@renderer/components/ui/empty'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Button } from '@renderer/components/ui/button'
import { Choice, Tool } from './controls'
import { toast } from '@renderer/components/ui/toast'
import { canRecordPoint, recordTransform, transformAt } from '@shared/video/animation'
import { LayerHandles } from './layer-handles'
import { useWorkspace } from './context'
import { adjacentCut, clamp, patch, defaultAt, end, mainClips } from '@shared/video/operations'
import { useFrame } from './state/transport'
import { VideoComposition } from './composition'

function Scrubber({ duration }: { duration: number }) {
  const { play, doc } = useWorkspace()
  const frame = useFrame(play)
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const seek = (n: number) => {
    play.pause()
    play.seek(doc, n)
  }
  return (
    <>
      <MediaRange
        aria-label={t('scrub')}
        aria-valuetext={videoTime(frame, doc.fps)}
        className="kv-scrub"
        min={0}
        max={duration - 1}
        value={frame}
        onChange={(e) => seek(e.currentTarget.valueAsNumber)}
      />
      <span className="kv-clock">
        {videoTime(frame, doc.fps)}
        <span className="text-tertiary kv-total"> / {videoTime(duration, doc.fps)}</span>
      </span>
    </>
  )
}

function Playback({
  doc,
  rate,
  setRate,
  full,
  toggleScreen,
}: {
  doc: VideoProject
  rate: string
  setRate: (rate: string) => void
  full: boolean
  toggleScreen: () => void
}) {
  const { play, select, reference, selected } = useWorkspace()
  const playing = useStore(play.store, (s) => s.playing)
  const muted = useStore(play.store, (s) => s.muted)
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const duration = useMemo(() => videoLength(doc), [doc])
  const main = useMemo(() => mainClips(doc), [doc])
  const atStart = useStore(play.store, (s) => s.frame === 0)
  const atEnd = useStore(play.store, (s) => s.frame >= duration - 1)
  const clipAt = (frame: number) => {
    const active = (clip: VideoProject['clips'][number]) =>
      clip.start <= frame && frame < end(clip) && !doc.hidden?.includes(clip.track)
    return selected && active(selected)
      ? selected
      : (main.findLast(active) ?? doc.clips.findLast(active))
  }
  const canQuote = useStore(play.store, ({ frame }) => !!clipAt(frame))
  const seek = (frame: number) => {
    play.pause()
    play.seek(doc, frame)
  }
  const atLastFrame = !playing && atEnd
  return (
    <div className="kv-playback">
      <Scrubber duration={duration} />
      <div className="kv-transport">
        <Tool
          label={t('prevCut')}
          icon={PreviousIcon}
          disabled={atStart}
          action={() => seek(adjacentCut(doc, play.frame(), -1))}
        />
        <Tool
          label={t('prev')}
          icon={ArrowLeft01Icon}
          disabled={atStart}
          action={() => seek(play.frame() - 1)}
        />
        <Tool
          label={t(playing ? 'pause' : atLastFrame ? 'playFromStart' : 'play')}
          icon={playing ? PauseIcon : atLastFrame ? VideoReplayIcon : PlayIcon}
          action={() => {
            if (atLastFrame) seek(0)
            play.toggle()
          }}
          primary
        />
        <Tool
          label={t('next')}
          icon={ArrowRight01Icon}
          disabled={atEnd}
          action={() => seek(play.frame() + 1)}
        />
        <Tool
          label={t('nextCut')}
          icon={NextIcon}
          disabled={atEnd}
          action={() => seek(adjacentCut(doc, play.frame(), 1))}
        />
      </div>
      <div className="kv-play-tools">
        {!full && (
          <Choice
            value={rate}
            label={t('speed')}
            items={['0.5', '0.75', '1', '1.25', '1.5', '2']}
            display={(value) => value + '×'}
            onChange={setRate}
          />
        )}
        <Tool
          label={t(muted ? 'unmutePreview' : 'mutePreview')}
          icon={muted ? VolumeOffIcon : VolumeHighIcon}
          action={play.toggleMute}
          active={muted}
        />
        <Tool
          label={t(full ? 'exitFullScreen' : 'fullScreen')}
          icon={full ? ArrowShrink01Icon : FullScreenIcon}
          action={toggleScreen}
        />
        {!full && (
          <Tool
            label={t('quoteFrame')}
            icon={MessageAdd01Icon}
            disabled={!canQuote}
            action={() => {
              const here = clipAt(play.frame())
              if (!here) return
              select(here, true)
              reference(play.frame(), here)
            }}
          />
        )}
      </div>
    </div>
  )
}
export function Preview({
  header,
  project,
  ready,
  editing,
  editable,
  script,
  edit,
  drag,
}: {
  drag?: (doc: VideoProject | null) => void
  header: ReactNode
  project: VideoProject
  ready: boolean
  editing: boolean
  editable: boolean
  script: () => void
  edit: () => void
}) {
  const { sources, play, importMedia, apply, select } = useWorkspace()
  const stage = useRef<HTMLElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({})
  const [rate, setRate] = useState('1')
  const [full, setFull] = useState(false)
  useEffect(() => {
    const sync = () => setFull(!!stage.current && document.fullscreenElement === stage.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  const toggleScreen = () => {
    if (full) void document.exitFullscreen().catch(() => setFull(false))
    else void stage.current?.requestFullscreen().catch(() => setFull(false))
  }
  function moveLayer(e: PointerEvent<HTMLDivElement>) {
    if (!drag || full || e.button !== 0) return
    const layer = (e.target as HTMLElement).closest<HTMLElement>('[data-video-layer]')
    const clip = layer && project.clips.find((c) => c.id === layer.dataset.videoLayer)
    if (!clip) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.focus({ preventScroll: true })
    select(clip, true)
    if (clipLocked(project, clip)) return
    const root = e.currentTarget
    const { width, height } = root.getBoundingClientRect()
    const { clientX, clientY } = e
    const resizing = layer?.dataset.resize
    const bounds = layer?.parentElement?.getBoundingClientRect()
    const centerX = bounds ? bounds.left + bounds.width / 2 : 0
    const centerY = bounds ? bounds.top + bounds.height / 2 : 0
    const distanceToCenter = (x: number, y: number) => {
      if (resizing === 'w' || resizing === 'e') return Math.abs(x - centerX)
      if (resizing === 'n' || resizing === 's') return Math.abs(y - centerY)
      return Math.hypot(x - centerX, y - centerY)
    }
    const radius = Math.max(1, distanceToCenter(clientX, clientY))
    const rect = layer!.getBoundingClientRect()
    const canvas = root.getBoundingClientRect()
    let next: VideoProject | null = null
    let raf = 0
    play.pause()
    const frame = play.frame() - clip.start
    if (frame < 0 || frame >= clip.duration) return
    if (!canRecordPoint(clip, frame)) {
      toast(t('pointLimit', { count: MAX_KEYFRAMES }), undefined, { tone: 'warning' })
      return
    }
    root.setPointerCapture(e.pointerId)
    const { x: initialX, y: initialY, scale: initialScale } = transformAt(clip, frame)
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      const dx = ev.clientX - clientX
      const dy = ev.clientY - clientY
      if (!next && Math.hypot(dx, dy) < 3) return
      if (resizing) {
        const distance = distanceToCenter(ev.clientX, ev.clientY)
        const scale = clamp(Math.round((initialScale * distance) / radius), 1, 500)
        next =
          scale === initialScale
            ? null
            : patch(project, clip.id, recordTransform(clip, frame, { scale }))
      } else {
        const lines: { x?: number; y?: number } = {}
        function position(
          axis: 'x' | 'y',
          initial: number,
          delta: number,
          span: number,
          offset: number,
          length: number,
        ) {
          if (!ev.altKey) {
            const anchors = [
              [0, offset],
              [50, offset + length / 2],
              [100, offset + length],
            ]
            for (const [percent, point] of anchors) {
              const diff = (span * percent) / 100 - point - delta
              if (Math.abs(diff) <= 5) {
                lines[axis] = percent
                delta += diff
                break
              }
            }
          }
          return clamp(Math.round(initial + (delta * 100) / span), -150, 150)
        }
        const x = position('x', initialX, dx, width, rect.left - canvas.left, rect.width)
        const y = position('y', initialY, dy, height, rect.top - canvas.top, rect.height)
        setGuides(lines)
        next =
          x === initialX && y === initialY
            ? null
            : patch(
                project,
                clip.id,
                recordTransform(clip, frame, {
                  ...(x === initialX ? {} : { x }),
                  ...(y === initialY ? {} : { y }),
                }),
              )
      }
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0
          drag?.(next)
        })
    }
    const release = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerup', release)
      root.removeEventListener('lostpointercapture', release)
      cancelAnimationFrame(raf)
      setGuides({})
      drag?.(null)
      if (next && ev.type === 'pointerup') apply(next)
    }
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerup', release)
    root.addEventListener('lostpointercapture', release)
  }
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { attach, frame } = play
  const props = useMemo(() => ({ project, sources }), [project, sources])
  const duration = videoLength(project)
  const size = videoSize(project.ratio)
  return (
    <section className="kv-stage" ref={stage}>
      {!full && header}
      {!ready ? (
        <Skeleton className="size-full" />
      ) : duration ? (
        <>
          <div className="kv-picture">
            <div
              ref={screen}
              className="kv-screen"
              tabIndex={-1}
              data-editing={(!!drag && !full) || undefined}
              onPointerDownCapture={moveLayer}
              onClickCapture={(e) => {
                if (drag && !full && (e.target as HTMLElement).closest('[data-video-layer]'))
                  e.stopPropagation()
              }}
              style={{
                aspectRatio: size.width / size.height,
                width: `min(100%, ${(size.width / size.height) * 100}cqh)`,
              }}
            >
              <Player
                ref={attach}
                component={VideoComposition}
                numberOfSharedAudioTags={0}
                inputProps={props}
                compositionWidth={size.width}
                compositionHeight={size.height}
                durationInFrames={duration}
                fps={project.fps}
                playbackRate={Number(rate)}
                initialFrame={defaultAt(project, frame())}
                moveToBeginningWhenEnded={false}
                style={{ width: '100%', height: '100%' }}
                clickToPlay
                doubleClickToFullscreen={false}
                errorFallback={() => <div className="kv-info">{t('decode')}</div>}
              />
              {drag && !full && <LayerHandles screen={screen} />}
              {guides.x !== undefined && (
                <span className="kv-align" data-axis="x" style={{ left: guides.x + '%' }} />
              )}
              {guides.y !== undefined && (
                <span className="kv-align" data-axis="y" style={{ top: guides.y + '%' }} />
              )}
            </div>
          </div>
          <Playback
            doc={project}
            rate={rate}
            setRate={setRate}
            full={full}
            toggleScreen={toggleScreen}
          />
        </>
      ) : (
        <Empty className="m-auto flex-none gap-3 p-2">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={Film01Icon} strokeWidth={1.9} size={24} />
            </EmptyMedia>
            <EmptyTitle>{t('startTitle')}</EmptyTitle>
            <EmptyDescription>{t(editable ? 'managed' : 'empty')}</EmptyDescription>
          </EmptyHeader>
          {editing ? (
            <EmptyContent className="flex-row justify-center">
              <Tool label={t('import')} action={importMedia} icon={FolderOpenIcon} primary>
                {t('import')}
              </Tool>
              <Tool label={t('script')} action={script} icon={TextIcon}>
                {t('script')}
              </Tool>
            </EmptyContent>
          ) : (
            editable && (
              <Button size="sm" onClick={edit}>
                {t('edit')}
              </Button>
            )
          )}
        </Empty>
      )}
    </section>
  )
}
