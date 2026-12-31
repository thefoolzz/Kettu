import type { VideoClip, VideoProject } from '../video'
import { curve } from './animation'
import { clamp, end, mainClips } from './timing'

export interface VideoTransition {
  previous: VideoClip
  start: number
  duration: number
  kind: Exclude<VideoClip['transition'], 'none' | undefined>
}

/** A cut within the incoming shot continues the same entrance until the next explicit cut. */
export function transitionWindow(main: VideoClip[], index: number, fps: number) {
  const clip = main[index]
  const previous = main[index - 1]
  const enabled = !!(previous && end(previous) === clip.start && (previous.asset || previous.scene))
  let available = clip.duration
  for (let i = index + 1; i < main.length && available < 600; i++) {
    const next = main[i]
    if (next.shot !== clip.shot || next.start !== clip.start + available || next.transition) break
    available += next.duration
  }
  const duration = Math.min(available, clip.transitionFrames ?? Math.round(fps / 3))
  return { enabled, duration, max: Math.min(600, available) }
}

export function transitionSources(project: VideoProject) {
  const sources = new Map<string, VideoTransition>()
  if (project.hidden?.includes('main')) return sources
  const main = mainClips(project)
  for (const [index, clip] of main.entries()) {
    const kind = clip.transition
    if (!kind || kind === 'none') continue
    const { enabled, duration } = transitionWindow(main, index, project.fps)
    if (!enabled) continue
    const transition = { previous: main[index - 1], start: clip.start, duration, kind }
    for (let i = index; i < main.length && main[i].start < clip.start + duration; i++) {
      if (i > index && end(main[i - 1]) !== main[i].start) break
      sources.set(main[i].id, transition)
    }
  }
  return sources
}

export function transitionProgress(transition: VideoTransition, frame: number) {
  return curve(clamp((frame - transition.start + 1) / transition.duration, 0, 1), 'smooth')
}

export function activeTransitions(
  sources: Map<string, VideoTransition>,
  clips: VideoClip[],
  frame: number,
) {
  return clips.flatMap((clip) => {
    const transition = sources.get(clip.id)
    if (
      !transition ||
      frame < clip.start ||
      frame >= end(clip) ||
      transitionProgress(transition, frame) >= 1
    )
      return []
    return [{ clip, transition }]
  })
}
