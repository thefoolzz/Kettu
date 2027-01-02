import type { VideoClip } from '../video'
import { clamp } from './timing'
import { PHASES, type VideoEffect, type Phase } from './visual-catalog'

export function phaseFrames(key: Phase, fps: number) {
  return Math.round(fps * (key === 'cycle' ? 2 : key === 'enter' ? 0.45 : 0.35))
}

export function animationFrame(clip: VideoClip, phase: Phase, frames: number) {
  // At half a cycle, floating and swaying layers are back at their resting pose.
  const last = clip.duration - 1
  if (phase === 'cycle') return clip.start + Math.min(last, Math.round(frames / 4))
  const middle = Math.floor(Math.min(last, frames) / 2)
  return clip.start + (phase === 'exit' ? last - middle : middle)
}

export function changedAnimationFrames(clip: VideoClip, prior: VideoClip | undefined, fps: number) {
  if (!prior) return []
  return PHASES.flatMap((phase) => {
    const animation = clip[phase]
    if (!animation || JSON.stringify(animation) === JSON.stringify(prior[phase])) return []
    return [animationFrame(clip, phase, animation.frames ?? phaseFrames(phase, fps))]
  })
}

export function animatedPose(c: VideoClip, frame: number, fps: number) {
  const pose = { x: 0, y: 0, alpha: 1, scale: 1, rotation: 0, blur: 0 }
  const elapsed = frame + (c.motionWindow?.offset ?? 0)
  const duration = c.motionWindow?.duration ?? c.duration
  for (const phase of ['enter', 'exit'] as const) {
    const anim = c[phase]
    if (!anim || duration < 2) continue
    const incoming = phase === 'enter'
    const length = Math.max(1, Math.min(anim.frames ?? phaseFrames(phase, fps), duration - 1))
    const at = incoming ? elapsed : duration - 1 - elapsed
    if (at >= length) continue
    const amount = (anim.strength ?? 100) / 100
    const p = clamp(1 - at / length, 0, 1)
    const t = p * p * amount
    pose.alpha *= 1 - t
    switch (anim.kind) {
      case 'slide':
        pose.x += (incoming ? -1 : 1) * 36 * t
        break
      case 'sink':
      case 'rise':
        pose.y += 18 * t
        break
      case 'focus':
        pose.blur += 24 * t
        break
      case 'pop':
        pose.scale *= 1 - t * (2.7 * p - 1.7)
        break
      case 'zoom':
      case 'shrink':
        pose.scale *= 1 - 0.45 * t
        break
      case 'expand':
        pose.scale *= 1 + 0.6 * t
        break
    }
  }
  if (c.cycle) {
    const period = c.cycle.frames ?? phaseFrames('cycle', fps)
    const angle = (elapsed / period) * Math.PI * 2
    const amount = (c.cycle.strength ?? 50) / 100
    const wave = amount * Math.sin(angle)
    switch (c.cycle.kind) {
      case 'breathe':
        pose.scale *= 1 + (1 - Math.cos(angle)) * 0.055 * amount
        break
      case 'float':
        pose.y += wave * 4
        break
      case 'sway':
        pose.rotation += wave * 9
        break
      case 'pulse':
        pose.scale *= 1 + Math.max(0, Math.sin(angle)) ** 6 * amount * 0.19
        break
      case 'turn':
        pose.rotation += (angle * 180) / Math.PI
        break
      case 'vibrate':
        pose.x += Math.sin(angle * 9) * amount
        pose.y += Math.sin(angle * 13) * amount
        break
    }
  }
  return pose
}

export function effectStrength(effect: VideoEffect, local: number) {
  let at = 0,
    value = effect.strength ?? 50
  for (const point of effect.points ?? []) {
    if (point.frame > local) {
      return value + (point.strength - value) * clamp((local - at) / (point.frame - at), 0, 1)
    }
    at = point.frame
    value = point.strength
  }
  return value
}
