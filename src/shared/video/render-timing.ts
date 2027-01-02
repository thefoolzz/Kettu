import type { VideoClip, VideoProject } from '../video'
import type { VideoExport } from './export'
import { end } from './timing'

/** Resample a render-only copy. Shared boundaries and the start of the requested
 * range map to the same frame on every track, including the music envelope. */
export function renderTiming(doc: VideoProject, options: VideoExport) {
  if (options.format === 'png')
    return { project: doc, range: [options.frame, options.frame] as [number, number] }
  return resampleVideo(doc, options.fps, options.from, options.to)
}

export function resampleVideo(
  doc: VideoProject,
  fps: VideoProject['fps'],
  from: number,
  to: number,
) {
  if (fps === doc.fps) return { project: doc, range: [from, to - 1] as [number, number] }
  const ratio = fps / doc.fps
  const start = Math.floor((from * fps) / doc.fps)
  const count = Math.max(1, Math.round(((to - from) * fps) / doc.fps))
  const boundary = (frame: number) => start + Math.ceil(((frame - from) * fps) / doc.fps)
  const scale = (n: number) => Math.round(n * ratio)
  const positive = (n: number) => Math.max(1, scale(n))
  const optional = (n?: number) => (n === undefined ? undefined : scale(n))
  const clips: VideoClip[] = []
  for (const clip of doc.clips) {
    const at = boundary(clip.start)
    const duration = boundary(end(clip)) - at
    if (duration < 1) continue
    const next: VideoClip = {
      ...clip,
      start: at,
      duration,
      trim: optional(clip.trim),
      sourceDuration: clip.sourceDuration && positive(clip.sourceDuration),
      transitionFrames: clip.transitionFrames && positive(clip.transitionFrames),
      fadeIn: optional(clip.fadeIn),
      fadeOut: optional(clip.fadeOut),
      fadeInOffset: optional(clip.fadeInOffset),
      fadeOutOffset: optional(clip.fadeOutOffset),
      beatOffset: optional(clip.beatOffset),
      recovery: clip.recovery && positive(clip.recovery),
      keyframeOrigin: optional(clip.keyframeOrigin),
      volumeOrigin: optional(clip.volumeOrigin),
      keyframes: clip.keyframes?.map((point) => ({ ...point, frame: point.frame * ratio })),
      volumePoints: clip.volumePoints?.map((point) => ({ ...point, frame: point.frame * ratio })),
      motionWindow: clip.motionWindow && {
        offset: scale(clip.motionWindow.offset),
        duration: positive(clip.motionWindow.duration),
      },
      effects: clip.effects?.map((effect) => ({
        ...effect,
        from: optional(effect.from),
        duration: effect.duration && positive(effect.duration),
        points: effect.points?.map((point) => ({ ...point, frame: point.frame * ratio })),
      })),
    }
    if (clip.scene?.enterFrames)
      next.scene = { ...clip.scene, enterFrames: positive(clip.scene.enterFrames) }
    if (clip.enter?.frames) next.enter = { ...clip.enter, frames: positive(clip.enter.frames) }
    if (clip.exit?.frames) next.exit = { ...clip.exit, frames: positive(clip.exit.frames) }
    if (clip.cycle?.frames) next.cycle = { ...clip.cycle, frames: positive(clip.cycle.frames) }
    clips.push(next)
  }
  const assets = doc.assets.map((a) => (a.frames ? { ...a, frames: positive(a.frames) } : a))
  const project = { ...doc, clips, assets, fps }
  return { project, range: [start, start + count - 1] as [number, number] }
}
