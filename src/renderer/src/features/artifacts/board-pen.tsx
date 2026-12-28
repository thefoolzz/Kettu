import { useState, useRef, type RefObject, type PointerEvent } from 'react'
import { CANVAS_LIMITS, canvasId, type CanvasNote } from '@shared/canvas-doc'
import type { Camera } from './camera'
import { NoteView } from './canvas-parts'
import type { CanvasDocState } from './use-canvas-doc'
export type Pen = 'pen' | 'arrow' | 'eraser'
type Mark = Extract<CanvasNote, { kind: 'pen' }> | Extract<CanvasNote, { x1: number }>

function touches(note: CanvasNote, x: number, y: number, radius: number) {
  if (note.locked || note.by || (note.kind !== 'pen' && note.kind !== 'arrow')) return false
  const pts = note.kind === 'pen' ? note.points : [note.x1, note.y1, 1, note.x2, note.y2, 1]
  for (let i = 0; i < pts.length; i += 3) {
    const ax = pts[i]!,
      ay = pts[i + 1]!
    const dx = (pts[i + 3] ?? ax) - ax,
      dy = (pts[i + 4] ?? ay) - ay
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot(x - ax - t * dx, y - ay - t * dy) <= radius + note.width / 2) return true
  }
  return false
}

export function BoardPen({
  tool,
  canvas,
  page,
  camera,
}: {
  tool: Pen
  canvas: CanvasDocState
  page: string
  camera: RefObject<Camera>
}) {
  const [mark, setMark] = useState<{ note: Mark; view: Camera } | null>(null)
  const active = useRef<{ id: number; note: Mark } | null>(null)
  const point = (e: PointerEvent) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const { x, y, z } = camera.current
    return { x: (e.clientX - rect.left - x) / z, y: (e.clientY - rect.top - y) / z, z }
  }
  const erase = (e: PointerEvent) => {
    const { x, y, z } = point(e)
    const hit = canvas.doc?.notes.findLast((n) => n.canvas === page && touches(n, x, y, 8 / z))
    if (hit) canvas.apply([{ op: 'remove', id: hit.id }])
  }
  const move = (e: PointerEvent, done = false) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    if (tool === 'eraser') {
      erase(e)
      return
    }
    const drag = active.current
    if (!drag || drag.id !== e.pointerId) return
    const { x, y } = point(e)
    const n = drag.note
    if (n.kind === 'pen') {
      if (n.points.length < CANVAS_LIMITS.penNumbers) n.points.push(x, y, e.pressure || 0.5)
    } else {
      n.x2 = x
      n.y2 = y
    }
    if (done) {
      active.current = null
      setMark(null)
      canvas.apply([{ op: 'add', object: { type: 'note', ...n } }])
    } else setMark({ note: { ...n }, view: camera.current })
  }
  return (
    <div
      className="absolute inset-0 z-10 cursor-crosshair touch-none"
      onPointerDown={(e) => {
        if (e.button !== 0 || active.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        if (tool === 'eraser') {
          erase(e)
          return
        }
        const { x, y, z } = point(e)
        const common = {
          id: canvasId('n'),
          canvas: page,
          color: 'red' as const,
          locked: false,
          by: null,
          width: Math.max(1, Math.min(24, Math.round(4 / z))),
        }
        const note: Mark =
          tool === 'pen'
            ? { ...common, kind: 'pen', points: [x, y, e.pressure || 0.5], marker: false }
            : { ...common, kind: 'arrow', x1: x, y1: y, x2: x, y2: y, from: null, to: null }
        active.current = { id: e.pointerId, note }
      }}
      onPointerMove={(e) => move(e)}
      onPointerUp={(e) => move(e, true)}
      onPointerCancel={() => {
        setMark(null)
        active.current = null
      }}
    >
      {mark && (
        <div
          className="k-ce__layer pointer-events-none"
          style={{
            transform: `translate(${mark.view.x}px,${mark.view.y}px) scale(${mark.view.z})`,
          }}
        >
          <NoteView note={mark.note} pages={[]} doneBy={null} />
        </div>
      )}
    </div>
  )
}
