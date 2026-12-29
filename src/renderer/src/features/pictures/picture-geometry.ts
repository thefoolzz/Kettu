export interface Framing {
  turns: number
  mirrored: boolean
  box: { x: number; y: number; width: number; height: number }
  ratio: number | null
}

/** Start with a centered crop at the chosen ratio, or the whole image in free mode. */
export function centerCrop(width: number, height: number, ratio: number | null): Framing {
  const w = Math.max(1, Math.round(ratio ? Math.min(width, height * ratio) : width))
  const h = Math.max(1, Math.round(ratio ? Math.min(height, width / ratio) : height))
  return {
    turns: 0,
    mirrored: false,
    box: {
      x: Math.floor((width - w) / 2),
      y: Math.floor((height - h) / 2),
      width: w,
      height: h,
    },
    ratio,
  }
}

export type Transform = 'rotateLeft' | 'rotateRight' | 'flipX' | 'flipY'

// The crop lives in displayed pixels. Both CSS and the full-size canvas use this
// exact signed permutation, even on an odd-sized photo with a half-pixel center.
export function oriented(frame: Framing, width: number, height: number) {
  const { turns, mirrored } = frame
  const x = [1, 0, -1, 0][turns]!
  const y = [0, 1, 0, -1][turns]!
  return {
    width: turns % 2 ? height : width,
    height: turns % 2 ? width : height,
    matrix: [mirrored ? -x : x, mirrored ? -y : y, -y, x] as const,
  }
}

export function transformCrop(
  frame: Framing,
  width: number,
  height: number,
  action: Transform,
): Framing {
  const { turns, mirrored, ratio, box } = frame
  const { x, y, width: w, height: h } = box
  if (action === 'flipX' || action === 'flipY') {
    const horizontal = action === 'flipX'
    return {
      ...frame,
      mirrored: !mirrored,
      turns: ((horizontal ? 4 : 6) - turns) % 4,
      box: { ...box, x: horizontal ? width - x - w : x, y: horizontal ? y : height - y - h },
    }
  }
  const clockwise = action === 'rotateRight'
  return {
    turns: (turns + (clockwise ? 1 : 3)) % 4,
    mirrored,
    ratio: ratio ? 1 / ratio : null,
    box: {
      x: clockwise ? height - y - h : y,
      y: clockwise ? x : width - x - w,
      width: h,
      height: w,
    },
  }
}

export interface Expansion {
  ratio: number
  padding: number
  size?: string
  x: number
  y: number
}

// The preview and the edit request use the same offsets in original image pixels.
export function expansion(width: number, height: number, plan: Expansion): ExpansionBox {
  const factor = 1 + plan.padding / 100
  const [fixedWidth, fixedHeight] = plan.size?.split('x').map(Number) ?? []
  const w = fixedWidth ?? Math.round(Math.max(width, height * plan.ratio) * factor)
  const h = fixedHeight ?? Math.round(Math.max(height, width / plan.ratio) * factor)
  return {
    width: w,
    height: h,
    left: Math.round((w - width) * plan.x),
    top: Math.round((h - height) * plan.y),
  }
}

type ExpansionBox = { width: number; height: number; left: number; top: number }

export const ratios = [
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:4', 3 / 4],
  ['16:9', 16 / 9],
  ['9:16', 9 / 16],
] as const
