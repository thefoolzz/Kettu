import { Composition, registerRoot } from 'remotion'
import { emptyVideo, videoLength, videoSize } from '@shared/video'
import { VideoComposition } from './composition'

export function RenderRoot() {
  return (
    <Composition
      id="KettuVideo"
      component={VideoComposition}
      defaultProps={{ project: emptyVideo(), sources: {} }}
      width={1920}
      height={1080}
      fps={30}
      durationInFrames={1}
      calculateMetadata={({ props }) => ({
        ...videoSize(props.project.ratio),
        fps: props.project.fps,
        durationInFrames: Math.max(1, videoLength(props.project), props.minimumFrames ?? 0),
      })}
    />
  )
}
registerRoot(RenderRoot)
