import {
  isSound,
  textDefaults,
  TRANSFORM_KEYS,
  type VideoClip,
  type VideoPoint,
  MAX_KEYFRAMES,
  type KeyframeOperation,
} from '../video'

export function curve(t: number, ease: VideoPoint['ease']) {
  if (Array.isArray(ease)) {
    if (t === 0 || t === 1) return t
    const [x1, y1, x2, y2] = ease
    const cubic = (u: number, a: number, b: number) =>
      3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3
    let low = 0,
      high = 1
    for (let i = 0; i < 14; i++) {
      const mid = (low + high) / 2
      if (cubic(mid, x1, x2) < t) low = mid
      else high = mid
    }
    return cubic((low + high) / 2, y1, y2)
  }
  switch (ease) {
    case 'hold':
      return t < 1 ? 0 : 1
    case 'smooth':
      return t * t * (3 - 2 * t)
    case 'easeIn':
      return t * t
    case 'easeOut':
      return t * (2 - t)
    default:
      return t
  }
}

export function transformAt(c: VideoClip, frame: number) {
  const values = {
    x: c.x ?? 0,
    y: c.y ?? textDefaults(c.track).y,
    scale: c.scale ?? 100,
    rotation: c.rotation ?? 0,
    opacity: c.opacity ?? 100,
  }
  if (!c.keyframes?.length) return values
  for (const key of TRANSFORM_KEYS) {
    let start = c.keyframeOrigin ?? 0
    let ease: VideoPoint['ease']
    for (const point of c.keyframes) {
      const value = point[key]
      if (value === undefined) continue
      if (point.frame > frame) {
        if (frame <= start) break
        const t = curve((frame - start) / (point.frame - start), ease)
        values[key] += (value - values[key]) * t
        break
      }
      start = point.frame
      values[key] = value
      ease = point.ease
    }
  }
  return values
}

export function putPoint(c: VideoClip, point: VideoPoint) {
  const points = c.keyframes ?? []
  if (points.some((p) => p.frame === point.frame))
    return points.map((p) => (p.frame === point.frame ? { ...p, ...point } : p))
  return [...points, point].sort((a, b) => a.frame - b.frame)
}

export function canRecordPoint(c: VideoClip, frame: number) {
  return (
    !c.keyframes || c.keyframes.length < MAX_KEYFRAMES || c.keyframes.some((p) => p.frame === frame)
  )
}

export function pointBounds(c: VideoClip, frame: number) {
  const points = c.keyframes ?? []
  const before = points.findLast((p) => p.frame < frame)
  const after = points.find((p) => p.frame > frame)
  return {
    min: Math.max(0, (before?.frame ?? -1) + 1),
    max: Math.min(c.duration, after?.frame ?? c.duration) - 1,
  }
}

export function movePoint(c: VideoClip, frame: number, to: number) {
  return (c.keyframes ?? []).map((p) => (p.frame === frame ? { ...p, frame: to } : p))
}

export function removePoint(c: VideoClip, frame: number) {
  return (c.keyframes ?? []).filter((p) => p.frame !== frame)
}

export function editPoint(c: VideoClip, op: KeyframeOperation): VideoPoint[] | string {
  if (op.frame >= c.duration) return 'Use a local keyframe within the clip.'
  const existing = c.keyframes?.some((p) => p.frame === op.frame)
  if ('set' in op) {
    if (!existing && !TRANSFORM_KEYS.some((key) => op.set[key] !== undefined))
      return 'A new keyframe needs a transform property.'
    if (!canRecordPoint(c, op.frame))
      return 'This clip already has ' + MAX_KEYFRAMES + ' keyframes.'
    return putPoint(c, { ...op.set, frame: op.frame })
  }
  if (!existing) return 'No keyframe at this local frame.'
  if ('remove' in op) return removePoint(c, op.frame)
  const { min, max } = pointBounds(c, op.frame)
  if (op.moveTo < min || op.moveTo > max)
    return 'Move this keyframe within frames ' + min + ' through ' + max + '.'
  return movePoint(c, op.frame, op.moveTo)
}

export function recordTransform(c: VideoClip, frame: number, fields: Partial<VideoClip>) {
  if (!c.keyframes?.length || frame < 0 || frame >= c.duration) return fields
  const next = { ...fields }
  const point: VideoPoint = { frame }
  for (const key of TRANSFORM_KEYS) {
    if (fields[key] === undefined) continue
    point[key] = fields[key]
    delete next[key]
  }
  if (Object.keys(point).length === 1) return fields
  return { ...next, keyframes: putPoint(c, point) }
}

export function motionWindow(clip: VideoClip, offset: number) {
  if (
    isSound(clip.track) ||
    ((!clip.motion || clip.motion === 'none') &&
      !clip.enter &&
      !clip.exit &&
      !clip.cycle &&
      (!clip.reveal || clip.reveal === 'none'))
  )
    return undefined
  return {
    offset: Math.max(0, (clip.motionWindow?.offset ?? 0) + offset),
    duration: clip.motionWindow?.duration ?? clip.duration,
  }
}

// Preserve the original interpolation segment even when its endpoints fall outside the cut.
export function offsetPoints(c: VideoClip, offset: number) {
  const volumePoints = c.volumePoints?.map((p) => ({ ...p, frame: p.frame - offset }))
  const audio = volumePoints?.length
    ? { volumePoints, volumeOrigin: (c.volumeOrigin ?? 0) - offset }
    : {}
  const effects = c.effects?.length
    ? { effects: c.effects.map((effect) => ({ ...effect, from: (effect.from ?? 0) - offset })) }
    : {}
  if (!c.keyframes?.length) return { ...audio, ...effects }
  return {
    ...effects,
    ...audio,
    keyframeOrigin: (c.keyframeOrigin ?? 0) - offset,
    keyframes: c.keyframes.map((p) => ({ ...p, frame: p.frame - offset })),
  }
}
