import { memo, useMemo, type CSSProperties } from 'react'
import {
  AbsoluteFill,
  Freeze,
  Html5Audio,
  Img,
  OffthreadVideo,
  Sequence,
  useCurrentFrame,
  useRemotionEnvironment,
  useVideoConfig,
} from 'remotion'
import {
  isSound,
  isText,
  TRACKS,
  VIDEO_PALETTE,
  type VideoClip,
  type VideoProject,
} from '@shared/video'
import { transformAt } from '@shared/video/animation'
import { mixedVolume, voiceIntervals } from '@shared/video/audio'
import { findSound, soundFrames, soundKey } from '@shared/video/audio-catalog'
import {
  transitionSources,
  transitionProgress,
  type VideoTransition,
} from '@shared/video/transitions'
import { sceneFrame } from '@shared/video/scenes'
import { clamp, end, mainClips, playbackRate, sourceFrames } from '@shared/video/timing'
import { transitionStyle } from './transition-style'
import { animatedPose } from '@shared/video/visual-motion'
import { VisualFrame } from './visual-frame'
import { InVideoComposition } from './film-photos'
import { TextLayer } from './text-layer'
import { SceneArtwork } from './scene-artwork'

export type VideoInput = {
  project: VideoProject
  sources: Record<string, string>
  projectFps?: VideoProject['fps']
  transparent?: boolean
  minimumFrames?: number
}

// Lay out the next shot before the cut. Visibility also hides children of display: contents.
const mediaLayout = {
  style: { display: 'contents' },
  styleWhilePremounted: { visibility: 'hidden' },
} as const

function envelope(clip: VideoClip, frame: number): number {
  return Math.min(
    1,
    clip.fadeIn ? (frame + (clip.fadeInOffset ?? 0)) / clip.fadeIn : 1,
    clip.fadeOut ? (clip.duration - 1 - frame + (clip.fadeOutOffset ?? 0)) / clip.fadeOut : 1,
  )
}

function Layer({
  clip: first,
  src,
  still,
  voice = [],
  frames,
  pieces,
  preroll = 0,
}: {
  clip: VideoClip
  src?: string
  still: boolean
  voice?: ReturnType<typeof voiceIntervals>
  frames?: number
  pieces?: VideoClip[]
  preroll?: number
}) {
  const elapsedFrames = useCurrentFrame() - preroll
  const at = first.start + elapsedFrames
  const clip = pieces?.findLast((piece) => piece.start <= at) ?? first
  const frame = Math.max(0, at - clip.start)
  const { fps } = useVideoConfig()
  const pose = transformAt(clip, frame)
  const anim = animatedPose(clip, frame, fps)
  pose.x += anim.x
  pose.y += anim.y
  pose.rotation += anim.rotation
  pose.scale *= anim.scale
  pose.opacity *= anim.alpha
  const elapsed = frame + (clip.motionWindow?.offset ?? 0)
  const duration = clip.motionWindow?.duration ?? clip.duration
  const t = Math.min(1, elapsed / Math.max(1, duration - 1))
  const intro = Math.min(1, elapsed / Math.min(fps * 0.45, duration * 0.5))
  const strength = (clip.strength ?? 12) / 100
  const motion = clip.motion
  const zoom =
    1 + strength * (motion === 'push' ? t : motion === 'pull' ? 1 - t : motion === 'pan' ? 1 : 0)
  const x = pose.x + (motion === 'pan' ? (t - 0.5) * strength * 100 : 0)
  const y = pose.y + (motion === 'rise' ? 10 * (1 - intro) ** 2 : 0)
  const alpha = envelope(clip, frame) * (motion === 'fade' || motion === 'rise' ? intro : 1)
  const style: CSSProperties = {
    transform: `translate(${x}%,${y}%) rotate(${pose.rotation}deg) scale(${(zoom * pose.scale) / 100})`,
    opacity: (pose.opacity / 100) * alpha,
    filter: anim.blur ? `blur(${anim.blur}px)` : undefined,
    clipPath: clip.crop ? `inset(${clip.crop}%)` : undefined,
  }
  const volume = (f: number) =>
    clamp((mixedVolume(clip, f, fps, voice) / 100) * envelope(clip, f), 0, 1) *
    10 ** ((clip.gain ?? 0) / 20)
  const sound = {
    trimBefore: first.trim ?? 0,
    playbackRate: playbackRate(clip),
    volume: pieces || preroll ? () => volume(frame) : volume,
    muted: elapsedFrames < 0 || !!clip.muted,
    pauseWhenBuffering: true,
    allowAmplificationDuringRender: true,
    useWebAudioApi: isSound(clip.track) || !!clip.gain,
    crossOrigin: 'anonymous' as const,
  }
  if (isSound(clip.track)) {
    if (!src) return null
    if (clip.loop && frames) {
      // Offset only the first pass. A split must resume in the loop, not shorten every iteration.
      const trim = sound.trimBefore % frames
      // A native loop can seek back to zero before the timeline reaches its last frame.
      if (trim + sourceFrames(clip) <= frames)
        return <Html5Audio src={src} {...sound} trimBefore={trim} />
      const offset = Math.round(trim / sound.playbackRate)
      return (
        <Sequence from={-offset} layout="none">
          <Html5Audio
            {...sound}
            src={src}
            trimBefore={0}
            trimAfter={frames}
            loop
            loopVolumeCurveBehavior="extend"
            volume={() => volume(frame)}
          />
        </Sequence>
      )
    }
    return <Html5Audio src={src} {...sound} />
  }
  const wrap = (content: React.ReactNode) =>
    clip.grade || clip.effects?.length ? (
      <VisualFrame clip={clip} frame={frame} fps={fps}>
        {content}
      </VisualFrame>
    ) : (
      content
    )
  if (isText(clip.track)) return wrap(<TextLayer clip={clip} frame={frame} style={style} />)
  if (clip.scene) {
    return wrap(
      <AbsoluteFill data-video-layer={clip.id} style={style}>
        <AbsoluteFill style={{ transform: clip.flipX ? 'scaleX(-1)' : undefined }}>
          <SceneArtwork scene={clip.scene} {...sceneFrame(clip, frame, fps)} />
        </AbsoluteFill>
      </AbsoluteFill>,
    )
  }
  if (!src) return null
  const media: CSSProperties = {
    width: '100%',
    height: '100%',
    objectFit: clip.fit ?? 'cover',
    maxWidth: 'none',
    transform: clip.flipX ? 'scaleX(-1)' : undefined,
  }
  return wrap(
    <AbsoluteFill data-video-layer={clip.id} style={style}>
      {still ? (
        <Img src={src} style={media} />
      ) : preroll ? (
        <Sequence from={elapsedFrames < 0 ? 0 : preroll} layout="none">
          <OffthreadVideo src={src} {...sound} style={media} />
        </Sequence>
      ) : (
        <OffthreadVideo src={src} {...sound} style={media} />
      )}
    </AbsoluteFill>,
  )
}

const HeldFrame = memo(function HeldFrame({
  clip,
  src,
  still,
}: {
  clip: VideoClip
  src?: string
  still: boolean
}) {
  const silent = useMemo(() => ({ ...clip, muted: true }), [clip])
  return (
    <Freeze frame={clip.duration - 1}>
      <Layer clip={silent} src={src} still={still} />
    </Freeze>
  )
})

function Transition({
  clip,
  preroll,
  transition,
  assets,
  sources,
  children,
}: {
  clip: VideoClip
  transition: VideoTransition
  preroll: number
  assets: Map<string, VideoProject['assets'][number]>
  sources: VideoInput['sources']
  children: React.ReactNode
}) {
  const frame = useCurrentFrame() - preroll
  const { previous, kind } = transition
  const progress = transitionProgress(transition, clip.start + frame)
  const asset = previous.asset ? assets.get(previous.asset) : undefined
  const src = asset && Object.hasOwn(sources, asset.id) ? sources[asset.id] : undefined
  const layers = transitionStyle(kind, progress, transition.direction, transition.intensity)
  return (
    <>
      {progress < 1 && (
        <AbsoluteFill style={{ pointerEvents: 'none', ...layers.previous }}>
          <HeldFrame clip={previous} src={src} still={asset?.kind === 'image'} />
        </AbsoluteFill>
      )}
      <AbsoluteFill style={layers.incoming}>{children}</AbsoluteFill>
      {layers.light && <AbsoluteFill style={{ pointerEvents: 'none', ...layers.light }} />}
    </>
  )
}

function Preroll({ frames, children }: { frames: number; children: React.ReactNode }) {
  const hidden = useCurrentFrame() < frames
  return (
    <AbsoluteFill style={{ visibility: hidden ? 'hidden' : undefined }}>{children}</AbsoluteFill>
  )
}

export function VideoComposition({ project, sources, transparent, projectFps }: VideoInput) {
  const { isPlayer } = useRemotionEnvironment()
  const lead = isPlayer ? Math.ceil(project.fps / 2) : 0
  const frame = useCurrentFrame()
  // Keep the next cut premounted without subscribing the entire timeline to each player tick.
  const block = isPlayer ? Math.floor((frame + lead) / project.fps) * project.fps - lead : 0
  return (
    <InVideoComposition value>
      <ClipStack
        project={project}
        sources={sources}
        transparent={transparent}
        start={block}
        until={isPlayer ? block + project.fps + lead : Infinity}
        lead={lead}
        projectFps={projectFps}
      />
    </InVideoComposition>
  )
}

// A razor cut on continuous footage should not restart the media element. Keep each
// piece's transform, volume and selection identity on its own local clock.
function playbackRuns(
  clips: VideoClip[],
  assets: Map<string, VideoProject['assets'][number]>,
  transitions: Map<string, VideoTransition>,
) {
  const runs: { clip: VideoClip; duration: number; pieces?: VideoClip[] }[] = []
  for (const clip of clips) {
    const run = runs.at(-1)
    const last = run?.pieces?.at(-1) ?? run?.clip
    if (
      run &&
      last &&
      clip.track === 'main' &&
      clip.asset &&
      clip.asset === last.asset &&
      assets.get(clip.asset)?.kind === 'video' &&
      end(last) === clip.start &&
      (last.trim ?? 0) + sourceFrames(last) === (clip.trim ?? 0) &&
      playbackRate(last) === playbackRate(clip) &&
      !transitions.has(clip.id) &&
      !last.effects?.length &&
      !clip.effects?.length &&
      !last.grade &&
      !clip.grade &&
      !!last.gain === !!clip.gain
    ) {
      run.pieces ??= [last]
      run.pieces.push(clip)
      run.duration += clip.duration
    } else {
      runs.push({ clip, duration: clip.duration })
    }
  }
  return runs
}

const ClipStack = memo(function ClipStack({
  project,
  projectFps,
  sources,
  transparent,
  start,
  until,
  lead,
}: VideoInput & { start: number; until: number; lead: number }) {
  const assets = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets])
  const transitions = useMemo(() => transitionSources(project), [project])
  const voice = useMemo(() => voiceIntervals(project), [project])
  const runs = useMemo(() => {
    return TRACKS.filter((track) => !project.hidden?.includes(track)).flatMap((track) => {
      if (lead && track === 'main') {
        const main = mainClips(project)
        // Overlapping layers must retain the document's original stacking order.
        if (main.every((c, i) => !i || end(main[i - 1]) <= c.start))
          return playbackRuns(main, assets, transitions)
      }
      return project.clips
        .filter((c) => c.track === track)
        .map((clip) => ({ clip, duration: clip.duration, pieces: undefined }))
    })
  }, [project, lead, assets, transitions])
  return (
    <AbsoluteFill
      data-video-scene=""
      style={{
        backgroundColor: transparent ? 'transparent' : VIDEO_PALETTE.dark,
        overflow: 'hidden',
      }}
    >
      {runs
        .filter(({ clip, duration }) => clip.start < until && clip.start + duration > start)
        .map(({ clip: c, duration, pieces }) => {
          const asset = c.asset ? assets.get(c.asset) : undefined
          const sound = findSound(c.sound)
          const key = sound ? soundKey(sound.id) : asset?.id
          const transition = transitions.get(c.id)
          // Keep one project frame of decoder warm-up at every preview rate. Limit it
          // to the time before this cut, including for clips at the start of a range.
          const preroll =
            lead &&
            c.start > 0 &&
            c.track === 'main' &&
            asset?.kind === 'video' &&
            playbackRate(c) === 1
              ? Math.min(c.start, project.fps / (projectFps ?? project.fps))
              : 0
          const premountFor = asset || sound || transition || c.scene || isText(c.track) ? lead : 0
          const layer = (
            <Layer
              clip={c}
              preroll={preroll}
              pieces={pieces}
              src={key && Object.hasOwn(sources, key) ? sources[key] : undefined}
              voice={voice}
              frames={sound ? soundFrames(sound, project.fps) : asset?.frames}
              still={asset?.kind === 'image'}
            />
          )
          const content = transition ? (
            <Transition
              clip={c}
              preroll={preroll}
              transition={transition}
              assets={assets}
              sources={sources}
            >
              {layer}
            </Transition>
          ) : (
            layer
          )
          return (
            <Sequence
              key={c.id}
              from={c.start - preroll}
              durationInFrames={duration + preroll}
              {...(premountFor
                ? { ...mediaLayout, premountFor: premountFor - preroll }
                : { layout: 'none' as const })}
            >
              {preroll ? <Preroll frames={preroll}>{content}</Preroll> : content}
            </Sequence>
          )
        })}
    </AbsoluteFill>
  )
})
