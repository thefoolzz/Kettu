import type { VideoClip, VideoProject } from '../video'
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
