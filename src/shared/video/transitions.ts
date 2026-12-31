import type { VideoClip, VideoProject } from '../video'
import { curve } from './animation'
import { clamp, end, mainClips } from './timing'
import type { TransitionFields } from './transition-catalog'

export interface VideoTransition {
  previous: VideoClip
  start: number
  duration: number
  kind: Exclude<VideoClip['transition'], 'none' | undefined>
  direction?: TransitionFields['transitionDirection']
  ease?: TransitionFields['transitionEase']
  intensity?: number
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
    const transition = {
      previous: main[index - 1],
      start: clip.start,
      duration,
      kind,
      direction: clip.transitionDirection,
      ease: clip.transitionEase,
      intensity: clip.transitionIntensity,
    }
    for (let i = index; i < main.length && main[i].start < clip.start + duration; i++) {
      if (i > index && end(main[i - 1]) !== main[i].start) break
      sources.set(main[i].id, transition)
    }
  }
  return sources
}

export function transitionProgress(transition: VideoTransition, frame: number) {
  return curve(
    clamp((frame - transition.start + 1) / transition.duration, 0, 1),
    transition.ease ?? 'smooth',
  )
}

export function transitionFrame(clip: VideoClip, duration: number) {
  return clip.start + Math.floor((duration - 1) / 2)
}

/** Batch changes skip gaps and the internal pieces of split shots. A specific cut can override either piece. */
export function applyTransition(project: VideoProject, fields: TransitionFields, id?: string) {
  const main = mainClips(project)
  const targets = new Set<VideoClip>()
  for (const [index, clip] of main.entries()) {
    if (id && clip.id !== id) continue
    if (!id && main[index - 1]?.shot === clip.shot && !clip.transition) continue
    if (fields.transition === 'none') {
      if (clip.transition && clip.transition !== 'none') targets.add(clip)
    } else if (transitionWindow(main, index, project.fps).enabled) targets.add(clip)
  }
  if (!targets.size) return project
  const clips = project.clips.map((clip) => {
    if (!targets.has(clip)) return clip
    const clear = fields.transition === 'none'
    return {
      ...clip,
      transition: fields.transition,
      transitionFrames: clear ? undefined : (fields.transitionFrames ?? clip.transitionFrames),
      transitionDirection: clear ? undefined : fields.transitionDirection,
      transitionIntensity: clear ? undefined : fields.transitionIntensity,
      transitionEase: clear ? undefined : fields.transitionEase,
    }
  })
  return { ...project, clips }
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
