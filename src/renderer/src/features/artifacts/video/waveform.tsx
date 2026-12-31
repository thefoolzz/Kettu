import { useMemo } from 'react'
import type { VideoClip } from '@shared/video'

export function Waveform({
  data,
  frames,
  clip,
  width = 126,
}: {
  data: number[]
  frames: number
  clip?: VideoClip
  width?: number
}) {
  const path = useMemo(() => {
    const columns = Math.min(2000, Math.ceil(width / 3))
    const start = ((clip?.trim ?? 0) * data.length) / frames
    const step =
      ((clip?.sourceDuration ?? clip?.duration ?? frames) * data.length) / (frames * columns)
    let path = ''
    for (let i = 0; i < columns; i++) {
      const left = start + i * step
      let height = 4
      for (let j = Math.floor(left); j < Math.ceil(left + step); j++)
        height = Math.max(height, data[j] ?? 0)
      path += 'M' + (i * 3 + 1) + ' ' + (255 - height) + 'v' + 2 * height
    }
    return { path, width: columns * 3 }
  }, [clip?.duration, clip?.sourceDuration, clip?.trim, frames, data, width])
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
    </svg>
  )
}
