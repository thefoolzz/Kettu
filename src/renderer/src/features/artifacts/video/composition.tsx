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
  textDefaults,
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
import { sceneEntrance } from '@shared/video/scenes'
import { clamp, playbackRate } from '@shared/video/timing'
import { transitionStyle } from './transition-style'
import { SceneArtwork } from './scene-artwork'

export type VideoInput = { project: VideoProject; sources: Record<string, string> }

// A premounted Sequence needs a wrapper. Keep it out of hit testing for layer selection.
const mediaLayout = {
  style: { display: 'contents' },
  styleWhilePremounted: { display: 'none' },
} as const

function envelope(clip: VideoClip, frame: number): number {
  return Math.min(
    1,
    clip.fadeIn ? (frame + (clip.fadeInOffset ?? 0)) / clip.fadeIn : 1,
    clip.fadeOut ? (clip.duration - 1 - frame + (clip.fadeOutOffset ?? 0)) / clip.fadeOut : 1,
  )
}

function Layer({
  clip,
  src,
  still,
  voice = [],
  frames,
}: {
  clip: VideoClip
  src?: string
  still: boolean
  voice?: ReturnType<typeof voiceIntervals>
  frames?: number
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const pose = transformAt(clip, frame)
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
    clipPath: clip.crop ? `inset(${clip.crop}%)` : undefined,
  }
  const volume = (f: number) =>
    clamp((mixedVolume(clip, f, fps, voice) / 100) * envelope(clip, f), 0, 1) *
    10 ** ((clip.gain ?? 0) / 20)
  const sound = {
    trimBefore: clip.trim ?? 0,
    playbackRate: playbackRate(clip),
    volume,
    muted: clip.muted ?? false,
    pauseWhenBuffering: true,
    allowAmplificationDuringRender: true,
    useWebAudioApi: isSound(clip.track) || !!clip.gain,
    crossOrigin: 'anonymous' as const,
  }
  if (isSound(clip.track)) {
    if (!src) return null
    if (clip.loop && frames) {
      // Offset only the first pass. A split must resume in the loop, not shorten every iteration.
      const offset = Math.round(((clip.trim ?? 0) % frames) / sound.playbackRate)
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
  if (isText(clip.track)) {
    const fontSize = clip.size ?? textDefaults(clip.track).size
    const color = VIDEO_PALETTE[clip.ink ?? 'light']
    const border = clip.ink === 'dark' ? VIDEO_PALETTE.light : VIDEO_PALETTE.dark
    return (
      <AbsoluteFill
        style={{ ...style, justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}
      >
        <div
          style={{
            width: '88%',
            textAlign: clip.align ?? 'center',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere',
            color,
            fontWeight: clip.track === 'subtitle' ? 500 : 700,
            lineHeight: 1.3,
            fontSize,
            fontFamily:
              clip.face === 'serif' ? 'serif' : clip.face === 'mono' ? 'monospace' : 'system-ui',
            WebkitTextStroke: clip.stroke ? `${clip.stroke}px ${border}` : undefined,
            paintOrder: 'stroke fill',
            textShadow: '0 2px 8px ' + VIDEO_PALETTE.shade,
          }}
        >
          <span
            data-video-layer={clip.id}
            style={{
              pointerEvents: 'auto',
              backgroundColor:
                (clip.background ?? clip.track === 'subtitle') ? VIDEO_PALETTE.shade : undefined,
              borderRadius: '0.16em',
              padding: '0.1em 0.25em',
              boxDecorationBreak: 'clone',
            }}
          >
            {clip.text}
          </span>
        </div>
      </AbsoluteFill>
    )
  }
  if (clip.scene) {
    const enter = sceneEntrance(clip, fps)
    const progress = enter ? Math.min(1, (frame + (clip.trim ?? 0)) / enter) : 1
    return (
      <AbsoluteFill data-video-layer={clip.id} style={style}>
        <AbsoluteFill style={{ transform: clip.flipX ? 'scaleX(-1)' : undefined }}>
          <SceneArtwork scene={clip.scene} progress={progress} />
        </AbsoluteFill>
      </AbsoluteFill>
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
  return (
    <AbsoluteFill data-video-layer={clip.id} style={style}>
      {still ? (
        <Img src={src} style={media} />
      ) : (
        <OffthreadVideo src={src} {...sound} style={media} />
      )}
    </AbsoluteFill>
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
  transition,
  assets,
  sources,
  children,
}: {
  clip: VideoClip
  transition: VideoTransition
  assets: Map<string, VideoProject['assets'][number]>
  sources: VideoInput['sources']
  children: React.ReactNode
}) {
  const frame = useCurrentFrame()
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

export function VideoComposition({ project, sources }: VideoInput) {
  const { isPlayer } = useRemotionEnvironment()
  const lead = isPlayer ? Math.ceil(project.fps / 2) : 0
  const assets = useMemo(() => new Map(project.assets.map((a) => [a.id, a])), [project.assets])
  const transitions = useMemo(() => transitionSources(project), [project])
  const voice = useMemo(() => voiceIntervals(project), [project])
  const clips = useMemo(
    () =>
      TRACKS.filter((track) => !project.hidden?.includes(track)).flatMap((track) =>
        project.clips.filter((c) => c.track === track),
      ),
    [project.clips, project.hidden],
  )
  return (
    <AbsoluteFill
      data-video-scene=""
      style={{ backgroundColor: VIDEO_PALETTE.dark, overflow: 'hidden' }}
    >
      {clips.map((c) => {
        const asset = c.asset ? assets.get(c.asset) : undefined
        const sound = findSound(c.sound)
        const key = sound ? soundKey(sound.id) : asset?.id
        const transition = transitions.get(c.id)
        const premountFor = asset || sound || transition || c.scene ? lead : 0
        const layer = (
          <Layer
            clip={c}
            src={key && Object.hasOwn(sources, key) ? sources[key] : undefined}
            voice={voice}
            frames={sound ? soundFrames(sound, project.fps) : asset?.frames}
            still={asset?.kind === 'image'}
          />
        )
        return (
          <Sequence
            key={c.id}
            from={c.start}
            durationInFrames={c.duration}
            {...(premountFor ? { ...mediaLayout, premountFor } : { layout: 'none' as const })}
          >
            {transition ? (
              <Transition clip={c} transition={transition} assets={assets} sources={sources}>
                {layer}
              </Transition>
            ) : (
              layer
            )}
          </Sequence>
        )
      })}
    </AbsoluteFill>
  )
}
