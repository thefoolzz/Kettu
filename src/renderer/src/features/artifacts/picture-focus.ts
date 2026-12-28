import { useLayoutEffect, useEffectEvent, useRef, type RefObject } from 'react'
import type { CanvasPage } from '@shared/canvas-doc'
import { useShell } from './viewer-shell-context'
import { fitBox, type Camera, type Size } from './camera'

// Editing a frame in a set needs more room than selecting it. Only batch expansion needs the overview.
export function usePictureFocus(
  frame: CanvasPage | undefined,
  camera: RefObject<Camera>,
  fitted: RefObject<boolean>,
  view: RefObject<Size>,
  covered: RefObject<{ left: number; right: number; top: number }>,
  moveTo: (next: Camera, fit?: boolean) => void,
  landing: () => Camera,
) {
  const {
    body,
    targets: { dock },
  } = useShell()
  const previous = useRef<{ camera: Camera; fitted: boolean } | null>(null)
  const focus = useEffectEvent((bottom: number) => {
    if (!frame) {
      const before = previous.current
      previous.current = null
      if (before) moveTo(before.fitted ? landing() : before.camera, before.fitted)
      return
    }
    const { left, right, top } = covered.current
    const target = fitBox(frame, view.current, top, bottom, left, right)
    const { x, y, z } = camera.current
    if (
      target.z <= z &&
      frame.x * z + x >= left &&
      frame.y * z + y >= top &&
      (frame.x + frame.width) * z + x <= view.current.width - right &&
      (frame.y + frame.height) * z + y <= view.current.height - bottom
    )
      return
    previous.current ??= { camera: camera.current, fitted: fitted.current }
    moveTo(target)
  })
  useLayoutEffect(() => {
    // Keep the largest clearance until leaving this photo so a preview never bounces
    // back down over the controls when the panel loses a row.
    let height = dock?.offsetHeight ?? 0
    focus(height)
    if (!frame?.id || !dock) return
    let width = body?.clientWidth
    let available = body?.clientHeight
    let pending = 0
    const observer = new ResizeObserver(() => {
      const resized = body?.clientWidth !== width || body?.clientHeight !== available
      if (!resized && dock.offsetHeight <= height) return
      width = body?.clientWidth
      available = body?.clientHeight
      height = dock.offsetHeight
      // The stage updates its viewport in its own observer.
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => focus(height))
    })
    observer.observe(dock)
    if (body) observer.observe(body)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(pending)
    }
  }, [frame?.id, dock, body])
}
