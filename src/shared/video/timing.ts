import type { VideoClip, VideoProject } from '../video'
import { findSound, soundFrames } from './audio-catalog'

export function sourceLength(doc: VideoProject, c: VideoClip) {
  const sound = findSound(c.sound)
  return sound ? soundFrames(sound, doc.fps) : doc.assets.find((a) => a.id === c.asset)?.frames
}

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
export const end = (c: VideoClip) => c.start + c.duration
export const mainClips = (p: VideoProject) =>
  p.clips.filter((c) => c.track === 'main').sort((a, b) => a.start - b.start)
export const mainEnd = (p: VideoProject) => Math.max(0, ...mainClips(p).map(end))

export function shots(p: VideoProject) {
  const groups = new Map<string, VideoClip[]>()
  for (const c of mainClips(p)) {
    const list = groups.get(c.shot!) ?? []
    list.push(c)
    groups.set(c.shot!, list)
  }
  return [...groups.values()].map((list) => ({
    first: list[0],
    start: list[0].start,
    end: Math.max(...list.map(end)),
    pieces: list.length,
  }))
}

export const sourceFrames = (clip: VideoClip) => clip.sourceDuration ?? clip.duration
export const playbackRate = (clip: VideoClip) => sourceFrames(clip) / clip.duration

export function beatGrid(clip: VideoClip, fps: number) {
  if (!clip.bpm) return
  const rate = playbackRate(clip)
  const step = (fps * 60) / clip.bpm / rate
  const origin = clip.start + ((clip.beatOffset ?? 0) - (clip.trim ?? 0)) / rate
  return { step, origin }
}

export function nearestBeat(clip: VideoClip, fps: number, frame: number) {
  const grid = beatGrid(clip, fps)
  if (!grid || frame < clip.start || frame > end(clip)) return
  const { step, origin } = grid
  const nearest = Math.round(origin + Math.round((frame - origin) / step) * step)
  if (nearest >= clip.start && nearest <= end(clip)) return nearest
}

export function beatTargets(doc: VideoProject, at: number, except: VideoClip) {
  if (doc.hidden?.includes('music')) return []
  const targets: number[] = []
  for (const clip of doc.clips) {
    if (clip.track !== 'music' || !clip.beats || except.id === clip.id) continue
    const frame = nearestBeat(clip, doc.fps, at)
    if (frame !== undefined) targets.push(frame)
  }
  return targets
}

/** A trim changes the source interval at the current speed. A retime keeps the interval. */
export function trimmedDuration(c: VideoClip, duration: number) {
  return c.sourceDuration === undefined
    ? { duration }
    : {
        duration,
        sourceDuration: Math.round(duration * playbackRate(c)),
      }
}
export function availableDuration(c: VideoClip, frames: number) {
  return Math.floor(((frames - (c.trim ?? 0)) * c.duration) / sourceFrames(c))
}

function filmBounds(doc: VideoProject) {
  const bounds = new Map<string, { start: number; end: number }>()
  for (const clip of doc.clips) {
    const instance = clip.template?.instance
    if (clip.track !== 'main' || !instance) continue
    const span = bounds.get(instance)
    if (!span) bounds.set(instance, { start: clip.start, end: end(clip) })
    else {
      span.start = Math.min(clip.start, span.start)
      span.end = Math.max(end(clip), span.end)
    }
  }
  return bounds
}

/** Keep a film's music within its own shots until it is moved, trimmed or split by hand. */
function retimeFilmMusic(before: VideoProject, after: VideoProject) {
  if (!before.clips.some((c) => c.track === 'music' && c.template?.instance)) return after
  const previous = filmBounds(before)
  const next = filmBounds(after)
  const clips: VideoClip[] = []
  for (const c of after.clips) {
    const instance = c.track === 'music' && c.loop && !c.shot && c.template?.instance
    const old = instance && previous.get(instance)
    if (!instance || !old || old.start !== c.start || old.end !== end(c)) {
      clips.push(c)
      continue
    }
    const span = next.get(instance)
    if (span)
      clips.push(
        span.start === old.start && span.end === old.end
          ? c
          : { ...c, start: span.start, duration: span.end - span.start },
      )
  }
  return { ...after, clips }
}

/** An unlinked bed that exactly spans the cut follows its end, up to the available source. */
export function fitSoundtrack(before: VideoProject, after: VideoProject): VideoProject {
  after = retimeFilmMusic(before, after)
  const oldEnd = mainEnd(before)
  const through = mainEnd(after)
  if (!oldEnd || !through || through === oldEnd) return after
  return {
    ...after,
    clips: after.clips.map((c) => {
      if (c.track !== 'music' || c.shot || c.start || !(c.followEnd ?? c.duration === oldEnd))
        return c
      const frames = sourceLength(before, c)
      if (!frames) return c
      const duration = c.loop ? through : Math.min(through, availableDuration(c, frames))
      return duration === c.duration ? c : { ...c, ...trimmedDuration(c, duration) }
    }),
  }
}

function retimeLayers(
  layers: VideoClip[],
  timed: Set<string>,
  from: number,
  to: number,
  delta: number,
) {
  const length = to - from
  const scale = (at: number) => {
    if (at <= from) return at
    if (at >= to) return at + delta
    return from + Math.round(((at - from) * (length + delta)) / length)
  }
  const retimed = new Map<string, VideoClip>()
  // Share rounded boundaries between cues. Reserve one frame for each non-empty interval,
  // including very short cues squeezed against either end of the shot.
  const bounds = new Map<number, number>()
  const endings = new Map<number, number>()
  for (const c of layers) {
    bounds.set(c.start, scale(c.start))
    bounds.set(end(c), scale(end(c)))
    endings.set(c.start, Math.min(endings.get(c.start) ?? Infinity, end(c)))
  }
  const points = [...bounds.keys()].sort((a, b) => b - a)
  let limit = Infinity
  for (const at of points) {
    const finish = endings.get(at)
    if (finish !== undefined) limit = Math.min(limit, bounds.get(finish)! - 1)
    const target = Math.min(limit, bounds.get(at)!)
    bounds.set(at, target)
    limit = target
  }
  let floor = -Infinity
  const starts = new Map<number, number>()
  for (const c of layers) starts.set(end(c), Math.max(starts.get(end(c)) ?? -Infinity, c.start))
  for (const at of points.reverse()) {
    const start = starts.get(at)
    if (start !== undefined) floor = Math.max(floor, bounds.get(start)! + 1)
    if (at >= from) floor = Math.max(floor, from)
    const target = Math.max(floor, bounds.get(at)!)
    bounds.set(at, target)
    floor = target
  }
  for (const c of layers) {
    const start = bounds.get(c.start)!
    if (c.track === 'sfx') {
      const duration = Math.min(c.duration, from + length + delta - start)
      if (start !== c.start || duration !== c.duration)
        retimed.set(c.id, { ...c, start, ...trimmedDuration(c, duration) })
      continue
    }
    const finish = bounds.get(end(c))!
    // Refuse a cut too short to retain all cues, instead of leaking them into the next shot.
    const duration = end(c) <= to && finish > to + delta ? 0 : finish - start
    if (start === c.start && duration === c.duration) continue
    const next = { ...c, start, duration }
    if (c.asset && timed.has(c.asset) && duration !== c.duration) {
      if (duration === sourceFrames(c)) delete next.sourceDuration
      else next.sourceDuration = sourceFrames(c)
    }
    retimed.set(c.id, next)
  }
  return retimed
}

/** Adjust shot boundaries in a single pass, leaving gaps and unrelated shots in place. */
export function retimeBoundaries(
  doc: VideoProject,
  cuts: Map<string, { start?: number; end?: number }>,
) {
  if (!cuts.size) return doc
  const timed = new Set(doc.assets.filter((a) => a.kind !== 'image').map((a) => a.id))
  const layers = new Map<string, VideoClip[]>()
  for (const c of doc.clips) {
    if (!c.shot || c.track === 'main') continue
    const group = layers.get(c.shot) ?? []
    group.push(c)
    layers.set(c.shot, group)
  }
  const edits = new Map<string, VideoClip>()
  for (const c of mainClips(doc)) {
    const boundary = cuts.get(c.id)
    if (!boundary) continue
    const start = boundary.start ?? c.start
    const finish = boundary.end ?? end(c)
    const duration = finish - start
    if (start === c.start && duration === c.duration) continue
    const next = { ...c, start, duration }
    if (c.asset && timed.has(c.asset))
      next.sourceDuration = sourceFrames(c) === duration ? undefined : sourceFrames(c)
    edits.set(c.id, next)
    const linked = layers.get(c.shot!) ?? []
    const retimed = retimeLayers(linked, timed, c.start, end(c), duration - c.duration)
    for (const item of linked) {
      const layer = retimed.get(item.id) ?? item
      edits.set(item.id, { ...layer, start: layer.start + start - c.start })
    }
  }
  return retimeFilmMusic(doc, { ...doc, clips: doc.clips.map((c) => edits.get(c.id) ?? c) })
}

/** A ripple cut changes one main piece, refits its shot and shifts all later shots together. */
export function resizeShot(p: VideoProject, c: VideoClip, duration: number): VideoProject {
  if (duration === c.duration || c.track !== 'main') return p
  const delta = duration - c.duration
  const groups = shots(p)
  const group = groups.find((s) => s.first.shot === c.shot)!
  const later = new Set(groups.filter((s) => s.start >= end(c)).map((s) => s.first.shot))
  const removeShot = duration === 0 && group.pieces === 1
  const timed = new Set(p.assets.filter((a) => a.kind !== 'image').map((a) => a.id))
  const linked = removeShot
    ? null
    : retimeLayers(
        p.clips.filter((n) => n.shot === c.shot && n.track !== 'main'),
        timed,
        group.start,
        group.end,
        delta,
      )
  const clips: VideoClip[] = []
  for (const n of p.clips) {
    if (n.shot === c.shot) {
      if (removeShot) continue
      if (n.id === c.id) {
        if (duration) clips.push({ ...c, ...trimmedDuration(c, duration) })
      } else if (n.track === 'main' && n.start >= end(c)) {
        clips.push({ ...n, start: n.start + delta })
      } else clips.push(linked?.get(n.id) ?? n)
    } else if (n.shot && later.has(n.shot)) {
      clips.push({ ...n, start: n.start + delta })
    } else clips.push(n)
  }
  return fitSoundtrack(p, { ...p, clips })
}
