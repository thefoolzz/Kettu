import { useMemo } from 'react'
import { useStore } from 'zustand'
import {
  clipLocked,
  isSound,
  isText,
  type VideoClip,
  type VideoProject,
  type VideoTrack,
} from '@shared/video'
import { clamp, end, removeClip, uid } from '@shared/video/operations'
import { nearestBeat } from '@shared/video/timing'
import type { Workspace } from '../context'
import type { createTimelineView } from './transport'

function includeGroups(doc: VideoProject, selected: VideoClip[]) {
  const groups = new Set(selected.flatMap((c) => (c.group ? [c.group] : [])))
  const result = new Set(selected.map((c) => c.id))
  if (groups.size) for (const c of doc.clips) if (c.group && groups.has(c.group)) result.add(c.id)
  return result
}

export function useClipSet(
  view: ReturnType<typeof createTimelineView>,
  doc: VideoProject,
  active: VideoClip | undefined,
  select: Workspace['select'],
  apply: Workspace['apply'],
) {
  const extra = useStore(view, (s) => s.selection)
  const items = useMemo(() => {
    if (!active) return []
    const ids = extra?.anchor === active.id ? extra.ids : undefined
    const initial = ids ? doc.clips.filter((c) => ids.has(c.id)) : [active]
    const all = includeGroups(doc, initial)
    return doc.clips.filter((c) => all.has(c.id))
  }, [active, extra, doc])
  const ids = useMemo(() => new Set(items.map((c) => c.id)), [items])
  const locked = items.some((c) => clipLocked(doc, c))
  const grouped = !!active?.group && items.every((c) => c.group === active.group)
  function clear() {
    if (view.getState().selection) view.setState({ selection: undefined })
  }
  function pick(selected: VideoClip[]) {
    const target = selected.at(-1)
    if (target && selected.length > 1)
      view.setState({ selection: { anchor: target.id, ids: includeGroups(doc, selected) } })
    else clear()
    select(target, true)
  }
  function toggle(clip: VideoClip) {
    if (!ids.has(clip.id)) return pick([...items, clip])
    const remove = includeGroups(doc, [clip])
    pick(items.filter((c) => !remove.has(c.id)))
  }
  function remove(ripple: boolean) {
    if (locked) return
    let next = doc
    // Work right-to-left. A ripple can also remove a linked selection on another track.
    for (const clip of items.slice().sort((a, b) => b.start - a.start)) {
      const current = next.clips.find((c) => c.id === clip.id)
      if (current) next = removeClip(next, current, ripple)
    }
    if (apply(next)) clear()
  }
  function group() {
    if (locked || items.length < 2) return
    const group = grouped ? undefined : uid()
    apply({ ...doc, clips: doc.clips.map((c) => (ids.has(c.id) ? { ...c, group } : c)) })
  }
  return { ids, locked, grouped, group, remove, pick, toggle, clear }
}
export type ClipSet = ReturnType<typeof useClipSet>

export function toggleMarker(doc: VideoProject, at: number) {
  const markers = doc.markers ?? []
  return {
    ...doc,
    markers: markers.includes(at)
      ? markers.filter((n) => n !== at)
      : [...markers, at].sort((a, b) => a - b),
  }
}

export function moveClips(
  doc: VideoProject,
  ids: Set<string>,
  delta: number,
  snap: number,
  cursor: number,
) {
  const linked = new Set(
    doc.clips.filter((c) => c.track === 'main' && ids.has(c.id)).map((c) => c.shot),
  )
  for (const c of doc.clips) if (c.track === 'main' && !ids.has(c.id)) linked.delete(c.shot)
  const moves = (c: VideoClip) => ids.has(c.id) || !!(c.shot && linked.has(c.shot))
  const moving = doc.clips.filter(moves)
  let shift = delta
  if (snap) {
    const points = [
      cursor,
      0,
      ...(doc.markers ?? []),
      ...doc.clips.filter((c) => !moves(c)).flatMap((c) => [c.start, end(c)]),
    ].sort((a, b) => a - b)
    const music = doc.hidden?.includes('music')
      ? []
      : doc.clips.filter((c) => c.track === 'music' && c.beats && !moves(c))
    const edges = moving.flatMap((c) => [c.start, end(c)]).sort((a, b) => a - b)
    let index = 0,
      distance = snap
    for (const edge of edges) {
      const at = edge + delta
      for (const clip of music) {
        const beat = nearestBeat(clip, doc.fps, at)
        if (beat !== undefined && Math.abs(beat - at) < distance) {
          distance = Math.abs(beat - at)
          shift = beat - edge
        }
      }
      while (
        index + 1 < points.length &&
        Math.abs(points[index + 1] - at) <= Math.abs(points[index] - at)
      )
        index++
      if (Math.abs(points[index] - at) <= distance) {
        distance = Math.abs(points[index] - at)
        shift = points[index] - edge
      }
    }
  }
  shift = clamp(
    shift,
    -Math.min(...moving.map((c) => c.start)),
    doc.fps * 86400 - Math.max(...moving.map(end)),
  )
  return !shift
    ? doc
    : { ...doc, clips: doc.clips.map((c) => (moves(c) ? { ...c, start: c.start + shift } : c)) }
}

export function canTransfer(clip: VideoClip, track: VideoTrack) {
  return (
    clip.track !== track &&
    ((isText(clip.track) && isText(track)) ||
      (!clip.sound && isSound(clip.track) && isSound(track)))
  )
}
export function transfer(doc: VideoProject, clip: VideoClip, track: VideoTrack) {
  if (!canTransfer(clip, track) || doc.locked.includes(track)) return doc
  return {
    ...doc,
    clips: doc.clips.map((c) =>
      c.id === clip.id
        ? {
            ...c,
            track,
            followEnd: undefined,
            duck: undefined,
            recovery: undefined,
            bpm: undefined,
            beatOffset: undefined,
            beats: undefined,
            shot: track === 'music' ? undefined : c.shot,
          }
        : c,
    ),
  }
}

export function originalAudio(doc: VideoProject, clip: VideoClip) {
  if (!clip.asset || clip.track !== 'voice') return
  return doc.clips.find(
    (c) =>
      (c.track === 'main' || c.track === 'overlay') &&
      c.muted &&
      c.asset === clip.asset &&
      c.shot === clip.shot &&
      c.start === clip.start &&
      c.duration === clip.duration &&
      (c.trim ?? 0) === (clip.trim ?? 0) &&
      c.sourceDuration === clip.sourceDuration,
  )
}
export function reattach(doc: VideoProject, audio: VideoClip, original: VideoClip) {
  const {
    volume,
    volumePoints,
    volumeOrigin,
    gain,
    muted,
    fadeIn,
    fadeOut,
    fadeInOffset,
    fadeOutOffset,
  } = audio
  return {
    ...doc,
    clips: doc.clips
      .filter((c) => c.id !== audio.id)
      .map((c) =>
        c === original
          ? {
              ...c,
              volume,
              volumePoints,
              volumeOrigin,
              gain,
              muted,
              fadeIn,
              fadeOut,
              fadeInOffset,
              fadeOutOffset,
            }
          : c,
      ),
  }
}
