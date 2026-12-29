import type { Crop, Drawing, MaskStep, Point } from './pixels'

export const corners = ['nw', 'ne', 'se', 'sw'] as const
export const handles = ['n', 's', 'e', 'w', ...corners] as const
export type Handle = (typeof handles)[number]
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)))

// The pointer can land anywhere in a handle. Measure from the press so the edge never jumps.
export function resized(
  start: Crop,
  handle: Handle,
  delta: Point,
  width: number,
  height: number,
  ratio: number | null,
): Crop {
  const west = handle.includes('w')
  const north = handle.includes('n')
  const right = start.x + start.width
  const bottom = start.y + start.height
  const maxWidth = west ? right : width - start.x
  const maxHeight = north ? bottom : height - start.y
  const dx = (west ? -1 : 1) * delta.x
  const dy = (north ? -1 : 1) * delta.y
  let w = handle === 'n' || handle === 's' ? start.width : start.width + dx
  let h = handle === 'e' || handle === 'w' ? start.height : start.height + dy
  if (ratio) {
    // Project the drag onto the locked diagonal, even for a purely horizontal drag.
    h = Math.min(maxHeight, maxWidth / ratio, (w * ratio + h) / (1 + ratio * ratio))
    w = h * ratio
  }
  w = Math.max(1, clamp(w, maxWidth))
  h = Math.max(1, clamp(h, maxHeight))
  return { x: west ? right - w : start.x, y: north ? bottom - h : start.y, width: w, height: h }
}

// A subtraction cuts holes in the group. An inverted area is anchored to the full image.
export function areaBox(steps: MaskStep[], width: number, height: number): Crop | null {
  let left = width
  let top = height
  let right = 0
  let bottom = 0
  for (const step of steps) {
    if (step.op === 'invert') return null
    if (step.op === 'subtract') continue
    const { stroke } = step
    const rx = stroke.shape === 'brush' ? stroke.width / 2 : 0
    const ry = stroke.shape === 'brush' ? (stroke.height ?? stroke.width) / 2 : 0
    for (const { x, y } of stroke.points) {
      left = Math.min(left, x - rx)
      top = Math.min(top, y - ry)
      right = Math.max(right, x + rx)
      bottom = Math.max(bottom, y + ry)
    }
  }
  left = Math.max(0, left)
  top = Math.max(0, top)
  right = Math.min(width, right)
  bottom = Math.min(height, bottom)
  if (right <= left || bottom <= top) return null
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function moveBox(box: Crop, delta: Point, width: number, height: number): Crop {
  const x = Math.max(0, Math.min(width - box.width, box.x + delta.x))
  const y = Math.max(0, Math.min(height - box.height, box.y + delta.y))
  return { ...box, x, y }
}

// Keep the vectors in source pixels so the preview, cutout and the sent mask agree.
export function reframeArea(drawing: Drawing, from: Crop, to: Crop): Drawing {
  const sx = to.width / from.width
  const sy = to.height / from.height
  if (from.x === to.x && from.y === to.y && sx === 1 && sy === 1) return drawing
  const regions = drawing.regions.slice()
  const region = regions[drawing.active]!
  const steps = region.steps.map((step) => {
    if (step.op === 'invert') return step
    const { stroke } = step
    const points = stroke.points.map(({ x, y }) => ({
      x: to.x + (x - from.x) * sx,
      y: to.y + (y - from.y) * sy,
    }))
    const next = { ...stroke, points }
    if (stroke.shape === 'brush') {
      next.width = stroke.width * sx
      next.height = (stroke.height ?? stroke.width) * sy
    }
    return { ...step, stroke: next }
  })
  regions[drawing.active] = { ...region, steps }
  return { ...drawing, regions }
}
