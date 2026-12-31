import { videoLength, type VideoClip, type VideoProject } from '../video'
import { end } from './timing'

export interface VideoIssue {
  kind: 'gap' | 'missingVisual' | 'voiceOverlap' | 'subtitleOverlap'
  start: number
  end: number
  clips: string[]
}

/** Hints for a review, since layered speech, subtitles and a dark tail can be deliberate. */
export function videoIssues(doc: VideoProject) {
  const issues: VideoIssue[] = []
  const visible = doc.clips
    .filter((c) => !doc.hidden?.includes(c.track))
    .sort((a, b) => a.start - b.start)
  const through = videoLength(doc)
  let covered = 0
  let voice: VideoClip | undefined
  let subtitle: VideoClip | undefined
  for (const c of visible) {
    if (issues.length >= 20) break
    if (c.track === 'main' && !c.asset && !c.scene) {
      issues.push({ kind: 'missingVisual', start: c.start, end: end(c), clips: [c.id] })
    }
    if (c.track === 'main' || (c.track === 'overlay' && (c.asset || c.scene))) {
      if (c.start > covered) issues.push({ kind: 'gap', start: covered, end: c.start, clips: [] })
      covered = Math.max(covered, end(c))
    }
    if (c.track !== 'voice' && c.track !== 'subtitle') continue
    if (c.track === 'voice' ? c.muted || c.volume === 0 : !c.text || c.opacity === 0) continue
    const prior = c.track === 'voice' ? voice : subtitle
    if (prior && end(prior) > c.start) {
      issues.push({
        kind: c.track === 'voice' ? 'voiceOverlap' : 'subtitleOverlap',
        start: c.start,
        end: Math.min(end(prior), end(c)),
        clips: [prior.id, c.id],
      })
    }
    if (prior && end(prior) >= end(c)) continue
    if (c.track === 'voice') voice = c
    else subtitle = c
  }
  if (covered < through && issues.length < 20)
    issues.push({ kind: 'gap', start: covered, end: through, clips: [] })
  return issues
}
