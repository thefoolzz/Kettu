import { useMemo } from 'react'
import { beatGrid } from '@shared/video/timing'
import { volumeAt } from '@shared/video/audio'
import type { VideoClip } from '@shared/video'

export function Waveform({
  data,
  frames,
  clip,
  width = 126,
  fps = 30,
}: {
  data: number[]
  frames: number
  clip?: VideoClip
  width?: number
  fps?: number
}) {
  const path = useMemo(() => {
    const columns = Math.max(1, Math.min(2000, Math.ceil(width / 3)))
    const start = ((clip?.trim ?? 0) * data.length) / frames
    const step =
      ((clip?.sourceDuration ?? clip?.duration ?? frames) * data.length) / (frames * columns)
    const peak =
      step >= data.length && clip?.loop
        ? data.reduce((max, value) => Math.max(value, max), 4)
        : undefined
    let path = ''
    for (let i = 0; i < columns; i++) {
      const left = start + i * step
      let height = peak ?? 4
      for (
        let j = Math.floor(left);
        !peak && j < Math.min(Math.ceil(left + step), Math.floor(left) + data.length);
        j++
      )
        height = Math.max(height, data[clip?.loop ? j % data.length : j] ?? 0)
      path += 'M' + (i * 3 + 1) + ' ' + (255 - height) + 'v' + 2 * height
    }
    return { path, width: columns * 3 }
  }, [clip?.duration, clip?.sourceDuration, clip?.trim, clip?.loop, frames, data, width])
  const markers = useMemo(() => {
    if (!clip?.beats) return ''
    const grid = beatGrid(clip, fps)
    if (!grid) return ''
    const stride =
      grid.step * Math.max(1, Math.ceil((6 * clip.duration) / (grid.step * path.width)))
    let result = ''
    const first = grid.origin + Math.ceil((clip.start - grid.origin) / stride) * stride
    for (let at = first; at < clip.start + clip.duration; at += stride)
      result += 'M' + ((at - clip.start) * path.width) / clip.duration + ' 0v510'
    return result
  }, [clip, fps, path.width])
  return (
    <svg
      width="100%"
      height="78%"
      preserveAspectRatio="none"
      viewBox={'0 0 ' + path.width + ' 510'}
      aria-hidden
    >
      <path
        d={path.path}
        stroke="var(--lane-color)"
        strokeWidth={1.8}
        opacity={clip?.muted ? 0.3 : 0.85}
      />
      {markers && (
        <path
          d={markers}
          stroke="var(--video-accent)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {!!clip?.volumePoints?.length && (
        <polyline
          fill="none"
          stroke="var(--canvas)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          points={[
            [0, 510 - 5.1 * volumeAt(clip, 0)],
            ...clip.volumePoints
              .filter((p) => p.frame > 0 && p.frame < clip.duration)
              .map((p) => [(path.width * p.frame) / clip.duration, 510 - 5.1 * p.volume]),
            [path.width, 510 - 5.1 * volumeAt(clip, clip.duration - 1)],
          ]
            .map((p) => p.join(','))
            .join(' ')}
        />
      )}
      {clip?.volumePoints
        ?.filter((p) => p.frame >= 0 && p.frame < clip.duration)
        .map((p) => (
          <circle
            key={p.frame}
            cx={(path.width * p.frame) / clip.duration}
            cy={510 - 5.1 * p.volume}
            r={2}
            fill="var(--canvas)"
            stroke="var(--canvas)"
            strokeWidth={4}
            vectorEffect="non-scaling-stroke"
          />
        ))}
    </svg>
  )
}
