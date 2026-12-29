import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { cn } from '@renderer/lib/utils'
import { ratios } from './picture-geometry'
import '../artifacts/viewer-shell.css'
import './picture-controls.css'

export function PicturePanel({
  room,
  children,
  label,
  focus,
}: {
  room?: number
  children: ReactNode
  label: string
  focus?: () => void
}) {
  return (
    <div
      role="group"
      data-picture-tools=""
      aria-label={label}
      className={cn(
        'avs-dock picture-panel',
        room === undefined && 'order-last mx-3 my-1 shrink-0 self-center',
      )}
      style={room !== undefined ? { maxWidth: room } : undefined}
      onMouseDown={
        focus
          ? (e) => {
              const target = e.target as Element
              if (target.closest('button') && !target.closest('[data-picture-versions]')) {
                e.preventDefault()
                focus()
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  )
}

export function PictureRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex w-full min-w-0 flex-wrap items-center gap-1', className)}>
      {children}
    </div>
  )
}

export function PictureRange({
  label,
  compact,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
}: {
  label: string
  compact?: boolean
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  disabled?: boolean
}) {
  const display = compact ? String(value) : `${value}%`
  return (
    <label
      className={cn(
        'flex min-w-0 items-center gap-2 text-hint text-secondary tabular',
        compact ? 'picture-brush w-24' : 'flex-1 basis-40',
        disabled && 'opacity-40',
      )}
    >
      {!compact && <span>{label}</span>}
      <input
        type="range"
        className="picture-range min-w-10 flex-1"
        aria-label={label}
        aria-valuetext={display}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        style={{ '--picture-progress': `${(100 * (value - min)) / (max - min)}%` } as CSSProperties}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
      <span className={cn('text-right', compact ? 'w-4' : 'w-8')}>{display}</span>
    </label>
  )
}

export function PictureRatios({
  ratio,
  choose,
  free,
  disabled,
}: {
  ratio: number | null
  choose: (ratio: number) => void
  free?: () => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  return (
    <SegmentedControl
      size="small"
      aria-label={t('pictures.ratio')}
      className="w-full"
      itemClassName="flex-1 px-1 tabular"
      value={String(ratio)}
      segments={[
        ...(free ? [{ value: 'null', label: t('pictures.free'), disabled }] : []),
        ...ratios.map(([label, value]) => ({
          value: String(value),
          label,
          disabled,
        })),
      ]}
      onChange={(value) => {
        if (value === 'null') free?.()
        else choose(Number(value))
      }}
    />
  )
}
