import { clipLocked, type VideoClip } from '@shared/video'
import type { TransitionFields } from '@shared/video/transition-catalog'
import { TRANSITION_KEYS } from '@shared/video/transition-catalog'
import type { TransitionResource } from '@shared/video/catalog'
import { applyTransition, transitionWindow, transitionFrame } from '@shared/video/transitions'
import { mainClips } from '@shared/video/timing'
import { useResources } from './state/resources'
import { useWorkspace } from './context'

export function useCut() {
  const { doc, play, apply, inspectTransition, catalog } = useWorkspace()
  const resources = useResources('transitions')
  const items = catalog.filter((item) => item.kind === 'transition')
  function current(clip: VideoClip) {
    const matches = items.filter(({ params }) => params.transition === clip.transition)
    return (
      matches.find(({ params }) => TRANSITION_KEYS.every((k) => params[k] === clip[k])) ??
      matches[0]
    )
  }
  function set(input: TransitionFields | TransitionResource, clip: VideoClip, all = false) {
    if (clipLocked(doc, clip)) return
    const fields = 'params' in input ? input.params : input
    const next = applyTransition(doc, fields, all ? undefined : clip.id)
    if (!apply(next, clip.id)) return
    const main = mainClips(next)
    const index = main.findIndex((c) => c.id === clip.id)
    const { duration } = transitionWindow(main, index, next.fps)
    play.seek(next, fields.transition === 'none' ? clip.start : transitionFrame(clip, duration))
    inspectTransition(clip.id)
    if ('params' in input) resources.remember(input)
  }
  return { items, current, resources, set }
}
