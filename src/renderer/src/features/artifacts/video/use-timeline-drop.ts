import { useRef, useState, type RefObject } from 'react'
import { useDragDropMonitor, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/react'
import { clipLocked, videoLength, type VideoTrack } from '@shared/video'
import { catalogTemplate, catalogSound, sameResource, isResourceRef } from '@shared/video/catalog'
import { transitionWindow } from '@shared/video/transitions'
import { mainClips } from '@shared/video/timing'
import { useAudio } from './use-audio'
import { useCut } from './use-cut'
import { findTemplate } from '@shared/video/template-catalog'
import { templateInput } from '@shared/video/template-input'
import { useTemplateAction } from './use-template-action'
import { useWorkspace } from './context'
import { clamp, insertionPoint } from '@shared/video/operations'

/** The same hit test places the guide and commits the drop, even on a scrolled timeline. */
export function useTimelineDrop(scroll: RefObject<HTMLDivElement | null>, scale: number) {
  const { doc, placeAsset, sources, catalog } = useWorkspace()
  const { commit } = useTemplateAction()
  const cut = useCut()
  const audio = useAudio()
  const guide = useRef<HTMLDivElement>(null)
  const [dropTracks, setDropTracks] = useState<VideoTrack[]>([])
  const draggingMedia = dropTracks.length > 0
  function soundFor(ref: unknown) {
    return isResourceRef(ref) ? catalogSound(catalog, ref.id, ref.version) : undefined
  }
  function locate(event: DragMoveEvent | DragEndEvent, point: { x: number; y: number }) {
    if (!scroll.current) return
    const id = event.operation.source?.data.assetId
    const asset = doc.assets.find((entry) => entry.id === id)
    const data = event.operation.source?.data
    const template = catalogTemplate(catalog, data?.template?.id, data?.template?.version)
    const ref = data?.transition
    const transition = isResourceRef(ref)
      ? cut.items.find((item) => sameResource(item, ref))
      : undefined
    const sound = soundFor(data?.sound)
    if (!sound && !template && !transition && (!asset || !sources[asset.id])) return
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
      (track !== 'main' &&
        track !== 'overlay' &&
        track !== 'voice' &&
        track !== 'sfx' &&
        track !== 'music')
    )
      return
    if (
      (template && track !== 'main') ||
      (sound
        ? sound.kind !== track
        : (asset?.kind === 'audio') !==
          (track === 'voice' || track === 'music' || track === 'sfx')) ||
      doc.locked.includes(track)
    )
      return
    const rect = lane.getBoundingClientRect()
    const x = ((point.x - rect.left) * lane.offsetWidth) / rect.width
    const at = clamp(Math.round(x / scale), 0, videoLength(doc))
    if (transition) {
      if (track !== 'main') return
      const main = mainClips(doc)
      const candidates = main.filter(
        (clip, index) =>
          Math.abs(x - clip.start * scale) <= 28 &&
          !clipLocked(doc, clip) &&
          transitionWindow(main, index, doc.fps).enabled,
      )
      const clip = candidates.sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0]
      if (!clip) return
      return { transition, clip, lane, frame: clip.start } as const
    }
    return {
      template,
      sound,
      asset,
      track,
      lane,
      frame: track === 'main' ? insertionPoint(doc, at) : at,
    } as const
  }
  useDragDropMonitor({
    onDragStart(event) {
      const data = event.operation.source?.data
      const sound = soundFor(data?.sound)
      if (sound) {
        setDropTracks([sound.kind])
        return
      }
      const asset = doc.assets.find((a) => a.id === data?.assetId)
      if (!asset) return
      if (asset.kind !== 'audio') setDropTracks(['main', 'overlay'])
      else if (data?.track === 'music' || data?.track === 'sfx' || data?.track === 'voice')
        setDropTracks([data.track])
      else setDropTracks(['voice', 'sfx', 'music'])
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
      setDropTracks([])
      if (guide.current) guide.current.hidden = true
      if (event.canceled) return
      const target = locate(event, event.operation.position.current)
      if (target?.transition) {
        cut.set(target.transition, target.clip)
      } else if (target?.sound) {
        void audio.insert(target.sound, target.frame)
      } else if (target?.template) {
        const { template, slot } = event.operation.source!.data
        if (!templateInput(template) || template.id !== target.template.id) return
        const index =
          Number.isInteger(slot) && findTemplate(target.template.params.id)?.slots[slot] ? slot : 0
        commit({ op: 'template', frame: target.frame, template }, undefined, index)
      } else if (target?.asset) placeAsset(target.asset, target.track, target.frame)
    },
  })
  return { guide, draggingMedia, dropTracks }
}
