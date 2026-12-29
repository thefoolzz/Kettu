import { useCallback, useEffect, useRef, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useSmartSelection } from './smart-selection'
import { AreaOverlay, type AreaActions } from './area-overlay'
import { moveBox, reframeArea, resized, type Handle } from './area-geometry'
import { cn } from '@renderer/lib/utils'
import type { NoteColor } from '@shared/canvas-doc'
import {
  addStroke,
  inkLayer,
  maskLayer,
  tint,
  type Crop,
  type Drawing,
  type MaskStep,
  type Operation,
  type Point,
  type Shape,
  type Stroke,
} from './pixels'

const PREVIEW_EDGE = 1600

// The silhouette follows the mask operations, including holes, without reading the photo again.
export function AreaPreview({
  steps,
  width,
  height,
  active,
}: {
  steps: MaskStep[]
  width: number
  height: number
  active: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx) return
    const side = el.width
    const scale = side / Math.max(width, height)
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    ctx.clearRect(0, 0, side, side)
    if (steps.length) {
      const color = getComputedStyle(el).getPropertyValue(active ? '--note-blue' : '--note-violet')
      ctx.drawImage(tint(maskLayer(w, h, steps, scale), color), (side - w) / 2, (side - h) / 2)
    }
  }, [steps, width, height, active])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      width={48}
      height={48}
      className="size-4 shrink-0 rounded-xs border border-border bg-canvas"
    />
  )
}

export interface Brush {
  shape: Shape
  op: Operation | null
  width: number
  color: NoteColor
}

export function Painting({
  drawing,
  src,
  tolerance,
  subject,
  area,
  hideMask,
  brush,
  width,
  height,
  commit,
  onStart,
}: {
  drawing: Drawing
  src?: string
  tolerance: number
  subject: boolean
  area?: { box: Crop; actions: AreaActions }
  hideMask: boolean
  brush: Brush | null
  width: number
  height: number
  commit: (next: Drawing) => void
  onStart?: () => void
}) {
  const { t } = useTranslation('artifacts')
  const canvas = useRef<HTMLCanvasElement>(null)
  const outline = useRef<HTMLDivElement>(null)
  type Drag = { pointer: number; box: DOMRect } & (
    | { kind: 'stroke'; stroke: Stroke; op: Operation | null }
    | { kind: 'adjust'; handle: Handle | 'move'; from: Crop; origin: Point; next: Crop }
  )
  const live = useRef<Drag | null>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const pending = useRef(0)
  const scale = Math.min(1, PREVIEW_EDGE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale)),
    h = Math.max(1, Math.round(height * scale))
  const draw = useCallback(
    (next: Drawing) => {
      const el = canvas.current
      const ctx = el?.getContext('2d')
      if (!el || !ctx) return
      ctx.clearRect(0, 0, w, h)
      const style = getComputedStyle(el)
      if (!hideMask || live.current)
        next.regions.forEach((region, i) => {
          if (!region.steps.length) return
          const mask = maskLayer(w, h, region.steps, scale)
          const active = i === next.active
          ctx.globalAlpha = active ? 0.42 : 0.22
          ctx.drawImage(
            tint(mask, style.getPropertyValue(active ? '--note-blue' : '--note-violet')),
            0,
            0,
          )
        })
      ctx.globalAlpha = 1
      if (next.ink.length) ctx.drawImage(inkLayer(w, h, next.ink, scale), 0, 0)
    },
    [w, h, scale, hideMask],
  )
  const finish = useCallback(() => {
    cancelAnimationFrame(pending.current)
    pending.current = 0
    live.current = null
    canvas.current?.removeAttribute('data-adjusting')
    canvas.current?.removeAttribute('data-painting')
    if (outline.current) outline.current.style.transform = ''
  }, [])
  useEffect(() => finish, [finish])
  useEffect(() => {
    // Pressing the image blurs the instruction field. Saving its text must not cancel the drag.
    if (!live.current) draw(drawing)
  }, [drawing, draw])
  // A tap should not replace a carefully drawn selection with a zero-area shape.
  const valid = (stroke: Stroke, box: DOMRect) => {
    const { shape, points } = stroke
    if (shape !== 'rect' && shape !== 'ellipse' && shape !== 'lasso') return true
    const first = points[0]!
    if (shape === 'lasso' && points.length < 3) return false
    return (
      points.some((p) => Math.abs(p.x - first.x) * box.width >= width) &&
      points.some((p) => Math.abs(p.y - first.y) * box.height >= height)
    )
  }
  const point = (event: PointerEvent, box: DOMRect): Point => ({
    x: Math.max(0, Math.min(width, ((event.clientX - box.left) * width) / box.width)),
    y: Math.max(0, Math.min(height, ((event.clientY - box.top) * height) / box.height)),
  })
  const movable = brush?.op === 'new'
  const first = drawing.regions[drawing.active]!.steps
  const oval =
    first.length === 1 && first[0]?.op !== 'invert' && first[0]?.stroke.shape === 'ellipse'
  const round = brush?.shape === 'brush' || brush?.shape === 'eraser'

  const smart = useSmartSelection(
    brush?.shape === 'smart' ? src : undefined,
    width,
    height,
    tolerance,
    subject,
    (stroke, op) => {
      if (!stroke) {
        draw(drawing)
        return
      }
      const next = addStroke(drawing, stroke, op ?? brush?.op ?? 'new')
      if (op) commit(next)
      else draw(next)
    },
  )
  const sample = (e: PointerEvent, box: DOMRect) => ({
    x: (e.clientX - box.left) / box.width,
    y: (e.clientY - box.top) / box.height,
  })
  const start = (event: PointerEvent, handle?: Handle | 'move') => {
    const el = canvas.current
    if (!el || !brush || event.button !== 0 || live.current) return
    event.preventDefault()
    event.stopPropagation()
    if (onStart) onStart()
    else el.focus({ preventScroll: true })
    const box = el.getBoundingClientRect()
    if (brush.shape === 'smart' && (!handle || event.altKey || event.shiftKey)) {
      smart.current(
        sample(event, box),
        event.altKey && first.length ? 'subtract' : event.shiftKey ? 'add' : (brush.op ?? 'new'),
      )
      return
    }
    const pointer = event.pointerId
    el.setPointerCapture(pointer)
    if (handle && area && !event.altKey && (handle !== 'move' || !event.shiftKey)) {
      el.setAttribute('data-adjusting', '')
      live.current = {
        kind: 'adjust',
        pointer,
        box,
        handle,
        from: area.box,
        next: area.box,
        origin: point(event, box),
      }
    } else {
      el.setAttribute('data-painting', '')
      const color = getComputedStyle(el).getPropertyValue(`--note-${brush.color}`)
      live.current = {
        kind: 'stroke',
        pointer,
        box,
        op: !brush.op
          ? null
          : event.altKey && first.length
            ? 'subtract'
            : event.shiftKey
              ? 'add'
              : brush.op,
        stroke: {
          shape: brush.shape,
          points: [point(event, box)],
          width: (brush.width * width) / box.width,
          color,
        },
      }
    }
  }

  const preview = (active: Drag) => {
    if (active.kind === 'stroke') {
      return valid(active.stroke, active.box)
        ? addStroke(drawing, active.stroke, active.op)
        : drawing
    }
    return reframeArea(drawing, active.from, active.next)
  }
  const move = (event: PointerEvent, done = false) => {
    const active = live.current
    if (!active || active.pointer !== event.pointerId) return
    const { box } = active
    const p = point(event, box)
    if (active.kind === 'adjust') {
      const { origin, from, handle } = active
      const delta = { x: Math.round(p.x - origin.x), y: Math.round(p.y - origin.y) }
      active.next =
        handle === 'move'
          ? moveBox(from, delta, width, height)
          : !delta.x && !delta.y
            ? from
            : resized(
                from,
                handle,
                delta,
                width,
                height,
                event.shiftKey ? from.width / from.height : null,
              )
    } else {
      const { stroke } = active
      if (stroke.shape === 'rect' || stroke.shape === 'ellipse' || stroke.shape === 'arrow')
        stroke.points[1] = p
      else stroke.points.push(p)
    }
    if (done) {
      finish()
      const next = preview(active)
      if (next !== drawing) commit(next)
      else draw(drawing)
    } else if (!pending.current) {
      pending.current = requestAnimationFrame(() => {
        pending.current = 0
        if (active.kind === 'adjust' && outline.current) {
          const { from, next } = active
          const x = ((next.x - from.x) * box.width) / width
          const y = ((next.y - from.y) * box.height) / height
          outline.current.style.transform = `translate(${x}px,${y}px) scale(${next.width / from.width},${next.height / from.height})`
        }
        draw(preview(active))
      })
    }
  }
  const cancel = useCallback(() => {
    if (!live.current) return
    finish()
    draw(drawing)
  }, [finish, draw, drawing])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (!live.current || event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [cancel])
  return (
    <>
      <canvas
        ref={canvas}
        width={w}
        height={h}
        tabIndex={-1}
        className={cn(
          'absolute inset-0 size-full touch-none outline-none',
          brush && 'pointer-events-auto cursor-crosshair',
        )}
        aria-label={t('pictures.mark')}
        onPointerDown={(event) => start(event)}
        onPointerMove={(event) => {
          if (brush?.shape === 'smart' && !live.current) {
            smart.current(sample(event, event.currentTarget.getBoundingClientRect()))
            return
          }
          if (round && ring.current && live.current?.kind !== 'adjust') {
            const box = live.current?.box ?? event.currentTarget.getBoundingClientRect()
            const p = point(event, box)
            ring.current.hidden = false
            ring.current.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${width / box.width})`
          }
          move(event)
        }}
        onPointerLeave={() => {
          if (brush?.shape === 'smart' && !live.current) smart.current()
          if (ring.current) ring.current.hidden = true
        }}
        onPointerUp={(event) => move(event, true)}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
      />
      {area && brush && !hideMask && (
        <AreaOverlay
          {...area}
          width={width}
          height={height}
          movable={movable}
          oval={oval}
          start={start}
          outline={outline}
        />
      )}
      {round && (
        <span
          ref={ring}
          hidden
          aria-hidden
          className="pointer-events-none absolute top-0 left-0 rounded-full border border-(--media-control-ink) ring-1 ring-(--media-control)"
          style={{ width: brush.width, height: brush.width }}
        />
      )}
    </>
  )
}
