import type { CanvasAgent } from './canvas-editor'
// Renderer-side helpers for arranging frames on a canvas page: preset definitions with icons,
// dropdown menu items, and imperative snap-guide rendering.

import {
  AspectRatioIcon,
  ComputerIcon,
  SmartPhone01Icon,
  Tablet01Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { TFunction } from 'i18next'
import type { Box, CanvasPage } from '@shared/canvas-doc'
import type { SnapGuide } from '@shared/space-geometry'
import type { MenuItem } from '@renderer/components/affect/app-shell'
import type { Camera } from './camera'

export {
  buildAddFrameOp,
  buildDeleteOps,
  buildFramePropOps,
  buildMoveOps,
  buildTidyOps,
  FRAME_COL_GAP,
  FRAME_ROW_GAP,
  FRAME_ROW_THRESHOLD,
  nextFrameName,
  splitDeletableFrames,
  type FramePropPatch,
  type TidyPlan,
} from '@shared/canvas-arrange'

export const DRAG_SLOP = 3
/** Duration of the tidy FLIP transition in milliseconds. */
export const TIDY_FLIP_MS = 260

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

/** Snap tolerance on screen, in CSS pixels; divided by zoom for canvas coordinates. */
export const SNAP_SCREEN_PX = 7
/** Keyboard arrow nudge step in canvas pixels. */
export const NUDGE_PX = 8
/** Keyboard Shift+arrow nudge step in canvas pixels. */
export const NUDGE_SHIFT_PX = 80

export type FramePresetId = 'desktop' | 'phone' | 'tablet' | 'wide'

export interface FramePreset {
  id: FramePresetId
  width: number
  height: number
  icon: IconSvgElement
}

/** Common frame sizes offered by Add frame. */
export const FRAME_PRESETS: readonly FramePreset[] = [
  { id: 'desktop', width: 1440, height: 900, icon: ComputerIcon },
  { id: 'phone', width: 402, height: 874, icon: SmartPhone01Icon },
  { id: 'tablet', width: 1024, height: 768, icon: Tablet01Icon },
  { id: 'wide', width: 1280, height: 720, icon: AspectRatioIcon },
]

export function formatPresetSize(preset: Pick<FramePreset, 'width' | 'height'>): string {
  return `${preset.width} × ${preset.height}`
}

/** Menu items for adding a new empty frame at one of the common sizes. */
export function addFrameMenuItems(
  t: TFunction<'artifacts'>,
  onAdd: (preset: FramePreset) => void,
): MenuItem[] {
  return FRAME_PRESETS.map((preset) => ({
    label: t(`canvas.presets.${preset.id}`),
    value: formatPresetSize(preset),
    icon: preset.icon,
    onSelect: () => onAdd(preset),
  }))
}

/** Imperatively updates snap-guide lines so dragging never triggers React re-renders. */
export function renderGuides(host: HTMLElement | null, guides: readonly SnapGuide[]): void {
  if (!host) return
  while (host.children.length > guides.length) host.lastElementChild?.remove()
  for (let i = 0; i < guides.length; i++) {
    const g = guides[i]!
    let el = host.children[i] as HTMLElement | undefined
    if (!el) {
      el = document.createElement('div')
      el.className = 'k-ce-guide'
      host.appendChild(el)
    }
    el.dataset.axis = g.axis
    if (g.axis === 'x') {
      el.style.left = `${g.at}px`
      el.style.top = `${g.from}px`
      el.style.height = `${Math.max(0, g.to - g.from)}px`
      el.style.width = ''
    } else {
      el.style.top = `${g.at}px`
      el.style.left = `${g.from}px`
      el.style.width = `${Math.max(0, g.to - g.from)}px`
      el.style.height = ''
    }
  }
}

export function animateTidy(
  root: HTMLElement,
  pages: readonly CanvasPage[],
  movedFrom: ReadonlyMap<string, { x: number; y: number }>,
) {
  const byId = new Map(pages.map((p) => [p.id, p]))
  for (const el of root.querySelectorAll<HTMLElement>('[data-frame-id]')) {
    const id = el.dataset.frameId
    if (!id) continue
    const from = movedFrom.get(id)
    const now = byId.get(id)
    if (!from || !now) continue
    const dx = from.x - now.x
    const dy = from.y - now.y
    if (dx === 0 && dy === 0) continue
    el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }], {
      duration: TIDY_FLIP_MS,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    })
  }
}

export function doingText(
  t: TFunction<'artifacts'>,
  agent: CanvasAgent,
  page: string | null,
): string | null {
  switch (agent.doing) {
    case 'read':
      return page ? t('board.agent.reading', { page }) : t('board.agent.readingArtifact')
    case 'write':
      return page ? t('board.agent.writing', { page }) : t('board.agent.writingArtifact')
    case 'draw':
      return page ? t('board.agent.drawing', { page }) : t('board.agent.writingArtifact')
    case 'move':
      return page ? t('board.agent.moving', { page }) : t('board.agent.writingArtifact')
    default:
      return null
  }
}
