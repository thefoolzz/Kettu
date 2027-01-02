import { MediaRange } from '@renderer/components/media-range'
import type { ReactNode } from 'react'
import { HugeiconsIcon, type IconSvgElement } from '@hugeicons/react'
import { Button } from '@renderer/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { Input } from '@renderer/components/ui/input'
import { clamp } from '@shared/video/operations'

export function Tool({
  icon,
  label,
  action,
  disabled,
  active,
  children,
  primary,
}: {
  icon: IconSvgElement
  label: string
  action: () => void
  disabled?: boolean
  active?: boolean
  children?: ReactNode
  primary?: boolean
}) {
  const button = (
    <Button
      type="button"
      size={children ? 'sm' : 'icon-sm'}
      variant={primary ? 'default' : active ? 'secondary' : 'ghost'}
      aria-label={label}
      title={children ? label : undefined}
      aria-pressed={active}
      disabled={disabled}
      onClick={action}
    >
      <HugeiconsIcon icon={icon} strokeWidth={1.9} className="size-4" />
      {children}
    </Button>
  )
  return children ? (
    button
  ) : (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function Choice<T extends string>({
  value,
  items,
  label,
  onChange,
  display,
  disabled,
}: {
  value: T
  items: readonly T[]
  label: string
  onChange: (value: T) => void
  display?: (value: T) => string
  disabled?: boolean
}) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v !== null) onChange(v)
      }}
    >
      <SelectTrigger size="sm" aria-label={label} className="max-w-full min-w-0">
        <SelectValue>{display ? display(value) : value}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {items.map((v) => (
          <SelectItem key={v} value={v}>
            {display ? display(v) : v}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="kv-field">
      <span>{label}</span>
      {children}
    </div>
  )
}
export function NumberField({
  label,
  value,
  min = 0,
  max,
  step = 1,
  change,
  slider = false,
  disabled = false,
}: {
  label: string
  value: number
  min?: number
  max: number
  step?: number
  change: (n: number) => void
  slider?: boolean
  disabled?: boolean
}) {
  return (
    <Field label={label}>
      {slider && (
        <MediaRange
          disabled={disabled}
          aria-label={label}
          className="min-w-0 flex-1"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
      )}
      <Input
        disabled={disabled}
        key={value}
        type="number"
        aria-label={label}
        className="h-control-sm w-19 px-1.5 text-right tabular-nums"
        min={min}
        max={max}
        step={step}
        defaultValue={value}
        onBlur={(e) => {
          const n = e.target.valueAsNumber
          const next = Number.isFinite(n) ? clamp(step === 1 ? Math.round(n) : n, min, max) : value
          // An accepted change remounts this keyed field. Keep the old value if it is rejected.
          e.currentTarget.value = String(value)
          if (next !== value) change(next)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229)
            e.currentTarget.blur()
        }}
      />
    </Field>
  )
}
