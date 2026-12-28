import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRightIcon } from '@hugeicons/core-free-icons'
import { pictureHistory } from '@shared/artifact-pictures'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import { useNearView } from '@renderer/features/session/media/near-view'
import type { ViewerSource } from '@renderer/features/session/media/viewer-items'
import { errorMessage, host } from '@renderer/lib/host'
import { cn } from '@renderer/lib/utils'
import { SegmentedControl } from '@renderer/components/segmented-control'

type Source = Extract<ViewerSource, { kind: 'picture' }>

export function CompareControls({
  split,
  change,
  revision,
}: {
  split: number
  change: (n: number) => void
  revision: boolean
}) {
  const { t } = useTranslation('artifacts')
  return (
    <SegmentedControl
      aria-label={t('pictures.compare')}
      value={split === 100 ? 'before' : split === 0 ? 'after' : 'split'}
      size="small"
      className="w-full"
      itemClassName="flex-1 px-1"
      segments={[
        { value: 'before', label: t(revision ? 'pictures.current' : 'pictures.before') },
        {
          value: 'split',
          label: (
            <>
              <PaneIcon icon={ArrowLeftRightIcon} className="mr-1" />
              {t('pictures.split')}
            </>
          ),
        },
        { value: 'after', label: t(revision ? 'pictures.chosen' : 'pictures.after') },
      ]}
      onChange={(value) => change(value === 'before' ? 100 : value === 'after' ? 0 : 50)}
    />
  )
}

export function Comparison({
  png,
  label,
  split,
  change,
  panning,
  revision,
}: {
  png: ArrayBuffer
  label: string
  split: number
  change: (n: number) => void
  panning: boolean
  revision: boolean
}) {
  const { t } = useTranslation('artifacts')
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: number; box: DOMRect; start: number } | null>(null)
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([png], { type: 'image/png' }))
    if (image.current) image.current.src = src
    return () => URL.revokeObjectURL(src)
  }, [png])
  const move = (e: PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return
    const { box } = drag.current
    change(Math.min(100, Math.max(0, Math.round((100 * (e.clientX - box.left)) / box.width))))
  }
  const scale = 'calc(var(--unscale, 1) * var(--picture-unscale, 1))'
  return (
    <div
      className={cn(
        'absolute inset-0 touch-none overflow-hidden',
        !panning && 'pointer-events-auto cursor-ew-resize focus-ring',
      )}
      role="slider"
      aria-label={t('pictures.compare')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={split}
      aria-valuetext={t('pictures.splitValue', {
        side: t(revision ? 'pictures.current' : 'pictures.before'),
        value: split,
      })}
      tabIndex={0}
      title={t('pictures.dragCompare')}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1
        if (e.key === 'ArrowLeft') change(Math.max(0, split - step))
        else if (e.key === 'ArrowRight') change(Math.min(100, split + step))
        else if (e.key === 'Home') change(0)
        else if (e.key === 'End') change(100)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || drag.current) return
        e.preventDefault()
        const el = e.currentTarget
        el.focus({ preventScroll: true })
        el.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId, box: el.getBoundingClientRect(), start: split }
        move(e)
      }}
      onPointerMove={move}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onPointerCancel={() => {
        if (drag.current) change(drag.current.start)
        drag.current = null
      }}
    >
      <div className="absolute inset-0 bg-card" style={{ clipPath: `inset(0 0 0 ${split}%)` }}>
        <img
          ref={image}
          alt={label}
          draggable={false}
          className="size-full max-w-none object-contain checkerboard"
        />
      </div>
      {split >= 25 && split <= 75 && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 flex justify-between"
          style={{ padding: `calc(var(--spacing) * 2 * ${scale})` }}
        >
          {[
            t(revision ? 'pictures.current' : 'pictures.before'),
            revision ? label : t('pictures.after'),
          ].map((caption, i) => (
            <span
              key={i}
              className="rounded-md bg-(--media-control) px-1.5 py-0.5 text-meta text-(--media-control-ink)"
              style={{
                transformOrigin: i ? 'right top' : 'left top',
                transform: `scale(${scale})`,
              }}
            >
              {caption}
            </span>
          ))}
        </div>
      )}
      {split > 0 && split < 100 && (
        <span
          className="pointer-events-none absolute inset-y-0 bg-(--media-control) shadow-float"
          style={{ left: `${split}%`, width: `calc(2px * ${scale})` }}
        >
          <span
            className="absolute top-1/2 left-1/2 grid size-7 place-items-center rounded-full bg-(--media-control) text-(--media-control-ink) shadow-float"
            style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
          >
            <PaneIcon icon={ArrowLeftRightIcon} />
          </span>
        </span>
      )}
    </div>
  )
}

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
  const near = useNearView(ref, true, '[data-picture-versions]')
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const { id, path } = source
  useEffect(() => {
    if (!near) return
    let alive = true
    void host('artifacts.file', { id, version, path })
      .then(async ({ bytes }) => {
        if (!alive) return
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        try {
          const ctx = ref.current?.getContext('2d')
          if (!ctx || !alive) return
          const side = ctx.canvas.width
          const factor = Math.min(side / bitmap.width, side / bitmap.height)
          const w = bitmap.width * factor,
            h = bitmap.height * factor
          ctx.clearRect(0, 0, side, side)
          ctx.drawImage(bitmap, (side - w) / 2, (side - h) / 2, w, h)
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
  }, [id, path, version, near])
  const title =
    state === 'error' ? t('pictures.unavailable') : t('pictures.compareVersion', { label })
  return (
    <Button
      variant="quiet"
      size="xs"
      className="relative h-auto shrink-0 flex-col gap-0.5 p-1 text-meta tabular"
      title={title}
      aria-pressed={active}
      disabled={disabled || state === 'error'}
      onClick={choose}
    >
      <canvas ref={ref} width={96} height={96} className="size-11 rounded-md bg-subtle" />
      {state === 'loading' && <Skeleton className="absolute top-1 size-11" />}
      <span>{label}</span>
    </Button>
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
  if (!versions) return <Skeleton className="h-6 w-32" />
  if (!versions.length)
    return <span className="px-1 text-meta text-muted-foreground">{t('pictures.noHistory')}</span>
  return (
    <div
      data-picture-versions=""
      role="group"
      aria-label={t('pictures.versions')}
      className="flex max-w-full items-center gap-1 overflow-x-auto"
    >
      {versions.map((n, i) => {
        const label =
          i === 0
            ? t('pictures.current')
            : i === versions.length - 1
              ? t('pictures.original')
              : t('pages.version', { version: n })
        return (
          <Revision
            key={n}
            source={source}
            version={n}
            label={label}
            disabled={disabled}
            active={selected === n || (selected === undefined && i === 0)}
            choose={
              i === 0
                ? reset
                : () =>
                    preview(
                      async () => (await host('artifacts.file', { id, version: n, path })).bytes,
                      label,
                      n,
                    )
            }
          />
        )
      })}
    </div>
  )
}
