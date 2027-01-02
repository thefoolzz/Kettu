import { randomId } from '../random-id'
import {
  isSound,
  isText,
  textDefaults,
  type ShotDraft,
  videoLength,
  videoSize,
  type VideoAsset,
  type VideoClip,
  type VideoProject,
  type VideoTrack,
} from '../video'
import { motionWindow, offsetPoints } from './animation'
import { sceneEntrance } from './scenes'
import {
  availableDuration,
  beatTargets,
  clamp,
  end,
  fitSoundtrack,
  mainClips,
  mainEnd,
  playbackRate,
  resizeShot,
  shots,
  sourceFrames,
  sourceLength,
  trimmedDuration,
} from './timing'

export { clamp, end, mainClips, mainEnd, resizeShot, shots } from './timing'

export const uid = () => randomId().slice(0, 12)
export function adjacentCut(doc: VideoProject, frame: number, direction: -1 | 1): number {
  const clips = mainClips(doc)
  const next =
    direction > 0
      ? clips.find((clip) => clip.start > frame)
      : clips.findLast((clip) => clip.start < frame)
  return next?.start ?? (direction > 0 ? Math.max(0, videoLength(doc) - 1) : 0)
}

export function patch(p: VideoProject, id: string, fields: Partial<VideoClip>): VideoProject {
  return { ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...fields } : c)) }
}
export function add(
  p: VideoProject,
  track: VideoTrack,
  at: number,
  options: Partial<VideoClip> = {},
): VideoProject {
  const main = track === 'main'
  const shot = main ? uid() : mainClips(p).find((c) => c.start <= at && at < end(c))?.shot
  const clip: VideoClip = {
    id: uid(),
    track,
    start: at,
    duration: p.fps * 5,
    ...(shot && track !== 'music' ? { shot } : {}),
    ...options,
  }
  return { ...p, clips: [...p.clips, clip] }
}
export function insertionPoint(p: VideoProject, frame: number) {
  const list = shots(p)
  const before = list.find((s) => frame < (s.start + s.end) / 2)
  return before?.start ?? mainEnd(p)
}

/** Place new text on a free line without repositioning any existing text. */
export function addText(p: VideoProject, track: 'title' | 'subtitle', at: number, text: string) {
  const shot = mainClips(p).findLast((c) => c.start <= at && at < end(c))
  const through = shot ? end(shot) : videoLength(p)
  const duration = Math.min(p.fps * 3, through - at || p.fps * 3)
  const nearby = p.clips.filter((c) => isText(c.track) && c.start < at + duration && end(c) > at)
  const height = videoSize(p.ratio).height
  // One line plus space for its backing, in percent of frame height.
  const line = (size: number) => Math.ceil((size * 1.6 * 100) / height)
  const defaults = textDefaults(track)
  const step = line(defaults.size)
  const offsets = track === 'subtitle' ? [0, -1, -2, -3] : [0, -1, 1, -2, 2]
  const y = offsets
    .map((i) => defaults.y + i * step)
    .find((position) =>
      nearby.every((c) => {
        const other = textDefaults(c.track)
        const center = c.y ?? other.y
        const spacing = line(((c.size ?? other.size) * (c.scale ?? 100)) / 100)
        return Math.abs(center - position) >= (step + spacing) / 2
      }),
    )
  return add(p, track, at, {
    text,
    duration,
    shot: shot?.shot,
    y: y === defaults.y ? undefined : y,
  })
}

export function insertMedia(
  p: VideoProject,
  asset: VideoAsset,
  track: VideoTrack,
  frame: number,
  insert = false,
) {
  const start = track === 'main' && !insert ? mainEnd(p) : frame
  const duration = asset.frames ?? p.fps * 5
  const next = add(p, track, start, {
    asset: asset.id,
    duration,
    ...(track === 'overlay' ? { scale: 45, x: 22, y: -20, fit: 'contain' } : {}),
  })
  return track === 'main' ? insertClip(p, next.clips.at(-1)!) : next
}
export function insertClip(p: VideoProject, c: VideoClip) {
  if (c.track !== 'main') return { ...p, clips: [...p.clips, c] }
  const later = new Set(
    shots(p)
      .filter((s) => s.start >= c.start)
      .map((s) => s.first.shot),
  )
  const clips = p.clips.map((clip) =>
    clip.shot && later.has(clip.shot) ? { ...clip, start: clip.start + c.duration } : clip,
  )
  return fitSoundtrack(p, { ...p, clips: [...clips, c] })
}
export function removeClip(p: VideoProject, c: VideoClip, ripple = false) {
  if (ripple && c.track === 'main') return resizeShot(p, c, 0)
  const keepShot =
    c.track !== 'main' ||
    p.clips.some((x) => x.id !== c.id && x.track === 'main' && x.shot === c.shot)
  return {
    ...p,
    clips: p.clips
      .filter((x) => x.id !== c.id)
      .map((x) => (!keepShot && x.shot === c.shot ? { ...x, shot: undefined } : x)),
  }
}
export function duplicate(p: VideoProject, c: VideoClip, newId = uid()) {
  const copies = new Map<string, string>()
  function copiedTemplate(clip: VideoClip) {
    const instance = clip.template?.instance
    if (!instance) return {}
    if (!copies.has(instance)) copies.set(instance, uid())
    return { template: { ...clip.template!, instance: copies.get(instance) } }
  }
  const copy = {
    ...c,
    ...copiedTemplate(c),
    id: newId,
    group: undefined,
    start: c.track === 'main' ? mainEnd(p) : end(c),
    shot: c.track === 'main' ? uid() : c.shot,
  }
  if (c.track !== 'main') return { ...p, clips: [...p.clips, copy] }
  const whole = !p.clips.some((n) => n.track === 'main' && n.shot === c.shot && n.id !== c.id)
  const linked = whole
    ? p.clips
        .filter((n) => n.shot === c.shot && n.id !== c.id)
        .map((n) => ({
          ...n,
          ...copiedTemplate(n),
          id: uid(),
          group: undefined,
          shot: copy.shot,
          start: copy.start + n.start - c.start,
        }))
    : []
  return fitSoundtrack(p, { ...p, clips: [...p.clips, ...linked, copy] })
}
export function split(p: VideoProject, c: VideoClip, at: number, newId = uid()) {
  if (at <= c.start || at >= end(c)) return p
  const left = at - c.start
  const timed = !!c.scene || sourceLength(p, c) !== undefined
  const animation = c.scene ? { scene: { ...c.scene, enterFrames: sceneEntrance(c, p.fps) } } : {}
  const consumed = Math.round(left * playbackRate(c))
  const right = c.duration - left
  const fadeInOffset = (c.fadeInOffset ?? 0) + left
  const fadeOutOffset = (c.fadeOutOffset ?? 0) + right
  const first = {
    ...trimmedDuration(c, left),
    ...(c.track === 'music' ? { followEnd: false } : {}),
    ...animation,
    motionWindow: motionWindow(c, 0),
    ...(fadeOutOffset < (c.fadeOut ?? 0)
      ? { fadeOutOffset }
      : { fadeOut: 0, fadeOutOffset: undefined }),
  }
  const next = {
    ...c,
    ...animation,
    motionWindow: motionWindow(c, left),
    ...offsetPoints(c, left),
    ...(c.track === 'music' ? { followEnd: false } : {}),
    transition: undefined,
    transitionFrames: undefined,
    transitionEase: undefined,
    transitionDirection: undefined,
    transitionIntensity: undefined,
    id: newId,
    start: at,
    ...(timed ? { trim: (c.trim ?? 0) + consumed } : {}),
    ...(c.sourceDuration !== undefined ? { sourceDuration: sourceFrames(c) - consumed } : {}),
    duration: right,
    ...(fadeInOffset < (c.fadeIn ?? 0) ? { fadeInOffset } : { fadeIn: 0, fadeInOffset: undefined }),
  }
  return {
    ...p,
    clips: [...patch(p, c.id, first).clips, next],
  }
}
export function detach(p: VideoProject, c: VideoClip) {
  return add(patch(p, c.id, { muted: true }), 'voice', c.start, {
    asset: c.asset,
    trim: c.trim,
    sourceDuration: c.sourceDuration,
    shot: c.shot,
    duration: c.duration,
    volume: c.volume,
    volumeOrigin: c.volumeOrigin,
    gain: c.gain,
    volumePoints: c.volumePoints,
    fadeIn: c.fadeIn,
    fadeOut: c.fadeOut,
    fadeInOffset: c.fadeInOffset,
    fadeOutOffset: c.fadeOutOffset,
  })
}
export function moveShot(p: VideoProject, id: string, delta: number): VideoProject {
  const order = shots(p)
  const from = order.findIndex((s) => s.first.shot === id)
  const to = from + delta
  if (from < 0 || from === to || !order[to]) return p
  const arranged = order.toSpliced(from, 1).toSpliced(to, 0, order[from])
  const shifts = new Map<string, number>()
  // Keep the spacing between slots. Each shot carries its cuts and linked layers together.
  const first = Math.min(from, to)
  let start = order[first].start
  for (let i = first; i <= Math.max(from, to); i++) {
    const shot = arranged[i]
    if (i > first) start += order[i].start - order[i - 1].end
    shifts.set(shot.first.shot!, start - shot.start)
    start += shot.end - shot.start
  }
  const clips = p.clips.map((clip) => {
    const offset = clip.shot && shifts.get(clip.shot)
    return offset ? { ...clip, start: clip.start + offset } : clip
  })
  return fitSoundtrack(p, { ...p, clips })
}
export function appendShots(p: VideoProject, rows: ShotDraft[], seed = uid()) {
  let start = mainEnd(p)
  const clips = [...p.clips]
  for (const [index, row] of rows.entries()) {
    const shot = seed + '-' + index,
      duration = Math.max(1, Math.round(p.fps * row.seconds))
    const common = { shot, start, duration }
    clips.push({
      ...common,
      id: shot + '-main',
      track: 'main',
      prompt: row.prompt,
      narration: row.narration,
      motion: 'push',
    })
    if (row.title)
      clips.push({
        ...common,
        id: shot + '-title',
        track: 'title',
        text: row.title,
        motion: 'rise',
      })
    if (row.narration)
      clips.push({ ...common, id: shot + '-subtitle', track: 'subtitle', text: row.narration })
    start += duration
  }
  return fitSoundtrack(p, { ...p, clips })
}
export function trimClip(
  p: VideoProject,
  c: VideoClip,
  edge: 'left' | 'right' | 'move',
  frame: number,
  snap: number,
  cursor?: number,
  ripple = false,
) {
  const candidates = [
    cursor ?? 0,
    0,
    ...(p.markers ?? []),
    ...(snap ? beatTargets(p, frame, c) : []),
    ...(snap && edge === 'move' ? beatTargets(p, frame + c.duration, c) : []),
    ...p.clips.filter((x) => x.id !== c.id).flatMap((x) => [x.start, end(x)]),
  ]
  const near = (n: number) =>
    candidates.reduce((a, b) => (Math.abs(n - b) < Math.abs(n - a) ? b : a), Infinity)
  let pos = frame
  const a = near(pos),
    b = near(pos + c.duration) - c.duration
  if (Math.abs(a - pos) <= snap) pos = a
  else if (edge === 'move' && Math.abs(b - pos) <= snap) pos = b
  const length = sourceLength(p, c)
  const trim = c.trim ?? 0
  if (edge === 'move') {
    const start = Math.max(0, pos)
    if (start === c.start) return p
    const follow =
      c.track === 'main' &&
      p.clips.filter((x) => x.track === 'main' && x.shot === c.shot).length === 1
    return {
      ...p,
      clips: p.clips.map((x) =>
        x.id === c.id
          ? { ...x, start }
          : follow && x.shot === c.shot
            ? { ...x, start: Math.max(0, x.start + start - c.start) }
            : x,
      ),
    }
  }
  if (edge === 'right') {
    const duration = clamp(
      pos - c.start,
      1,
      length && !c.loop ? availableDuration(c, length) : p.fps * 86400 - c.start,
    )
    if (ripple && c.track === 'main') return resizeShot(p, c, duration)
    return duration === c.duration ? p : patch(p, c.id, trimmedDuration(c, duration))
  }
  const earliest = length || c.scene ? Math.max(0, c.start - Math.floor(trim / playbackRate(c))) : 0
  const start = clamp(pos, earliest, end(c) - 1)
  if (start === c.start) return p
  const duration = end(c) - start
  const sizes = trimmedDuration(c, duration)
  const sourceStart = trim + sourceFrames(c) - (sizes.sourceDuration ?? duration)
  const shift = ripple && c.track === 'main'
  return patch(shift ? resizeShot(p, c, duration) : p, c.id, {
    start: shift ? c.start : start,
    ...sizes,
    ...offsetPoints(c, start - c.start),
    motionWindow: motionWindow(c, start - c.start),
    ...(length || c.scene ? { trim: sourceStart } : {}),
    ...(c.scene && c.duration > 1
      ? { scene: { ...c.scene, enterFrames: sceneEntrance(c, p.fps) } }
      : {}),
  })
}
export function replaceAsset(p: VideoProject, c: VideoClip, a: VideoAsset) {
  if (isText(c.track) || isSound(c.track) !== (a.kind === 'audio')) return p
  const duration = Math.min(c.duration, a.frames ?? Infinity)
  const base = c.track === 'main' ? resizeShot(p, c, duration) : p
  return patch(base, c.id, {
    asset: a.id,
    sound: undefined,
    gain: undefined,
    ...(a.kind === 'image' ? { volumePoints: undefined, volumeOrigin: undefined } : {}),
    loop: undefined,
    bpm: undefined,
    beatOffset: undefined,
    beats: undefined,
    trim: 0,
    scene: undefined,
    sourceDuration: undefined,
    duration,
  })
}
export function defaultAt(p: VideoProject, frame: number) {
  return clamp(frame, 0, Math.max(0, videoLength(p) - 1))
}
