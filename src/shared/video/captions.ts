import type { VideoClip, VideoOperation, VideoProject } from '../video'
import { presetFields, TEXT_PRESETS } from './presets'
import { shots } from './timing'
import { add, clamp, end, uid } from './operations'

export function shotCaptions(project: VideoProject, shot: string) {
  return project.clips
    .filter((c) => c.shot === shot && c.track === 'subtitle')
    .sort((a, b) => a.start - b.start)
}

/** Keep the cue ids, timing and styling. Favor punctuation near each original text boundary. */
export function syncNarration(project: VideoProject, clip: VideoClip) {
  const cues = shotCaptions(project, clip.shot!)
  const narration = clip.narration ?? ''
  if (!cues.length)
    return add(project, 'subtitle', clip.start, {
      text: narration,
      shot: clip.shot,
      duration: clip.duration,
    })
  if (cues.map((c) => c.text).join('') === narration) return project
  const chars = Array.from(narration)
  const lengths = cues.map((c) => Math.max(1, Array.from(c.text ?? '').length))
  const total = lengths.reduce((sum, length) => sum + length, 0)
  const parts = new Map<string, string>()
  let from = 0
  let consumed = 0
  for (const [index, cue] of cues.entries()) {
    consumed += lengths[index]
    const remaining = cues.length - index - 1
    let to = chars.length
    if (remaining && from < chars.length) {
      const limit = Math.max(from + 1, chars.length - remaining)
      const target = clamp(Math.round((chars.length * consumed) / total), from + 1, limit)
      to = target
      const radius = Math.min(12, Math.ceil((target - from) / 2))
      for (let distance = 0; distance <= radius; distance++) {
        const cut = [target + distance, target - distance].find(
          (pos) => pos > from && pos <= limit && /[\s\p{Pe}\p{Pf}\p{Po}]/u.test(chars[pos - 1]),
        )
        if (cut !== undefined) {
          to = cut
          break
        }
      }
    }
    parts.set(cue.id, chars.slice(from, to).join(''))
    from = to
  }
  return {
    ...project,
    clips: project.clips.map((c) => (parts.has(c.id) ? { ...c, text: parts.get(c.id) } : c)),
  }
}

/** Stretch the linked cues together, preserving their text and relative spacing. */
export function alignCaptions(project: VideoProject, clip: VideoClip, duration: number) {
  const cues = shotCaptions(project, clip.shot!)
  if (!cues.length)
    return add(project, 'subtitle', clip.start, {
      text: clip.narration,
      shot: clip.shot,
      duration,
    })
  if (duration < cues.length) return project
  const origin = cues[0].start
  const span = Math.max(...cues.map(end)) - origin
  const scale = (at: number) => Math.round(((at - origin) * duration) / span)
  const aligned = new Map<string, VideoClip>()
  let cursor = 0
  for (const [i, cue] of cues.entries()) {
    const latest = duration - (cues.length - i)
    const start = clamp(scale(cue.start), cursor, latest)
    const finish = clamp(scale(end(cue)), start + 1, latest + 1)
    aligned.set(cue.id, { ...cue, start: clip.start + start, duration: finish - start })
    cursor = finish
  }
  return { ...project, clips: project.clips.map((c) => aligned.get(c.id) ?? c) }
}

/** Use the voice take as the timing source when available. Do not replace translations. */
export function applyCaptions(
  p: VideoProject,
  op: Extract<VideoOperation, { op: 'captions' }>,
): VideoProject | string {
  if (op.preset && !TEXT_PRESETS.some((id) => id === op.preset)) return 'Choose a text preset.'
  const target = op.clip ? p.clips.find((c) => c.id === op.clip) : undefined
  if (op.clip && !target?.shot) return 'Choose a linked shot.'
  let next = p
  for (const shot of shots(p)) {
    if (target && target.shot !== shot.first.shot) continue
    const clip = shot.first
    const cues = shotCaptions(next, clip.shot!)
    if (!clip.narration?.trim() && !cues.length) continue
    if (clip.narration?.trim())
      next = syncNarration(next, { ...clip, duration: shot.end - shot.start })
    const voice = next.clips.filter((c) => c.shot === clip.shot && c.track === 'voice')
    if (voice.length && op.align !== false) {
      const start = Math.min(...voice.map((c) => c.start))
      next = alignCaptions(next, { ...clip, start }, Math.max(...voice.map(end)) - start)
    }
  }
  if (op.preset) {
    const preset = op.preset
    const clips = next.clips.map((c) =>
      c.track === 'subtitle' && (!target || c.shot === target.shot)
        ? { ...c, ...presetFields(c, preset) }
        : c,
    )
    if (clips.some((c, i) => c !== next.clips[i])) next = { ...next, clips }
  }
  return next === p ? 'No changed narration or subtitle cues.' : next
}
/** Transcripts from speech recognition have no word timestamps. Allocate the take
 * by text length, sharing rounded boundaries so adjacent cues cannot overlap. */
export function transcriptCues(doc: VideoProject, source: VideoClip, text: string) {
  const limit = doc.ratio === '16:9' ? 36 : 22
  const parts: string[] = []
  let line = ''
  for (const token of text.match(/\p{Script=Han}|[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*|./gu) ?? []) {
    if (line.length + token.length > limit && line.trim()) {
      parts.push(line.trim())
      line = ''
    }
    line += token
    if (/[。！？.!?]/u.test(token) && line.trim().length >= limit / 3) {
      parts.push(line.trim())
      line = ''
    }
  }
  if (line.trim()) parts.push(line.trim())
  const count = Math.min(source.duration, parts.length)
  if (!count) return doc
  const previous = doc.clips
    .filter(
      (c) =>
        c.track === 'subtitle' &&
        c.shot === source.shot &&
        c.start >= source.start &&
        end(c) <= end(source),
    )
    .sort((a, b) => a.start - b.start)
  const replaced = new Set(previous)
  const clips = doc.clips.filter((c) => !replaced.has(c))
  const total = parts.reduce((n, s) => n + s.length, 0)
  let consumed = 0,
    cursor = 0
  for (let i = 0; i < count; i++) {
    const copy = i === count - 1 ? parts.slice(i).join(' ') : parts[i]
    consumed += copy.length
    const finish = clamp(
      Math.round((source.duration * consumed) / total),
      cursor + 1,
      source.duration - (count - i - 1),
    )
    const prior = previous[i]
    clips.push({
      ...prior,
      id: prior?.id ?? uid(),
      track: 'subtitle',
      shot: source.shot,
      text: copy,
      start: source.start + cursor,
      duration: finish - cursor,
    })
    cursor = finish
  }
  return { ...doc, clips }
}

export function toSrt(p: VideoProject) {
  const pad = (n: number, length = 2) => String(n).padStart(length, '0')
  const timestamp = (frame: number) => {
    const ms = Math.round((frame * 1000) / p.fps)
    return (
      pad(Math.floor(ms / 3600000)) +
      ':' +
      pad(Math.floor(ms / 60000) % 60) +
      ':' +
      pad(Math.floor(ms / 1000) % 60) +
      ',' +
      pad(ms % 1000, 3)
    )
  }
  return p.clips
    .filter((c) => c.track === 'subtitle' && (c.text?.trim() || c.translation?.trim()))
    .sort((a, b) => a.start - b.start)
    .map((c, i) =>
      [
        i + 1,
        timestamp(c.start) + ' --> ' + timestamp(end(c)),
        c.text?.trim(),
        c.translation?.trim(),
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
}

export function captions(p: VideoProject, srt: string): VideoProject {
  const timestamp = (s: string) => {
    const [h, m, sec, ms] = s.split(/[:,.]/).map(Number)
    return Math.round((h * 3600 + m * 60 + sec + ms / 1000) * p.fps)
  }
  const clips: VideoClip[] = []
  for (const block of srt.trim().split(/\r?\n\s*\r?\n/)) {
    const match = block.match(
      /(\d{1,2}:\d\d:\d\d[,.]\d{3})\s*-->\s*(\d{1,2}:\d\d:\d\d[,.]\d{3})[^\n]*\n([\s\S]+)/,
    )
    if (!match) continue
    const start = timestamp(match[1]),
      duration = timestamp(match[2]) - start
    if (duration > 0)
      clips.push({ id: uid(), track: 'subtitle', start, duration, text: match[3].trim() })
  }
  return clips.length ? { ...p, clips: [...p.clips, ...clips] } : p
}
