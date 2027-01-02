import type { CSSProperties } from 'react'
import { Cursor02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { VIDEO_PALETTE as paint } from '@shared/video'
import { typeSize } from './scene-motion'
import { square } from './artwork-frame'

export function Icon({
  icon,
  size,
  style,
}: {
  icon: IconSvgElement
  size: number
  style?: CSSProperties
}) {
  return <HugeiconsIcon icon={icon} size={size + 'cqmin'} strokeWidth={1.9} style={style} />
}

export function Pointer({
  x,
  y,
  size = 10,
  color = paint.dark,
  edge = paint.light,
  style,
}: {
  x: number
  y: number
  size?: number
  color?: string
  edge?: string
  style?: CSSProperties
}) {
  return (
    <div
      style={{
        ...square(x, y, size),
        translate: '-13% -13%',
        transformOrigin: '13% 13%',
        color: edge,
        filter: `drop-shadow(0 0.7cqmin 0.65cqmin ${paint.dark}48)`,
        ...style,
      }}
    >
      <Icon icon={Cursor02Icon} size={size} style={{ fill: color }} />
    </div>
  )
}

export function Label({
  text,
  x,
  y,
  width,
  size,
  weight = 780,
  typed,
  style,
}: {
  text: string
  x: number
  y: number
  width: number
  size: number
  weight?: number
  typed?: number
  style?: CSSProperties
}) {
  const characters = Array.from(text)
  const lines = characters.length > width * 0.9 ? 3 : characters.length > width * 0.4 ? 2 : 1
  const oneLine = typeSize(text, size, width * 0.94)
  const wrapped = typeSize(text, size, width * 0.88, lines)
  // Preserve full-size copy in wide shots. In portrait reserve at most 10% of the frame for wrapping.
  const fontSize = lines === 1 ? oneLine : `min(${wrapped}, max(${oneLine}, ${9 / lines}cqh))`
  return (
    <div
      style={{
        position: 'absolute',
        left: x + '%',
        top: y + '%',
        width: width + '%',
        translate: '0 -50%',
        textAlign: 'center',
        fontSize,
        lineHeight: 1.13,
        fontWeight: weight,
        overflowWrap: 'anywhere',
        whiteSpace: lines > 1 ? 'normal' : 'nowrap',
        ...style,
      }}
    >
      {typed === undefined
        ? text
        : characters.slice(0, Math.ceil(typed * characters.length)).join('')}
    </div>
  )
}
