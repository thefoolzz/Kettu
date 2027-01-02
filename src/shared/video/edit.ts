import {
  changesLockedTrack,
  clipLocked,
  isSound,
  isText,
  videoProblem,
  type VideoProject,
  type VideoClip,
  type VideoEdit,
  type VideoOperation,
} from '../video'
import {
  appendShots,
  duplicate,
  end,
  insertClip,
  moveShot,
  patch,
  removeClip,
  replaceAsset,
  resizeShot,
  shots,
  split,
  trimClip,
} from './operations'
import { applyTemplate } from './templates'
import { applyCaptions } from './captions'
import { PHASES, TEXT_FIELDS, visualFields } from './visual-catalog'
import { applyPreset } from './presets'
import { addSound, alignToBeats, cutSounds } from './audio'
import type { VideoResource } from './catalog'
import { applyTransition } from './transitions'
import { isVideoScene } from './scenes'
import { trimmedDuration } from './timing'
import { editPoint } from './animation'

/** Setting a main duration is a ripple edit. An edge trim can also leave a gap. */
export function editClip(
  project: VideoProject,
  clip: VideoClip,
  fields: Partial<VideoClip>,
): VideoProject {
  const { duration, start } = fields
  let next = project
  if (duration !== undefined && duration !== clip.duration) {
    next =
      clip.track === 'main'
        ? resizeShot(project, clip, duration)
        : patch(project, clip.id, trimmedDuration(clip, duration))
  }
  if (start !== undefined && start !== clip.start) next = trimClip(next, clip, 'move', start, 0)
  if (fields.scene && !clip.scene)
    fields = {
      asset: undefined,
      trim: undefined,
      sourceDuration: undefined,
      volumePoints: undefined,
      volumeOrigin: undefined,
      gain: undefined,
      ...fields,
    }
  if (
    (fields.motion !== undefined ||
      fields.reveal !== undefined ||
      PHASES.some((k) => Object.hasOwn(fields, k))) &&
    clip.motionWindow
  )
    fields = { ...fields, motionWindow: undefined }
  if (fields.fadeIn !== undefined && clip.fadeInOffset)
    fields = { ...fields, fadeInOffset: undefined }
  if (fields.fadeOut !== undefined && clip.fadeOutOffset)
    fields = { ...fields, fadeOutOffset: undefined }
  if (fields.volumePoints?.length === 0) fields = { ...fields, volumeOrigin: undefined }
  if (fields.keyframes?.length === 0) fields = { ...fields, keyframeOrigin: undefined }
  return patch(next, clip.id, fields)
}

export function videoChangeProblem(before: VideoProject, after: VideoProject) {
  if (changesLockedTrack(before, after)) return 'locked'
  if (videoProblem(after)) return 'invalid'
  return null
}

function unsupportedField(p: VideoProject, c: VideoClip, fields: Partial<VideoClip>) {
  const kind = p.assets.find((a) => a.id === c.asset)?.kind
  const timed = !fields.scene && (kind === 'video' || kind === 'audio' || !!c.sound)
  const text = isText(c.track)
  const sound = isSound(c.track)
  return Object.keys(fields).find((key) => {
    if (['id', 'shot', 'track', 'asset', 'start', 'duration', 'fadeIn', 'fadeOut'].includes(key))
      return false
    if (TEXT_FIELDS.some((k) => k === key)) return !text
    if (key === 'trim') return !timed && !c.scene && !fields.scene
    if (['sourceDuration', 'muted', 'volume', 'volumePoints', 'gain'].includes(key)) return !timed
    if (['followEnd', 'duck', 'recovery', 'bpm', 'beats', 'beatOffset'].includes(key))
      return c.track !== 'music'
    if (key === 'loop') return !sound
    if (key === 'prompt' || key === 'narration') return c.track !== 'main'
    if (key === 'fit') return !kind || !!fields.scene || text || sound
    if (key === 'flipX' || key === 'scene') return text || sound
    return sound
  })
}

function insert(p: VideoProject, c: VideoClip) {
  if (p.clips.some((other) => other.id === c.id)) return 'Choose a new clip id.'
  if (isText(c.track) ? !c.text : !c.asset && !c.scene)
    return 'Insert text on a title or subtitle, or supply an existing asset id or a visual scene.'
  if (c.track === 'main') {
    const list = shots(p)
    if (list.some((s) => s.first.shot === c.shot)) return 'Use a new shot id for a main insert.'
    if (list.some((s) => s.start < c.start && s.end > c.start))
      return 'Insert a main clip on a shot boundary.'
  }
  const bad = unsupportedField(p, c, c)
  return bad ? bad + ' does not apply to this clip.' : insertClip(p, c)
}

interface EditResources {
  catalog: VideoResource[]
  audioKeys: ReadonlyMap<string, string>
}

function applyOperation(
  p: VideoProject,
  op: VideoOperation,
  resources?: EditResources,
): VideoProject | string {
  if (op.op === 'captions') return applyCaptions(p, op)
  if (op.op === 'sound')
    return addSound(p, op, resources?.catalog, resources?.audioKeys.get(op.sound))
  if (op.op === 'soundCuts') {
    const next = cutSounds(p, undefined, resources?.catalog)
    return next === p ? 'No new transition cues to add.' : next
  }
  if (op.op === 'template') {
    const next = applyTemplate(p, op, undefined, resources?.catalog)
    return next === p ? 'Supply changed fields in template.slots or palette.' : next
  }
  if (op.op === 'preset') return applyPreset(p, op.preset, op.clip)
  if (op.op === 'transition') {
    const next = applyTransition(p, op.set, op.clip)
    return next === p
      ? 'Choose an incoming main clip at a cut, or an existing transition to remove.'
      : next
  }
  if (op.op === 'insert') return insert(p, op.clip)
  if (op.op === 'moveShot') {
    const list = shots(p)
    const current = list.findIndex((s) => s.first.shot === op.shot)
    if (current < 0 || op.index >= list.length)
      return 'Unknown shot or index outside the storyboard.'
    return moveShot(p, op.shot, op.index - current)
  }
  const clip = p.clips.find((c) => c.id === op.clip)
  if (!clip) return 'The clip does not exist in this version.'
  if (clipLocked(p, clip)) return 'The clip is locked.'
  switch (op.op) {
    case 'filter':
    case 'effect':
    case 'animate': {
      if (isSound(clip.track)) return 'Choose a visual clip.'
      const fields = visualFields(clip, op)
      return typeof fields === 'string' ? fields : editClip(p, clip, fields)
    }
    case 'alignBeats': {
      const next = alignToBeats(p, clip)
      return next === p ? 'Choose a music clip with a known tempo and movable cuts.' : next
    }
    case 'keyframe': {
      if (isSound(clip.track)) return 'Keyframes require a visual clip.'
      const keyframes = editPoint(clip, op)
      return typeof keyframes === 'string' ? keyframes : editClip(p, clip, { keyframes })
    }
    case 'set': {
      const bad = unsupportedField(p, clip, op.set)
      if (bad) return bad + ' does not apply to this clip.'
      return editClip(p, clip, op.set)
    }
    case 'scene': {
      if (!clip.scene) return 'Choose a clip with a scene, including an overlay on footage.'
      const scene = { ...clip.scene, ...op.set }
      if (!isVideoScene(scene)) return 'Check the editable fields for ' + clip.scene.kind + '.'
      return patch(p, clip.id, { scene })
    }
    case 'split':
      if (op.frame <= clip.start || op.frame >= end(clip)) return 'Split inside the clip.'
      return split(p, clip, op.frame, op.newId)
    case 'duplicate':
      return duplicate(p, clip, op.newId)
    case 'delete':
      return removeClip(p, clip, op.ripple ?? true)
    case 'trim': {
      const left = op.edge === 'left'
      if (op.ripple && clip.track !== 'main') return 'Only a main trim can ripple.'
      const duration = left ? end(clip) - op.frame : op.frame - clip.start
      const next = trimClip(p, clip, op.edge, op.frame, 0, undefined, op.ripple)
      if (next.clips.find((c) => c.id === clip.id)?.duration !== duration)
        return 'Trim within the source and leave at least one frame.'
      return next
    }
    case 'replace': {
      const asset = p.assets.find((a) => a.id === op.asset)
      if (!asset) return 'Choose an asset id from this version.'
      const next = replaceAsset(p, clip, asset)
      return next === p ? 'The replacement media does not match this track.' : next
    }
  }
}

/** Validate every step, including indirect changes to locked layers, before any write. */
export function applyVideoEdit(
  project: VideoProject,
  edit: VideoEdit,
  resources?: EditResources,
): VideoProject | string {
  const locked = 'A track or shot affected by this edit is locked.'
  if ('shots' in edit) {
    const next = appendShots(project, edit.shots)
    if (changesLockedTrack(project, next)) return locked
    return videoProblem(next) ?? next
  }
  const steps: VideoOperation[] =
    'operations' in edit ? edit.operations : [{ op: 'set', clip: edit.clip, set: edit.set }]
  let current = project
  for (const [index, op] of steps.entries()) {
    const next = applyOperation(current, op, resources)
    const prefix = 'Operation ' + (index + 1) + ' (' + op.op + '): '
    if (typeof next === 'string') return prefix + next
    if (changesLockedTrack(current, next)) return prefix + locked
    const problem = videoProblem(next)
    if (problem) return prefix + problem
    current = next
  }
  return current
}
