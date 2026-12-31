import { clipLocked, type VideoClip } from '@shared/video'
import type { TransitionFields } from '@shared/video/transition-catalog'
import { applyTransition, transitionWindow, transitionFrame } from '@shared/video/transitions'
import { mainClips } from '@shared/video/timing'
import { useResources } from './state/resources'
import { useWorkspace } from './context'

export function useCut() {
  const { doc, play, apply, inspectTransition } = useWorkspace()
  const resources = useResources('transitions')
  function set(fields: TransitionFields, clip: VideoClip, all = false) {
    if (clipLocked(doc, clip)) return
    const next = applyTransition(doc, fields, all ? undefined : clip.id)
    if (!apply(next, clip.id)) return
    const main = mainClips(next)
    const index = main.findIndex((c) => c.id === clip.id)
    const { duration } = transitionWindow(main, index, next.fps)
    play.seek(next, fields.transition === 'none' ? clip.start : transitionFrame(clip, duration))
    inspectTransition(clip.id)
    if (fields.transition !== 'none') resources.remember(fields.transition)
  }
  return { resources, set }
}
