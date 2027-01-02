import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { clamp } from '@shared/video/timing'

const centered = { zoom: 100, x: 0, y: 0 }
type Position = typeof centered

function constrain(position: Position, node: HTMLDivElement) {
  const limit = (size: number) => Math.max(0, (size * (position.zoom / 100 - 1)) / 2)
  const x = limit(node.offsetWidth)
  const y = limit(node.offsetHeight)
  return { ...position, x: clamp(position.x, -x, x), y: clamp(position.y, -y, y) }
}

export function useCanvasView(screen: RefObject<HTMLDivElement | null>, enabled: boolean) {
  const [view, move] = useState(centered)
  const [pan, setPan] = useState(false)
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const hand = enabled && pan && view.zoom > 100
  function zoom(value: number) {
    const node = screen.current
    if (!node) return
    if (value <= 100) setPan(false)
    move((position) => constrain({ ...position, zoom: value }, node))
  }
  useEffect(() => {
    const node = screen.current
    const viewport = node?.parentElement
    if (!enabled || !node || !viewport) return
    function scroll(e: WheelEvent) {
      if (!node || !viewport || (!e.ctrlKey && !e.metaKey)) return
      e.preventDefault()
      const bounds = viewport.getBoundingClientRect()
      const dx = e.clientX - bounds.left - bounds.width / 2
      const dy = e.clientY - bounds.top - bounds.height / 2
      move((position) => {
        const zoom = clamp(Math.round(position.zoom * Math.exp(-e.deltaY * 0.006)), 50, 400)
        const k = zoom / position.zoom
        return constrain(
          { zoom, x: dx - (dx - position.x) * k, y: dy - (dy - position.y) * k },
          node,
        )
      })
    }
    const observer = new ResizeObserver(() =>
      move((position) => {
        const next = constrain(position, node)
        return next.x === position.x && next.y === position.y ? position : next
      }),
    )
    observer.observe(node)
    viewport.addEventListener('wheel', scroll, { passive: false })
    return () => {
      observer.disconnect()
      viewport.removeEventListener('wheel', scroll)
    }
  }, [enabled, screen])

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!enabled || view.zoom <= 100 || !(e.button === 1 || (e.button === 0 && hand))) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    pointer.current = { id: e.pointerId, x: e.clientX - view.x, y: e.clientY - view.y }
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const origin = pointer.current
    if (!screen.current || !origin || origin.id !== e.pointerId) return
    move(
      constrain(
        { zoom: view.zoom, x: e.clientX - origin.x, y: e.clientY - origin.y },
        screen.current,
      ),
    )
  }
  function release(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerId === pointer.current?.id) pointer.current = null
  }
  return {
    zoom: view.zoom,
    setZoom: zoom,
    hand,
    setPan,
    style:
      enabled && view.zoom !== 100
        ? {
            '--kv-zoom': view.zoom / 100,
            transform: `translate(${view.x}px,${view.y}px) scale(${view.zoom / 100})`,
          }
        : {},
    events: {
      onPointerDownCapture: begin,
      onPointerMove: drag,
      onPointerUp: release,
      onLostPointerCapture: release,
      onPointerCancel: release,
    },
  }
}
export type CanvasView = ReturnType<typeof useCanvasView>
