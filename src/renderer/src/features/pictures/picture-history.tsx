import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft01Icon, ArrowRight01Icon, ImageNotFound01Icon } from '@hugeicons/core-free-icons'
import { pictureHistory } from '@shared/artifact-pictures'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { PanelButton, PaneIcon } from '@renderer/features/shell/panel-button'
import type { ViewerSource } from '@renderer/features/session/media/viewer-items'
import { errorMessage, host } from '@renderer/lib/host'
import { cn } from '@renderer/lib/utils'

type Source = Extract<ViewerSource, { kind: 'picture' }>

// Decode only visible versions. Keep a small bitmap, not a full-size object URL per revision.
function Revision({
  source,
  version,
  label,
  active,
  choose,
  disabled,
}: {
  source: Source
  version: number
  label: string
  active: boolean
  choose: () => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  const ref = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [resolution, setResolution] = useState('')
  const { id, path } = source
  useEffect(() => {
    let alive = true
    void host('artifacts.file', { id, version, path })
      .then(async ({ bytes }) => {
        if (!alive) return
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        try {
          const ctx = ref.current?.getContext('2d')
          if (!ctx || !alive) return
          const { width, height } = ctx.canvas
          const factor = Math.min(width / bitmap.width, height / bitmap.height)
          const w = bitmap.width * factor,
            h = bitmap.height * factor
          ctx.clearRect(0, 0, width, height)
          ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h)
          setResolution(`${bitmap.width} × ${bitmap.height}`)
          setState('ready')
        } finally {
          bitmap.close()
        }
      })
      .catch(() => {
        if (alive) setState('error')
      })
    return () => {
      alive = false
    }
  }, [id, path, version])
  const name = t('pages.version', { version })
  const description = [label === name ? null : label, name, resolution].filter(Boolean).join(' · ')
  const title =
    state === 'error'
      ? t('pictures.unavailable')
      : t('pictures.compareVersion', { label: description })
  return (
    <div className="picture-revision shrink-0 px-0.5">
      <Button
        variant="quiet"
        size="xs"
        className="relative h-auto w-full flex-col gap-1 p-1 text-meta tabular"
        title={title}
        aria-label={description}
        aria-pressed={active}
        disabled={state === 'error'}
        aria-disabled={disabled || state === 'error'}
        data-revision={version}
        onClick={disabled || state === 'error' ? undefined : choose}
      >
        <canvas
          ref={ref}
          width={128}
          height={96}
          className={cn(
            'aspect-4/3 w-full rounded-sm checkerboard',
            active && 'ring-1 ring-foreground',
          )}
        />
        {state === 'loading' && (
          <Skeleton className="absolute inset-x-1 top-1 aspect-4/3 rounded-sm" />
        )}
        {state === 'error' && (
          <span className="absolute inset-x-1 top-1 grid aspect-4/3 place-items-center bg-subtle">
            <PaneIcon icon={ImageNotFound01Icon} />
          </span>
        )}
        <span className="max-w-full truncate leading-none">{label}</span>
      </Button>
    </div>
  )
}

export function History({
  source,
  selected,
  preview,
  reset,
  disabled,
}: {
  source: Source
  selected?: number
  preview: (load: () => Promise<ArrayBuffer>, label: string, version: number) => void
  reset: () => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  const [versions, setVersions] = useState<number[] | null>(null)
  const [error, setError] = useState('')
  const { id, version, frame, path } = source
  useEffect(() => {
    let active = true
    void host('artifacts.file', { id, version, path: `picture-${frame}.html` }).then(
      ({ bytes }) => {
        if (active) setVersions(pictureHistory(new TextDecoder().decode(bytes), version + 1))
      },
      (e) => {
        if (active) setError(errorMessage(e))
      },
    )
    return () => {
      active = false
    }
  }, [id, version, frame])
  if (error)
    return (
      <span role="alert" className="text-danger">
        {error}
      </span>
    )
  if (!versions) return <Skeleton className="h-18 w-18" />
  if (!versions.length)
    return <span className="px-1 text-meta text-muted-foreground">{t('pictures.noHistory')}</span>

  const current = selected === undefined ? 0 : versions.indexOf(selected)
  const label = (i: number) =>
    i === 0
      ? t('pictures.current')
      : i === versions.length - 1
        ? t('pictures.original')
        : t('pages.version', { version: versions[i]! })
  const choose = (i: number) => {
    if (i < 0 || i >= versions.length || disabled || current === i) return
    if (i === 0) return reset()
    const n = versions[i]!
    preview(async () => (await host('artifacts.file', { id, version: n, path })).bytes, label(i), n)
  }
  return (
    <VersionStrip
      count={versions.length}
      selected={current}
      choose={choose}
      render={(i) => (
        <Revision
          key={versions[i]}
          source={source}
          version={versions[i]!}
          label={label(i)}
          active={current === i}
          disabled={disabled}
          choose={() => choose(i)}
        />
      )}
    />
  )
}

function itemWidth(strip: HTMLElement) {
  return strip.querySelector<HTMLElement>('.picture-revision')?.offsetWidth ?? 0
}

// Limit both mounted canvases and host reads to the visible strip plus one item on each side.
function VersionStrip({
  count,
  selected,
  choose,
  render,
}: {
  count: number
  selected: number
  choose: (index: number) => void
  render: (index: number) => React.ReactNode
}) {
  const { t } = useTranslation('artifacts')
  const group = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({
    start: 0,
    end: 1,
    overflow: false,
    left: false,
    right: false,
  })
  useLayoutEffect(() => {
    const row = group.current!
    const el = strip.current!
    const update = () => {
      const w = itemWidth(el)
      if (!w) return
      const start = Math.max(0, Math.floor(el.scrollLeft / w) - 1)
      const end = Math.min(count, Math.ceil((el.scrollLeft + el.clientWidth) / w) + 1)
      const overflow = count * w > row.clientWidth
      const left = el.scrollLeft > 0
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setRange((old) =>
        start === old.start &&
        end === old.end &&
        overflow === old.overflow &&
        left === old.left &&
        right === old.right
          ? old
          : { start, end, overflow, left, right },
      )
    }
    // Keep the selected frame visible on resize, but let the user scroll away from it.
    const reveal = () => {
      const w = itemWidth(el)
      if (w && selected >= 0) {
        el.scrollLeft = Math.max(
          (selected + 1) * w - el.clientWidth,
          Math.min(selected * w, el.scrollLeft),
        )
      }
      update()
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(el)
    observer.observe(row)
    el.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', update)
    }
  }, [count, selected])
  useLayoutEffect(() => {
    const el = strip.current
    if (el && document.activeElement === el)
      el.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
  }, [selected, range.start, range.end])
  const scroll = (by: number) => {
    const el = strip.current!
    const w = itemWidth(el)
    if (!w) return
    el.scrollLeft += by * w * Math.max(1, Math.floor(el.clientWidth / w) - 1)
  }
  const gap = (n: number) => (
    <span aria-hidden className="shrink-0" style={{ width: `calc(var(--picture-step) * ${n})` }} />
  )
  return (
    <div
      ref={group}
      role="group"
      aria-label={t('pictures.versions')}
      className="flex w-full min-w-0 items-center gap-1"
      data-picture-versions={count}
      data-multiple={count > 1 || undefined}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return
        const index =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? count - 1
              : e.key === 'ArrowLeft'
                ? Math.max(0, selected - 1)
                : e.key === 'ArrowRight'
                  ? Math.min(count - 1, selected + 1)
                  : null
        if (index === null) return
        e.preventDefault()
        e.stopPropagation()
        if (index !== selected) strip.current?.focus({ preventScroll: true })
        choose(index)
      }}
    >
      {range.overflow && (
        <PanelButton
          size="icon-xs"
          disabled={!range.left}
          label={t('pictures.newer')}
          onClick={() => scroll(-1)}
        >
          <PaneIcon icon={ArrowLeft01Icon} />
        </PanelButton>
      )}
      <div className="min-w-0 flex-1">
        <div
          ref={strip}
          className="picture-strip mx-auto flex overflow-x-auto py-0.5 focus-ring"
          tabIndex={-1}
        >
          {gap(range.start)}
          {Array.from({ length: range.end - range.start }, (_, i) => render(range.start + i))}
          {gap(count - range.end)}
          {count === 1 && (
            <span className="my-auto px-2 text-hint text-secondary">{t('pictures.noHistory')}</span>
          )}
        </div>
      </div>
      {range.overflow && (
        <PanelButton
          size="icon-xs"
          disabled={!range.right}
          label={t('pictures.older')}
          onClick={() => scroll(1)}
        >
          <PaneIcon icon={ArrowRight01Icon} />
        </PanelButton>
      )}
    </div>
  )
}
