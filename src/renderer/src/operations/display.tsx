import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { useWords } from './words'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'

export function Loading() {
  const { t } = useTranslation('operations')
  return (
    <div aria-label={t('load')} role="status" className="grid gap-4 py-5">
      <Skeleton className="h-7 w-1/3" />
      <Skeleton className="h-28" />
      <Skeleton className="h-24" />
    </div>
  )
}
export function Alert({ code, retry }: { code: string; retry?: () => void }) {
  const { word, t } = useWords()
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-danger-tint p-3 text-danger"
    >
      <span>{word(code)}</span>
      {retry && (
        <Button size="sm" variant="outline" onClick={retry}>
          {t('refresh')}
        </Button>
      )}
    </div>
  )
}
export function Tag({ value }: { value: string }) {
  const { word } = useWords()
  const variant = ['fulfilled', 'approved', 'enabled', 'settled', 'activeStatus'].includes(value)
    ? 'bg-success-tint text-success'
    : [
          'locked',
          'rejected',
          'uncertain',
          'paid',
          'paused',
          'capped',
          'unavailable',
          'sampleBlocked',
        ].includes(value)
      ? 'bg-danger-tint text-danger'
      : ['awaiting', 'pending', 'reserved', 'usingBackup'].includes(value)
        ? 'bg-warning-tint text-warning'
        : 'bg-muted text-(--text-secondary)'
  return (
    <span
      className={
        'inline-flex w-fit max-w-full items-center rounded-md px-2 py-1 text-hint font-medium ' +
        variant
      }
    >
      {word(value === 'paused' ? 'pausedLabel' : value)}
    </span>
  )
}
export function Panel({
  title,
  action,
  children,
}: {
  title?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="min-w-0 rounded-2xl border border-default bg-(--bg-surface) p-4 sm:p-5">
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  )
}
export function Metrics({ items }: { items: [string, ReactNode][] }) {
  const { word } = useWords()
  return (
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
        {items.map(([label, value]) => (
          <div
            key={label}
            className="grid h-24 min-w-0 content-center gap-1 rounded-xl border border-default bg-(--bg-surface) px-4"
          >
            <div className="truncate text-control text-(--text-secondary)">{word(label)}</div>
            <div
              title={typeof value === 'string' ? value : undefined}
              className="truncate text-xl font-semibold tracking-tight tabular-nums"
            >
              {value}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
export function DataRows({
  labels,
  rows,
  open,
  selected,
  filtered = false,
}: {
  labels: string[]
  rows: ReactNode[][]
  open?: (index: number) => void
  selected?: number
  filtered?: boolean
}) {
  const { word, t } = useWords()
  if (!rows.length)
    return (
      <Empty className="min-h-28">
        <EmptyTitle>{t(filtered ? 'emptySearch' : 'empty')}</EmptyTitle>
      </Empty>
    )
  const content = rows.map((row, index) => {
    const cells = row.map((v, i) => (
      <span key={i} className="grid min-w-0 grid-cols-1 gap-0.5 wrap-anywhere">
        <span className="text-hint text-(--text-secondary) @xl:hidden">{word(labels[i]!)}</span>
        <span className="min-w-0">{v}</span>
      </span>
    ))
    const layout =
      'relative grid w-full grid-cols-2 items-center gap-x-3 gap-y-2 rounded-lg px-2.5 py-3 text-left tabular-nums @xl:grid-cols-[repeat(var(--ops-columns),minmax(0,1fr))]'
    return open ? (
      <button
        key={index}
        type="button"
        onClick={() => open(index)}
        aria-pressed={selected === index}
        className={layout + ' focus-ring cursor-pointer aria-pressed:bg-(--bg-selected)'}
      >
        {cells}
      </button>
    ) : (
      <div key={index} className={layout}>
        {cells}
      </div>
    )
  })
  return (
    <div className="@container" style={{ '--ops-columns': labels.length } as React.CSSProperties}>
      <div className="hidden grid-cols-[repeat(var(--ops-columns),minmax(0,1fr))] gap-3 border-b border-default px-2.5 pb-2 text-hint text-(--text-secondary) @xl:grid">
        {labels.map((k, i) => (
          <span key={i}>{word(k)}</span>
        ))}
      </div>
      {open ? (
        <GlideList rows="button" className="grid gap-0.5">
          {content}
        </GlideList>
      ) : (
        <div className="grid divide-y divide-(--border-subtle)">{content}</div>
      )}
    </div>
  )
}
export function Details({ pairs }: { pairs: [string, ReactNode][] }) {
  const { word } = useWords()
  return (
    <dl className="grid gap-2">
      {pairs.map(([key, value], i) => (
        <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <dt className="text-(--text-secondary)">{word(key)}</dt>
          <dd className="min-w-0 text-right font-medium wrap-anywhere tabular-nums">
            {value ?? '—'}
          </dd>
        </div>
      ))}
    </dl>
  )
}
export function Choices({
  values,
  labels,
  active,
  onChange,
}: {
  values: string[]
  labels?: Record<string, string>
  active: string
  onChange: (key: string) => void
}) {
  const { word } = useWords()
  return (
    <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
      {values.map((k) => (
        <Button
          key={k}
          type="button"
          variant={active === k ? 'outline' : 'ghost'}
          size="sm"
          onClick={() => onChange(k)}
          aria-pressed={active === k}
        >
          {labels?.[k] ?? word(k)}
        </Button>
      ))}
    </div>
  )
}
