import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { CANVAS_BLANK_PAGE_HASH } from '@shared/artifact-canvas'
import type { CanvasPage } from '@shared/canvas-doc'
import { livePages, stepLive, type Camera, type Size } from './camera'
import type { EditorFrame } from './editor'
import { useFailedFrames } from './frame-failures'

/** The live frames at most, nearest the middle first; the others near the view show pictures. */
const LIVE_MAX = 16

export function useCanvasFrames({
  pages,
  projected,
  url,
  files,
  sums,
  camera,
  view,
  reloads,
}: {
  pages: readonly CanvasPage[]
  projected: boolean
  url: string
  files: ReadonlySet<string>
  sums?: ReadonlyMap<string, string> | null
  camera: RefObject<Camera>
  view: RefObject<Size>
  reloads: number
}) {
  const liveFrame = useRef(0)
  const started = useRef(false)
  const [live, setLive] = useState<ReadonlySet<string>>(new Set())
  const [near, setNear] = useState<ReadonlySet<string>>(new Set())
  const liveNow = useRef(live)
  // The live pages that have loaded, or loaded long enough for the next to start.
  const settled = useRef(new Set<string>())
  const frames = useRef(new Map<string, HTMLIFrameElement>())
  const editorFrames = useRef(new Map<string, EditorFrame>())
  const isBlank = useCallback(
    (p: Pick<CanvasPage, 'file'>) =>
      !files.has(p.file) || sums?.get(p.file) === CANVAS_BLANK_PAGE_HASH,
    [files, sums],
  )
  const { failed: failedFrames, forget: forgetFailed } = useFailedFrames(url)
  // Retry loads a failed frame again, in a new frame.
  const [retries, setRetries] = useState<ReadonlyMap<string, number>>(() => new Map())
  const retryFrame = (p: { id: string; file: string }) => {
    forgetFailed(p.file)
    setRetries((was) => new Map(was).set(p.id, (was.get(p.id) ?? 0) + 1))
  }
  // A frame whose file the host answered with an error: it says why in its place.
  const faultOf = (p: { file: string }): number | null =>
    !isBlank(p) ? (failedFrames.get(p.file) ?? null) : null
  const faults = new Set(pages.filter((p) => faultOf(p) !== null).map((p) => p.id))
  // Live pages follow the camera, nearest first, one more each time the last has settled; a page
  // without real content yet has nothing to load. The others near the view show their pictures.
  const syncLive = useCallback(() => {
    // Projections stay mounted across camera moves to keep each reader's position.
    if (projected) return
    cancelAnimationFrame(liveFrame.current)
    const update = () => {
      const around = livePages(pages, camera.current, view.current)
        .map((i) => pages[i]!)
        .filter((p) => !isBlank(p))
        .map((p) => p.id)
      setNear((was) =>
        was.size === around.length && around.every((id) => was.has(id)) ? was : new Set(around),
      )
      // A failed frame unmounts before it can report that it settled.
      for (const page of pages) {
        if (failedFrames.has(page.file) && liveNow.current.has(page.id))
          settled.current.add(page.id)
      }
      const next = stepLive(liveNow.current, around.slice(0, LIVE_MAX), settled.current)
      if (next === liveNow.current) return
      for (const id of settled.current) if (!next.has(id)) settled.current.delete(id)
      liveNow.current = next
      setLive(next)
    }
    // Start the nearest frame with the initial camera. Coalesce later camera moves per frame.
    if (!started.current && view.current.width > 0 && view.current.height > 0) {
      started.current = true
      update()
    } else liveFrame.current = requestAnimationFrame(update)
  }, [pages, isBlank, projected, camera, view, failedFrames])
  const pageSettled = useCallback(
    (id: string) => {
      if (settled.current.has(id) || !liveNow.current.has(id)) return
      settled.current.add(id)
      syncLive()
    },
    [syncLive],
  )

  // Reload loads every live page again, in place.
  const [mountedAt] = useState(reloads)
  useEffect(() => {
    if (reloads === mountedAt) return
    for (const frame of frames.current.values()) frame.setAttribute('src', frame.src)
  }, [reloads, mountedAt])

  useEffect(() => {
    syncLive()
    return () => cancelAnimationFrame(liveFrame.current)
  }, [syncLive])

  return {
    frames,
    editorFrames,
    near,
    live,
    syncLive,
    pageSettled,
    isBlank,
    retries,
    retryFrame,
    faults,
    faultOf,
  }
}
