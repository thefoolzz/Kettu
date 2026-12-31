import { useRef, type PointerEvent } from 'react'
import { useWorkspace } from './context'

export function useMarquee() {
  const { doc, clips, play } = useWorkspace()
  const box = useRef<HTMLDivElement>(null)
  const origin = useRef<{ x: number; y: number; extend: boolean } | null>(null)
  function pointer(e: PointerEvent<HTMLDivElement>) {
    const bounds = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - bounds.left, y: e.clientY - bounds.top }
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    origin.current = null
    if (!(e.target as Element).closest('.kv-row')) return false
    play.pause()
    origin.current = { ...pointer(e), extend: e.shiftKey || e.metaKey || e.ctrlKey }
    return true
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const from = origin.current
    const node = box.current
    if (!node || !from) return false
    const { x, y } = pointer(e)
    if (Math.hypot(x - from.x, y - from.y) < 3 && node.hidden) return true
    node.hidden = false
    node.style.left = Math.min(x, from.x) + 'px'
    node.style.top = Math.min(y, from.y) + 'px'
    node.style.width = Math.abs(x - from.x) + 'px'
    node.style.height = Math.abs(y - from.y) + 'px'
    return true
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const node = box.current
    const from = origin.current
    origin.current = null
    if (!node || !from) return false
    const bounds = node.getBoundingClientRect()
    const ids = new Set(from.extend ? clips.ids : [])
    const selecting = !node.hidden
    node.hidden = true
    if (selecting)
      for (const clip of e.currentTarget.querySelectorAll<HTMLElement>('.kv-clip')) {
        const rect = clip.getBoundingClientRect()
        if (
          rect.right > bounds.left &&
          rect.left < bounds.right &&
          rect.top < bounds.bottom &&
          rect.bottom > bounds.top
        )
          ids.add(clip.dataset.id!)
      }
    clips.pick(doc.clips.filter((clip) => ids.has(clip.id)))
    return !selecting
  }
  function cancel() {
    origin.current = null
    if (box.current) box.current.hidden = true
  }
  return { box, start, move, finish, cancel }
}
