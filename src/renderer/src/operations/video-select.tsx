import { Select } from '@base-ui/react/select'
import { HugeiconsIcon } from '@hugeicons/react'
import { ArrowDown01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'

export function VideoSelect<T extends string>({
  label,
  items,
  value,
  display,
  change,
  disabled,
}: {
  label: string
  items: readonly T[]
  value: T
  display: (item: T) => string
  change: (item: T) => void
  disabled?: boolean
}) {
  return (
    <Select.Root
      value={value}
      onValueChange={(v) => {
        if (v !== null) change(v)
      }}
      disabled={disabled}
    >
      <Select.Trigger
        aria-label={label}
        render={<Button type="button" variant="outline" className="min-w-0 justify-between" />}
      >
        <Select.Value className="truncate">{display(value)}</Select.Value>
        <HugeiconsIcon icon={ArrowDown01Icon} size={15} strokeWidth={1.9} />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          sideOffset={4}
          align="start"
          alignItemWithTrigger={false}
          className="z-50 max-w-(--available-width)"
        >
          <Select.Popup className="max-h-[min(22rem,var(--available-height))] min-w-(--anchor-width) overflow-auto rounded-xl border border-default bg-(--bg-surface) p-1.5 text-ui shadow-xl">
            <Select.List>
              <GlideList rows="[role=option]">
                {items.map((v) => (
                  <Select.Item
                    key={v}
                    value={v}
                    className="focus-ring relative flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 data-selected:bg-(--bg-selected)"
                  >
                    <Select.ItemText className="min-w-0 truncate">{display(v)}</Select.ItemText>
                    <Select.ItemIndicator keepMounted className="invisible data-selected:visible">
                      <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.9} />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </GlideList>
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  )
}
