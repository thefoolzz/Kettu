import { useRef, type PointerEvent, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'
import { PictureRatios, PictureRow } from './picture-controls'
import type { Crop, Point } from './pixels'
import {
  RotateLeft01Icon,
  RotateRight01Icon,
  FlipHorizontalIcon,
  FlipVerticalIcon,
} from '@hugeicons/core-free-icons'
import { PaneIcon, PanelButton } from '@renderer/features/shell/panel-button'
import { oriented, transformCrop, centerCrop, type Framing } from './picture-geometry'

const corners = ['nw', 'ne', 'se', 'sw'] as const
const handles = ['n', 's', 'e', 'w', ...corners] as const
type Handle = (typeof handles)[number]
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.round(n)))

// The pointer can land anywhere in a handle. Measure from the press so the edge never jumps.
function resized(
  start: Crop,
  handle: Handle,
  delta: Point,
  width: number,
  height: number,
  ratio: number | null,
): Crop {
  const west = handle.includes('w')
  const north = handle.includes('n')
  const right = start.x + start.width
  const bottom = start.y + start.height
  const maxWidth = west ? right : width - start.x
  const maxHeight = north ? bottom : height - start.y
  const dx = (west ? -1 : 1) * delta.x
  const dy = (north ? -1 : 1) * delta.y
  let w = handle === 'n' || handle === 's' ? start.width : start.width + dx
  let h = handle === 'e' || handle === 'w' ? start.height : start.height + dy
  if (ratio) {
    // Project the drag onto the locked diagonal, even for a purely horizontal drag.
    h = Math.min(maxHeight, maxWidth / ratio, (w * ratio + h) / (1 + ratio * ratio))
    w = h * ratio
  }
  w = Math.max(1, clamp(w, maxWidth))
  h = Math.max(1, clamp(h, maxHeight))
  return { x: west ? right - w : start.x, y: north ? bottom - h : start.y, width: w, height: h }
}

// Move inside the box, resize with a handle or start a fresh crop in the shade.
export function CropLayer({
  original,
  src,
  panning,
  framing,
  update,
  onStart,
}: {
  original: HTMLDivElement
  src: string
  panning: boolean
  framing: Framing
  update: (next: Framing) => void
  onStart: () => void
}) {
  const { t } = useTranslation('artifacts')
  const drag = useRef<{
    pointer: number
    rect: DOMRect
    origin: Point
    start: Crop
    record: (next: Framing) => void
    move: boolean
    handle?: Handle
  } | null>(null)
  const { box, ratio } = framing
  const { clientWidth: w, clientHeight: h } = original
  const { width, height, matrix } = oriented(framing, w, h)
  const fit = Math.min(w / width, h / height)
  const point = (e: PointerEvent, rect: DOMRect) => ({
    x: Math.round(((e.clientX - rect.left) * width) / rect.width),
    y: Math.round(((e.clientY - rect.top) * height) / rect.height),
  })
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    onStart()
    const el = e.currentTarget
    const target = e.target as HTMLElement
    const handle = target.dataset.handle as Handle | undefined
    const rect = el.getBoundingClientRect()
    el.setPointerCapture(e.pointerId)
    drag.current = {
      pointer: e.pointerId,
      rect,
      origin: point(e, rect),
      handle,
      start: box,
      // Reuse the history from the press so the whole drag is one undo step.
      record: update,
      move: target.hasAttribute('data-move'),
    }
  }
  function move(e: PointerEvent) {
    const active = drag.current
    if (!active || active.pointer !== e.pointerId) return
    const { rect, origin, start } = active
    const p = point(e, rect)
    const dx = p.x - origin.x,
      dy = p.y - origin.y
    if (active.handle) {
      active.record({
        ...framing,
        box: resized(start, active.handle, { x: dx, y: dy }, width, height, ratio),
      })
      return
    }
    if (active.move) {
      active.record({
        ...framing,
        box: {
          ...start,
          x: clamp(start.x + dx, width - start.width),
          y: clamp(start.y + dy, height - start.height),
        },
      })
      return
    }
    const spanX = Math.abs(clamp(p.x, width) - origin.x)
    const spanY = Math.abs(clamp(p.y, height) - origin.y)
    const w = ratio ? Math.round(Math.min(spanX, spanY * ratio)) : spanX
    const h = ratio ? Math.round(Math.min(spanY, spanX / ratio)) : spanY
    if (w < 1 || h < 1) return
    active.record({
      ...framing,
      box: { x: origin.x - (dx < 0 ? w : 0), y: origin.y - (dy < 0 ? h : 0), width: w, height: h },
    })
  }
  const x = (n: number) => `${(100 * n) / width}%`
  const y = (n: number) => `${(100 * n) / height}%`
  const scale = 'var(--unscale, 1) * var(--picture-unscale, 1) * var(--crop-fit)'
  const stroke = `calc(1px * ${scale})`
  return (
    <div className="absolute inset-0 grid place-items-center bg-subtle">
      <div
        className={cn(
          'relative touch-none overflow-hidden bg-card checkerboard',
          !panning && 'pointer-events-auto cursor-crosshair',
        )}
        style={
          {
            width: width * fit,
            height: height * fit,
            '--crop-fit': 1 / fit,
          } as CSSProperties
        }
        role="group"
        aria-label={t('pictures.crop')}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          if (drag.current) drag.current.record({ ...framing, box: drag.current.start })
          drag.current = null
        }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="pointer-events-none absolute top-1/2 left-1/2 max-w-none"
          style={{
            width: w * fit,
            height: h * fit,
            transform: `translate(-50%, -50%) matrix(${matrix.join(',')},0,0)`,
          }}
        />
        <div
          data-move=""
          className="absolute cursor-move"
          style={{
            left: x(box.x),
            top: y(box.y),
            width: x(box.width),
            height: y(box.height),
            boxShadow: `0 0 0 100vmax color-mix(in srgb, var(--night) 58%, transparent), inset 0 0 0 ${stroke} var(--media-control)`,
          }}
        >
          {['33.333%', '66.667%'].map((at) => (
            <div key={at} className="pointer-events-none absolute inset-0 opacity-60">
              <span
                className="absolute inset-y-0 bg-(--media-control)"
                style={{ left: at, width: stroke }}
              />
              <span
                className="absolute inset-x-0 bg-(--media-control)"
                style={{ top: at, height: stroke }}
              />
            </div>
          ))}
          {(ratio ? corners : handles).map((c) => (
            <span
              key={c}
              data-handle={c}
              className={cn(
                'absolute rounded-full bg-(--media-control) ring-1 ring-(--media-control-ink)/40 after:absolute after:-inset-2',
                c.length === 2 ? 'size-3' : c === 'n' || c === 's' ? 'h-1.5 w-5' : 'h-5 w-1.5',
              )}
              style={{
                left: c.includes('w') ? '0%' : c.includes('e') ? '100%' : '50%',
                top: c.includes('n') ? '0%' : c.includes('s') ? '100%' : '50%',
                transform: `translate(-50%, -50%) scale(calc(${scale}))`,
                cursor: `${c}-resize`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

const transforms = {
  rotateLeft: RotateLeft01Icon,
  rotateRight: RotateRight01Icon,
  flipX: FlipHorizontalIcon,
  flipY: FlipVerticalIcon,
}

export function CropTools({
  framing,
  original,
  update,
  apply,
  disabled,
}: {
  framing: Framing
  original: HTMLDivElement
  update: (frame: Framing) => void
  apply: () => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  const { box, ratio, turns, mirrored } = framing
  const { clientWidth: w, clientHeight: h } = original
  const { width, height } = oriented(framing, w, h)
  const unchanged = !turns && !mirrored && box.width === width && box.height === height
  return (
    <>
      <PictureRatios
        ratio={ratio}
        choose={(ratio) => update({ ...centerCrop(width, height, ratio), turns, mirrored })}
        free={() => update({ ...framing, ratio: null })}
        disabled={disabled}
      />
      <PictureRow className="gap-0.5">
        {(['rotateLeft', 'rotateRight', 'flipX', 'flipY'] as const).map((name) => (
          <PanelButton
            key={name}
            label={t(`pictures.${name}`)}
            disabled={disabled}
            onClick={() => update(transformCrop(framing, width, height, name))}
          >
            <PaneIcon icon={transforms[name]} />
          </PanelButton>
        ))}
        <span className="ml-auto px-1 text-hint text-secondary tabular">
          {box.width} × {box.height} px
        </span>
      </PictureRow>
      <PictureRow className="picture-panel__footer justify-between">
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || (unchanged && !ratio)}
          onClick={() => update(centerCrop(w, h, null))}
        >
          {t('pictures.reset')}
        </Button>
        <Button size="sm" disabled={disabled || unchanged} onClick={apply}>
          {t('pictures.applyCrop')}
        </Button>
      </PictureRow>
    </>
  )
}
