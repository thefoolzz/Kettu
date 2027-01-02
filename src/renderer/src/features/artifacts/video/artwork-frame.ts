import type { CSSProperties } from 'react'
import { VIDEO_PALETTE as paint } from '@shared/video'

// All positions are relative to the shot. Circles use its short side on every ratio.
export function frame(left: number, top: number, width: number, height: number): CSSProperties {
  return {
    position: 'absolute',
    left: left + '%',
    top: top + '%',
    width: width + '%',
    height: height + '%',
  }
}

export const fill: CSSProperties = { position: 'absolute', inset: 0 }
export const center: CSSProperties = { display: 'grid', placeItems: 'center' }
export const shadow = `0 3cqmin 6cqmin ${paint.dark}35`

export function square(x: number, y: number, size: number): CSSProperties {
  return {
    position: 'absolute',
    left: x + '%',
    top: y + '%',
    width: size + 'cqmin',
    height: size + 'cqmin',
    translate: '-50% -50%',
    ...center,
  }
}

// A drag has a stationary hand at both the pickup and the drop.
export function drag(t: number, from: number, to: number) {
  const fraction = Math.max(0, Math.min(1, (t - from) / (to - from)))
  return fraction * fraction * (3 - 2 * fraction)
}
