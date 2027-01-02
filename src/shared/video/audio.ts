import type { VideoClip, VideoOperation, VideoProject } from '../video'
import { findSound, soundFrames, type SoundId } from './audio-catalog'
import { bundledSound, catalogSound, type VideoResource } from './catalog'
import { uid } from './operations'
import { clamp, end, mainClips, mainEnd, nearestBeat, retimeBoundaries, shots } from './timing'
import { transitionSources } from './transitions'
import { curve } from './animation'

export function addSound(
  doc: VideoProject,
  op: Extract<VideoOperation, { op: 'sound' }>,
  catalog?: VideoResource[],
  mediaKey?: string,
): VideoProject | string {
  const item = catalog && catalogSound(catalog, op.sound, op.version)
  const unavailable = 'Unknown audio resource or version.'
  if (catalog ? !item : (op.version ?? 1) !== 1) return unavailable
  const sound = item ? bundledSound(item) : findSound(op.sound)
  const source = item ? { track: item.kind, ...item.params } : sound
  if (!source || (!sound && !mediaKey)) return unavailable
  const { track } = source
  const prior = doc.clips.find((c) => c.id === op.clip)
  if (op.clip && prior?.track !== track) return 'Choose a clip on the matching audio track.'
  const start = prior?.start ?? op.frame ?? 0
  let asset =
    !sound && mediaKey
      ? doc.assets.find((a) => a.kind === 'audio' && a.key === mediaKey)
      : undefined
  const frames = asset?.frames ?? soundFrames(sound ?? source, doc.fps)
  if (item && !sound && !asset) {
    asset = { id: uid(), kind: 'audio', key: mediaKey, name: item.name, frames }
    doc = { ...doc, assets: [...doc.assets, asset] }
  }
  const music = track === 'music'
  const remaining = mainEnd(doc) - start
  const duration = music
    ? (prior?.duration ?? (remaining > 0 ? remaining : frames))
    : Math.min(frames, remaining > 0 ? remaining : frames)
  const fade = Math.floor(Math.min(duration / 3, doc.fps * 0.4))
  const clip: VideoClip = {
    ...(music ? { fadeIn: Math.round(fade / 2), fadeOut: fade, duck: 18, followEnd: !start } : {}),
    ...prior,
    id: prior?.id ?? op.newId ?? uid(),
    start,
    duration,
    track,
    shot:
      prior?.shot ??
      (music
        ? undefined
        : mainClips(doc).findLast((c) => c.start <= start && end(c) > start)?.shot),
    asset: asset?.id,
    gain: undefined,
    trim: undefined,
    sourceDuration: undefined,
    sound: sound?.id,
    loop: music,
    bpm: 'bpm' in source ? source.bpm : undefined,
    beatOffset: undefined,
    volume: op.volume ?? prior?.volume ?? (music ? 46 : 55),
  }
  return {
    ...doc,
    clips: prior ? doc.clips.map((c) => (c === prior ? clip : c)) : [...doc.clips, clip],
  }
}

export function cutSounds(
  doc: VideoProject,
  targets?: ReadonlySet<string>,
  catalog?: VideoResource[],
) {
  const cuts = transitionSources(doc)
  const occupied = new Set(doc.clips.filter((c) => c.track === 'sfx').map((c) => c.start))
  const clips: VideoClip[] = []
  for (const clip of mainClips(doc)) {
    if (targets && !targets.has(clip.id)) continue
    const cut = cuts.get(clip.id)
    if (!cut || clip.start !== cut.start || occupied.has(clip.start)) continue
    const kind = cut.kind
    let id: SoundId = 'silk-pass'
    if (['whip', 'speedBlur', 'roll', 'tilt'].includes(kind)) id = 'fast-swipe'
    if (['zoomIn', 'zoomOut', 'punch', 'pullBack'].includes(kind)) id = 'zoom-pass'
    if (['glitch', 'chroma', 'scan', 'blinds'].includes(kind)) id = 'toggle'
    if (['dipWhite', 'flash', 'lightLeak', 'glowSweep', 'expose'].includes(kind)) id = 'spark'
    if (kind === 'iris' || kind === 'diamond') id = 'soft-pop'
    const scene =
      clip.scene ??
      doc.clips.find(
        (c) => c.shot === clip.shot && c.track === 'overlay' && c.start === clip.start && c.scene,
      )?.scene
    if (scene?.kind === 'counter') id = 'count-up'
    if (scene?.kind === 'endCard' && id === 'silk-pass') id = 'brand-bell'
    if (scene?.kind === 'wordStack' && id === 'silk-pass') id = 'soft-pop'
    if (catalog) {
      const item = catalogSound(catalog, id)
      if (!item || !bundledSound(item)) continue
    }
    const sound = findSound(id)!
    clips.push({
      id:
        targets && !doc.clips.some((c) => c.id === clip.id + '-sfx') && clip.id.length <= 76
          ? clip.id + '-sfx'
          : uid(),
      sound: id,
      track: 'sfx',
      start: clip.start,
      shot: clip.shot,
      volume: 38,
      duration: Math.min(clip.duration, soundFrames(sound, doc.fps)),
    })
    occupied.add(clip.start)
  }
  return clips.length ? { ...doc, clips: [...doc.clips, ...clips] } : doc
}

export function volumeAt(c: VideoClip, frame: number) {
  const volume = c.volume ?? 100
  let at = c.volumeOrigin ?? 0,
    value = volume
  for (const point of c.volumePoints ?? []) {
    if (point.frame > frame) {
      if (frame <= at) return value
      const mix = clamp((frame - at) / (point.frame - at), 0, 1)
      return value + (point.volume - value) * mix
    }
    at = point.frame
    value = point.volume
  }
  return value
}

export function voiceIntervals(doc: VideoProject) {
  if (doc.hidden?.includes('voice')) return []
  const intervals: { start: number; end: number }[] = []
  const voice = doc.clips
    .filter(
      (c) =>
        c.track === 'voice' &&
        !c.muted &&
        (c.volume !== 0 || c.volumePoints?.some((p) => p.volume > 0)),
    )
    .sort((a, b) => a.start - b.start)
  for (const c of voice) {
    const last = intervals.at(-1)
    if (last && last.end >= c.start) last.end = Math.max(last.end, end(c))
    else intervals.push({ start: c.start, end: end(c) })
  }
  return intervals
}

/** Ducking is an absolute ceiling. It can never raise a quiet passage or a manually lowered keyframe. */
export function mixedVolume(
  c: VideoClip,
  frame: number,
  fps: number,
  voice: ReturnType<typeof voiceIntervals>,
) {
  const volume = volumeAt(c, frame)
  if (c.duck === undefined || c.duck >= volume || !voice.length) return volume
  const at = c.start + frame
  const attack = Math.max(1, Math.round(0.16 * fps))
  const release = c.recovery ?? Math.max(1, Math.round(0.45 * fps))
  let amount = 0
  for (const span of voice) {
    if (span.start > at + attack) break
    if (span.end + release <= at) continue
    const level =
      at < span.start
        ? 1 - (span.start - at) / attack
        : at >= span.end
          ? 1 - (at - span.end) / release
          : 1
    amount = Math.max(amount, level)
    if (amount === 1) break
  }
  return volume + (c.duck - volume) * curve(amount, 'smooth')
}

export function alignToBeats(doc: VideoProject, music: VideoClip) {
  if (!music.bpm || music.track !== 'music') return doc
  const list = shots(doc)
  const cuts = new Map<string, { start?: number; end?: number }>()
  for (let i = 1; i < list.length; i++) {
    const shot = list[i],
      prev = list[i - 1]
    if (prev.end !== shot.start || prev.pieces !== 1 || shot.pieces !== 1) continue
    const nearest = nearestBeat(music, doc.fps, shot.start)
    const start = cuts.get(prev.first.id)?.start ?? prev.start
    if (nearest === undefined || nearest === shot.start || nearest <= start || nearest >= shot.end)
      continue
    cuts.set(prev.first.id, { start, end: nearest })
    cuts.set(shot.first.id, { start: nearest })
  }
  return retimeBoundaries(doc, cuts)
}

/** Compare onset patterns across beats, half-beats and bars. Weight the phase
 * repeating on the grid to resolve rates that round to the same column. */
export function detectBeats(peaks: number[], frames: number, fps: number) {
  const rate = (peaks.length * fps) / frames
  if (rate < 8 || frames < fps * 3) return
  const onset = peaks.map((n, i) => Math.max(0, n - (peaks[i - 1] ?? 0) - 5))
  const sum = onset.reduce((total, x) => total + x, 0)
  const energy = onset.reduce((total, x) => total + x * x, 0)
  if (!sum) return
  const mean = sum / onset.length
  const correlation = new Map<number, number>()
  function repeat(lag: number) {
    if (lag >= onset.length * 0.85) return 0
    if (correlation.has(lag)) return correlation.get(lag)!
    let total = 0
    for (let i = lag; i < onset.length; i++) total += (onset[i] - mean) * (onset[i - lag] - mean)
    const match = total / energy
    correlation.set(lag, match)
    return match
  }
  function match(lag: number) {
    const at = Math.floor(lag),
      mix = lag - at
    return repeat(at) * (1 - mix) + repeat(at + 1) * mix
  }
  let best = 0,
    bpm = 0
  for (let tempo = 64; tempo <= 180; tempo++) {
    const step = (rate * 60) / tempo
    let score =
      match(step) +
      match(step * 2) * 0.75 +
      match(step * 4) * 1.15 +
      match(step * 0.5) * 0.35 +
      match(step * 8) * 0.55
    let x = 1,
      y = 0,
      cos = 0,
      sin = 0
    const a = Math.cos((2 * Math.PI) / step),
      b = Math.sin((2 * Math.PI) / step)
    for (const note of onset) {
      cos += x * note
      sin += y * note
      const next = x * a - y * b
      y = y * a + x * b
      x = next
    }
    score += (Math.hypot(cos, sin) / sum) * 0.7
    score *= 1 - 0.15 * Math.abs(Math.log2(tempo / 112))
    if (score > best) {
      best = score
      bpm = tempo
    }
  }
  if (best < 0.36) return
  const step = (rate * 60) / bpm
  let maximum = 0,
    offset = 0
  for (let n = 0; n < step; n++) {
    let score = 0
    for (let i = n; i < onset.length; i += step) {
      const index = Math.round(i)
      score += (onset[index] ?? 0) + ((onset[index - 1] ?? 0) + (onset[index + 1] ?? 0)) * 0.6
    }
    if (score > maximum) {
      maximum = score
      offset = n
    }
  }
  return { bpm, beatOffset: Math.round((offset * fps) / rate) }
}
