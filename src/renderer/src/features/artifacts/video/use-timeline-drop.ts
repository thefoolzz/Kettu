import { useRef, useState, type RefObject } from 'react'
import { useDragDropMonitor, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/react'
import { videoLength } from '@shared/video'
import { findTemplate } from '@shared/video/template-catalog'
import { templateInput } from '@shared/video/template-input'
import { useTemplateAction } from './use-template-action'
import { useWorkspace } from './context'
import { clamp, insertionPoint } from '@shared/video/operations'

/** The same hit test places the guide and commits the drop, even on a scrolled timeline. */
export function useTimelineDrop(scroll: RefObject<HTMLDivElement | null>, scale: number) {
  const { doc, placeAsset, sources } = useWorkspace()
  const { commit } = useTemplateAction()
  const guide = useRef<HTMLDivElement>(null)
  const [draggingMedia, setDraggingMedia] = useState(false)
  function locate(event: DragMoveEvent | DragEndEvent, point: { x: number; y: number }) {
    if (!scroll.current) return
    const id = event.operation.source?.data.assetId
    const asset = doc.assets.find((entry) => entry.id === id)
    const template = findTemplate(event.operation.source?.data.template?.id)
    if (!template && (!asset || !sources[asset.id])) return
    const lane = document
      .elementsFromPoint(point.x, point.y)
      .find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement &&
          element.classList.contains('kv-row') &&
          !!scroll.current?.contains(element),
      )
    const track = lane?.dataset.track
    if (
      !lane ||
      (track !== 'main' && track !== 'overlay' && track !== 'voice' && track !== 'music')
    )
      return
    if (
      (template && track !== 'main') ||
      (asset?.kind === 'audio') !== (track === 'voice' || track === 'music') ||
      doc.locked.includes(track)
    )
      return
    const rect = lane.getBoundingClientRect()
    const x = ((point.x - rect.left) * lane.offsetWidth) / rect.width
    const at = clamp(Math.round(x / scale), 0, videoLength(doc))
    return {
      template,
      asset,
      track,
      lane,
      frame: track === 'main' ? insertionPoint(doc, at) : at,
    } as const
  }
  useDragDropMonitor({
    onDragStart(event) {
      // Templates only target the main track. Expanding empty tracks would move that target.
      if (event.operation.source?.data.assetId) setDraggingMedia(true)
    },
    onDragMove(event) {
      if (!guide.current) return
      const target = locate(event, event.to ?? event.operation.position.current)
      guide.current.hidden = !target
      if (!target) return
      guide.current.style.transform =
        'translate(' + target.frame * scale + 'px,' + target.lane.offsetTop + 'px)'
      guide.current.style.height = target.lane.offsetHeight + 'px'
    },
    onDragEnd(event) {
      setDraggingMedia(false)
      if (guide.current) guide.current.hidden = true
      if (event.canceled) return
      const target = locate(event, event.operation.position.current)
      if (target?.template) {
        const { template, slot } = event.operation.source!.data
        if (!templateInput(template) || template.id !== target.template.id) return
        const index = Number.isInteger(slot) && target.template.slots[slot] ? slot : 0
        commit({ op: 'template', frame: target.frame, template }, undefined, index)
      } else if (target?.asset) placeAsset(target.asset, target.track, target.frame)
    },
  })
  return { guide, draggingMedia }
}
