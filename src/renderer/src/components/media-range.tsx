import type { CSSProperties, ComponentProps } from 'react'
import { cn } from '@renderer/lib/utils'
import './media-range.css'

type Props = Omit<
  ComponentProps<'input'>,
  'type' | 'min' | 'max' | 'value' | 'defaultValue' | 'style'
> & {
  min: number
  max: number
  value: number
}

export function MediaRange({ min, max, value, className, ...input }: Props) {
  const progress = max > min ? (100 * (value - min)) / (max - min) : 0
  return (
    <input
      {...input}
      type="range"
      className={cn('media-range', className)}
      min={min}
      max={max}
      value={value}
      style={{ '--media-progress': progress + '%' } as CSSProperties}
    />
  )
}
