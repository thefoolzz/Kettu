import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useStore } from 'zustand'
import { clipLocked, isSound, isText } from '@shared/video'
import { useWorkspace } from './context'
import { end } from '@shared/video/operations'

/** Keep selection and resize controls outside the composition used by the export worker. */
export function LayerHandles({ screen }: { screen: RefObject<HTMLDivElement | null> }) {
  const { play, selected, doc } = useWorkspace()
  const frame = useStore(play.store, (s) => (s.playing ? -1 : s.frame))
  const outline = useRef<HTMLDivElement>(null)
  const shown =
    selected &&
    !isSound(selected.track) &&
    !doc.hidden?.includes(selected.track) &&
    !clipLocked(doc, selected) &&
    selected.start <= frame &&
    frame < end(selected)
  useLayoutEffect(() => {
    const root = screen.current
    const box = outline.current
    if (!root || !box || !shown) return
    const place = () => {
      const scene = root.querySelector<HTMLElement>('[data-video-scene]')
      const layer = scene?.querySelector<HTMLElement>(
        '[data-video-layer="' + CSS.escape(selected.id) + '"]',
      )
      if (!layer || !scene) {
        box.hidden = true
        return
      }
      const rect = layer.getBoundingClientRect()
      const bounds = scene.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      box.hidden = false
      box.style.left = ((rect.left - bounds.left) / bounds.width) * 100 + '%'
      box.style.top = ((rect.top - bounds.top) / bounds.height) * 100 + '%'
      box.style.width = (rect.width / bounds.width) * 100 + '%'
      box.style.height = (rect.height / bounds.height) * 100 + '%'
    }
    const request = requestAnimationFrame(place)
    return () => cancelAnimationFrame(request)
  }, [screen, selected, shown, frame, doc.ratio])
  if (!shown) return null
  return (
    <div
      ref={outline}
      aria-hidden
      className="kv-handles"
      data-text={isText(selected.track) || undefined}
    >
      {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((corner) => (
        <span key={corner} data-video-layer={selected.id} data-resize={corner} />
      ))}
    </div>
  )
}
