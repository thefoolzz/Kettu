import { Easing, interpolate } from 'remotion'
import type { VideoScene } from '@shared/video/scenes'

export interface MotionArtworkProps {
  scene: Extract<VideoScene, { subtitle: string }>
  progress: number
  seconds: number
}

export function reveal(t: number, from = 0, to = 1) {
  return interpolate(t, [from, to], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  })
}

// Keep the same type scale in a portrait composition and in a small storyboard preview.
export function typeSize(text: string, size: number, width: number, lines = 1) {
  const units = Array.from(text).reduce(
    (length, char) => length + (/[0-9.,: -]/.test(char) ? 0.69 : /[a-z]/.test(char) ? 0.7 : 1.04),
    0,
  )
  return 'min(' + size + 'cqmin,' + (width * lines) / Math.max(1, units) + 'cqw)'
}

export function sceneNumber(value: number, progress: number) {
  const digits = Math.min(4, String(value).split('.')[1]?.length ?? 0)
  return (value * progress).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}
