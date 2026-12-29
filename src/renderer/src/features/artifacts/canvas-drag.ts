import type { Box, CanvasPage } from '@shared/canvas-doc'
import { frameActions } from '@shared/canvas-actions'
import {
  constrainAxis,
  dominantAxis,
  marqueeRect,
  selectInMarquee,
  snapBox,
  unionBoxes,
  type SnapAxis,
} from '@shared/space-geometry'
import { renderGuides, SNAP_SCREEN_PX, type DragState } from './canvas-arrange'

type FrameDrag = Extract<DragState, { kind: 'frames' }>
type Marquee = Extract<DragState, { kind: 'marquee' }>

/** A click can change the selection even when a lock prevents the drag. */
export function startFrameDrag(
  page: CanvasPage,
  pages: readonly CanvasPage[],
  shownSelection: readonly string[],
  setSelection: (ids: readonly string[]) => void,
  sx: number,
  sy: number,
  extend: boolean,
): FrameDrag | null {
  const already = shownSelection.includes(page.id)
  let nextIds: string[]
  let collapseTo: string | undefined
  let toggleOff: string | undefined
  if (extend) {
    if (already) {
      // Wait until pointerup to toggle off, so Shift-dragging an already-selected frame
      // locks the drag axis instead of deselecting it first.
      nextIds = [...shownSelection]
      toggleOff = page.id
    } else {
      nextIds = [...shownSelection, page.id]
      setSelection(nextIds)
    }
  } else if (already) {
    nextIds = [...shownSelection]
    if (shownSelection.length > 1) collapseTo = page.id
  } else {
    nextIds = [page.id]
    setSelection(nextIds)
  }
  const idSet = new Set(nextIds)
  if (pages.some((p) => idSet.has(p.id) && !frameActions(p).move)) {
    if (toggleOff) setSelection(nextIds.filter((id) => id !== toggleOff))
    else if (collapseTo) setSelection([collapseTo])
    return null
  }
  const origins = pages
    .filter((p) => idSet.has(p.id))
    .map((p) => ({ id: p.id, x: p.x, y: p.y, width: p.width, height: p.height }))
  const bounds = unionBoxes(origins)
  if (!bounds) {
    return null
  }
  const others = pages
    .filter((p) => !idSet.has(p.id))
    .map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height }))
  return {
    kind: 'frames',
    sx,
    sy,
    moved: false,
    ids: nextIds,
    origins,
    bounds,
    others,
    nodes: [],
    dx: 0,
    dy: 0,
    collapseTo,
    toggleOff,
  }
}

/** Keep preview offsets separate from the document until the pointer is released. */
export function previewFrameDrag(
  held: FrameDrag,
  sx: number,
  sy: number,
  z: number,
  event: Pick<React.PointerEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>,
  guides: HTMLElement | null,
) {
  let rawDx = (sx - held.sx) / z
  let rawDy = (sy - held.sy) / z
  let snapAxis: SnapAxis = 'both'
  if (event.shiftKey) {
    snapAxis = dominantAxis(rawDx, rawDy)
    const locked = constrainAxis(rawDx, rawDy)
    rawDx = locked.x
    rawDy = locked.y
  }
  const movedBox: Box = {
    x: held.bounds.x + rawDx,
    y: held.bounds.y + rawDy,
    width: held.bounds.width,
    height: held.bounds.height,
  }
  let dx = rawDx
  let dy = rawDy
  if (event.metaKey || event.ctrlKey || held.others.length === 0) {
    renderGuides(guides, [])
  } else {
    const snapped = snapBox(movedBox, held.others, SNAP_SCREEN_PX / z, { axis: snapAxis })
    dx = rawDx + snapped.dx
    dy = rawDy + snapped.dy
    renderGuides(guides, snapped.guides)
  }
  held.dx = Math.round(dx)
  held.dy = Math.round(dy)
  const translate = `${held.dx}px ${held.dy}px`
  for (const node of held.nodes) node.style.translate = translate
}

export function previewMarquee(
  held: Marquee,
  pages: readonly CanvasPage[],
  nowCanvas: Marquee['start'],
  marquee: HTMLElement | null,
  setSelection: (ids: readonly string[]) => void,
) {
  const rect = marqueeRect(held.start, nowCanvas)
  if (marquee) {
    marquee.hidden = false
    marquee.style.left = `${rect.x}px`
    marquee.style.top = `${rect.y}px`
    marquee.style.width = `${rect.width}px`
    marquee.style.height = `${rect.height}px`
  }
  const hits = selectInMarquee(pages, held.start, nowCanvas)
  const next = held.prior.length > 0 ? [...new Set([...held.prior, ...hits])] : hits
  const key = next.join('\0')
  if (key !== held.lastKey) {
    held.lastKey = key
    setSelection(next)
  }
}

export function clearDragVisuals(
  held: DragState | null,
  guides: HTMLElement | null,
  marquee: HTMLElement | null,
) {
  if (held?.kind === 'frames') {
    for (const node of held.nodes) node.style.translate = ''
    renderGuides(guides, [])
  } else if (held?.kind === 'marquee' && marquee) {
    marquee.hidden = true
  }
}
