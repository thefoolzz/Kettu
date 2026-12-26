import type { ReactNode } from 'react'
import type { Box, CanvasPage } from '@shared/canvas-doc'
import { NAME_MIN_WIDTH, type Camera } from './camera'
import { contains } from './canvas-model'

/** Typed artifacts can put several live views of the same file on a read-only canvas. */
export interface CanvasProjection {
  frame: (page: CanvasPage) => ReactNode
  label: (page: CanvasPage, open: () => void) => ReactNode
  scroll: (page: CanvasPage, dx: number, dy: number) => void
}

/** The ground's dots, 22 canvas pixels apart, doubled until they are at least 12 px apart. */
export function dotGap(z: number): number {
  let gap = 22 * z
  while (gap < 12) gap *= 2
  return gap
}

/** Hides a frame's name row where the frame is too narrow on screen for it, unless it is selected. */
export function fitLabels(layer: HTMLElement | undefined, z: number): void {
  if (!layer) return
  for (const label of layer.querySelectorAll<HTMLElement>('.k-ce-label')) {
    const narrow = Number(label.dataset.width) * z < NAME_MIN_WIDTH
    const visibility = narrow && label.dataset.selected === undefined ? 'hidden' : ''
    if (label.style.visibility !== visibility) label.style.visibility = visibility
  }
}

const SPACE_CONTROL_SELECTOR =
  'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="radio"], [role="checkbox"], [role="switch"], [role="tab"], [role="treeitem"]'

const ARROW_WIDGET_SELECTOR =
  '[role="tree"], [role="radiogroup"], [role="tablist"], [role="separator"]'

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="menu"], [role="listbox"]',
    )
  ) {
    return true
  }
  return false
}

export function isSpaceControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(SPACE_CONTROL_SELECTOR))
}

export function isArrowWidgetTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(ARROW_WIDGET_SELECTOR))
}

export type DragState =
  | {
      kind: 'pan'
      sx: number
      sy: number
      camera: Camera
      moved: boolean
      pick?: { page: string; x: number; y: number; at: { x: number; y: number } }
    }
  | {
      kind: 'frames'
      sx: number
      sy: number
      moved: boolean
      ids: string[]
      origins: Array<{ id: string; x: number; y: number; width: number; height: number }>
      bounds: Box
      others: Box[]
      nodes: HTMLElement[]
      dx: number
      dy: number
      collapseTo?: string
      toggleOff?: string
    }
  | {
      kind: 'marquee'
      sx: number
      sy: number
      start: { x: number; y: number }
      prior: string[]
      beforeMarquee: string[]
      moved: boolean
      lastKey: string
    }

/** The topmost frame at a canvas point, including its label band. */
export function frameAtPoint(
  pages: readonly CanvasPage[],
  x: number,
  y: number,
  band: number,
): { page: CanvasPage; named: boolean } | null {
  for (let i = pages.length - 1; i >= 0; i--) {
    const page = pages[i]!
    if (contains(page, x, y)) return { page, named: false }
    if (contains({ ...page, y: page.y - band, height: band }, x, y)) return { page, named: true }
  }
  return null
}
