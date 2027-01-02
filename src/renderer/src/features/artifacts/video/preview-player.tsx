import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Player, type PlayerRef } from '@remotion/player'
import { videoLength, videoSize, type VideoProject } from '@shared/video'
import { resampleVideo } from '@shared/video/render-timing'
import { clamp } from '@shared/video/timing'
import { VideoComposition } from './composition'
import type { Transport } from './state/transport'

/** Keep edit and trim boundaries on project frames, including a template's exclusive end. */
export function PreviewPlayer({
  play,
  project,
  sources,
  fps,
  rate = 1,
  start = 0,
  end,
}: {
  play: Transport
  project: VideoProject
  sources: Record<string, string>
  fps: VideoProject['fps']
  rate?: number
  start?: number
  end?: number
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const size = videoSize(project.ratio)
  const duration = useMemo(() => videoLength(project), [project])
  const multiplier = fps / project.fps
  const connect = useCallback(
    (player: PlayerRef | null) => play.attach(player, multiplier),
    [play, multiplier],
  )
  const preview = useMemo(
    () => resampleVideo(project, fps, 0, duration).project,
    [project, fps, duration],
  )
  const props = useMemo(
    () => ({ project: preview, sources, projectFps: project.fps }),
    [preview, sources, project.fps],
  )
  const until = end ?? duration
  return (
    <Player
      key={multiplier}
      ref={connect}
      component={VideoComposition}
      numberOfSharedAudioTags={0}
      inputProps={props}
      compositionWidth={size.width}
      compositionHeight={size.height}
      durationInFrames={duration * multiplier}
      fps={fps}
      playbackRate={rate}
      inFrame={start * multiplier}
      outFrame={until * multiplier - 1}
      initialFrame={clamp(play.frame(), start, until - 1) * multiplier}
      moveToBeginningWhenEnded={false}
      style={{ width: '100%', height: '100%' }}
      clickToPlay
      doubleClickToFullscreen={false}
      errorFallback={() => <div className="kv-info">{t('decode')}</div>}
    />
  )
}
