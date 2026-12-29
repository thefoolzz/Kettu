import { useEffect, useEffectEvent, type RefObject } from 'react'
import type { Box, CanvasPage } from '@shared/canvas-doc'
import { frameActions } from '@shared/canvas-actions'
import { clearDragVisuals } from './canvas-drag'
import { unionBoxes } from '@shared/space-geometry'
import type { CanvasDocState } from './use-canvas-doc'
import type { usePictureBoard } from './picture-board'
import { useShell } from './viewer-shell-context'
import { buildMoveOps, NUDGE_PX, NUDGE_SHIFT_PX, type DragState } from './canvas-arrange'
import { isFocusWithinArtifactViewer } from '@shared/artifact-left-card-focus'
import { isEditableTarget, isSpaceControlTarget, isArrowWidgetTarget } from './canvas-key-targets'

export function useCanvasKeys({
  arrangeMode,
  pictureBoard,
  pictures,
  canvas,
  pages,
  following,
  shownSelection,
  setSelection,
  deleteFrames,
  revealFrame,
  root,
  stage,
  guidesRef,
  marqueeRef,
  drag,
  atFit,
  spaceHeldRef,
  setSpaceHeld,
  setPanning,
  setDraggingFrames,
}: {
  arrangeMode: boolean
  pictureBoard: boolean
  pictures: ReturnType<typeof usePictureBoard>
  canvas: CanvasDocState
  pages: readonly CanvasPage[]
  following: string | null
  shownSelection: readonly string[]
  setSelection: (ids: readonly string[]) => void
  deleteFrames: (ids: readonly string[]) => void
  revealFrame: (box: Box) => void
  root: RefObject<HTMLDivElement | null>
  stage: RefObject<HTMLDivElement | null>
  guidesRef: RefObject<HTMLDivElement | null>
  marqueeRef: RefObject<HTMLDivElement | null>
  drag: RefObject<DragState | null>
  atFit: RefObject<boolean>
  spaceHeldRef: RefObject<boolean>
  setSpaceHeld: (held: boolean) => void
  setPanning: (panning: boolean) => void
  setDraggingFrames: (dragging: boolean) => void
}) {
  const { where } = useShell()
  const pictureKey = useEffectEvent((event: KeyboardEvent) => {
    if (!pictureBoard) return false
    if (pictures.active) return event.code !== 'Space'
    const key = event.key.toLowerCase()
    if (pictures.pen && key === 'escape') pictures.finishPen()
    else if ((event.metaKey || event.ctrlKey) && !event.altKey && ['a', 'i', 'd'].includes(key)) {
      const ids = pages.filter((p) => p.id !== pictures.reference?.key).map((p) => p.id)
      setSelection(
        key === 'a' ? ids : key === 'd' ? [] : ids.filter((id) => !shownSelection.includes(id)),
      )
    } else return false
    event.preventDefault()
    return true
  })

  // Keyboard shortcuts for Edit mode on the whole canvas: Undo/Redo, Delete, Select all, Nudge,
  // Esc-cancel drag, and Space-pan. Strictly scoped to focus within this artifact viewer.
  useEffect(() => {
    if (!arrangeMode) {
      spaceHeldRef.current = false
      setSpaceHeld(false)
      return
    }
    // Capture-phase Escape cancels an active frame drag or marquee BEFORE ArtifactViewer's
    // bubble-phase Escape handler can clear selection or close cards.
    const onDragEscapeCapture = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
      const activeDrag = drag.current
      if (!activeDrag || activeDrag.kind === 'pan') return
      drag.current = null
      setPanning(false)
      setDraggingFrames(false)
      clearDragVisuals(activeDrag, guidesRef.current, marqueeRef.current)
      if (activeDrag.kind === 'marquee') setSelection(activeDrag.beforeMarquee)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const onWinKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (!stage.current || stage.current.offsetParent === null) return

      const active = document.activeElement
      const viewerRoot = root.current?.closest('.avs') ?? root.current
      if (
        !isFocusWithinArtifactViewer({
          where,
          hasActive: Boolean(active),
          activeIsBody: active === document.body,
          activeInsideViewer: Boolean(active && viewerRoot?.contains(active)),
        })
      ) {
        return
      }
      if (isEditableTarget(event.target) || isEditableTarget(active)) return
      if (pictureKey(event)) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && !event.altKey) {
        const lower = event.key.toLowerCase()
        if (lower === 'z') {
          event.preventDefault()
          if (event.shiftKey) canvas.redo()
          else canvas.undo()
          return
        }
        if (lower === 'y' && !event.metaKey) {
          event.preventDefault()
          canvas.redo()
          return
        }
        if (lower === 'a') {
          event.preventDefault()
          setSelection(pages.map((p) => p.id))
          return
        }
        return
      }
      if (event.altKey) return
      if (event.code === 'Space') {
        if (isSpaceControlTarget(event.target) || isSpaceControlTarget(active)) return
        event.preventDefault()
        if (!spaceHeldRef.current) {
          spaceHeldRef.current = true
          setSpaceHeld(true)
        }
        return
      }
      if ((event.key === 'Backspace' || event.key === 'Delete') && shownSelection.length > 0) {
        event.preventDefault()
        deleteFrames(shownSelection)
        return
      }
      if (event.key === 'Escape' && !following && shownSelection.length > 0) {
        event.preventDefault()
        setSelection([])
        return
      }
      if (event.shiftKey && event.code === 'Digit2' && shownSelection.length > 0) {
        const box = unionBoxes(pages.filter((p) => shownSelection.includes(p.id)))
        if (box) {
          event.preventDefault()
          revealFrame(box)
        }
        return
      }
      if (
        shownSelection.length > 0 &&
        !isArrowWidgetTarget(event.target) &&
        !isArrowWidgetTarget(active) &&
        (event.key === 'ArrowUp' ||
          event.key === 'ArrowDown' ||
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight')
      ) {
        const step = event.shiftKey ? NUDGE_SHIFT_PX : NUDGE_PX
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        const targets = pages.filter((p) => shownSelection.includes(p.id))
        if (targets.some((page) => !frameActions(page).move)) {
          event.preventDefault()
          return
        }
        const ops = buildMoveOps(targets, dx, dy)
        if (ops.length > 0) {
          event.preventDefault()
          atFit.current = false
          canvas.apply(ops)
        }
      }
    }
    const onWinKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space' && spaceHeldRef.current) {
        spaceHeldRef.current = false
        setSpaceHeld(false)
      }
    }
    const onWinBlur = () => {
      if (spaceHeldRef.current) {
        spaceHeldRef.current = false
        setSpaceHeld(false)
      }
    }
    window.addEventListener('keydown', onDragEscapeCapture, true)
    window.addEventListener('keydown', onWinKeyDown)
    window.addEventListener('keyup', onWinKeyUp)
    window.addEventListener('blur', onWinBlur)
    return () => {
      window.removeEventListener('keydown', onDragEscapeCapture, true)
      window.removeEventListener('keydown', onWinKeyDown)
      window.removeEventListener('keyup', onWinKeyUp)
      window.removeEventListener('blur', onWinBlur)
    }
  }, [
    arrangeMode,
    where,
    canvas,
    pages,
    following,
    shownSelection,
    setSelection,
    deleteFrames,
    revealFrame,
    root,
    stage,
    guidesRef,
    marqueeRef,
    drag,
    atFit,
    spaceHeldRef,
    setSpaceHeld,
    setPanning,
    setDraggingFrames,
  ])
}
