import { useEffect, useRef, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeftRightIcon } from '@hugeicons/core-free-icons'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import { cn } from '@renderer/lib/utils'
import { SegmentedControl } from '@renderer/components/segmented-control'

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
  inspect,
}: {
  inspect?: boolean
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
      onPointerMove={(event) => {
        if (inspect && image.current) {
          const box = event.currentTarget.getBoundingClientRect()
          const x = (event.clientX - box.left) / box.width,
            y = (event.clientY - box.top) / box.height
          image.current.style.objectPosition = 100 * x + '% ' + 100 * y + '%'
        }
        move(event)
      }}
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
          style={{
            width: inspect ? 'calc(100% / ' + scale + ')' : undefined,
            height: inspect ? 'calc(100% / ' + scale + ')' : undefined,
            transform: inspect ? 'scale(' + scale + ')' : undefined,
            transformOrigin: 'top left',
            objectFit: inspect ? 'none' : 'contain',
            objectPosition: inspect ? undefined : 'center',
          }}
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
