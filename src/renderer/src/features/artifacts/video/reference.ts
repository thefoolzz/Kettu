import { ARTIFACT_ID } from '@shared/artifacts'
import {
  PREVIOUS_VIDEO_HEADER,
  SELECTED_VIDEO_HEADER,
  SELECTED_VIDEO_STYLE_HEADER,
  SELECTED_VIDEO_RESOURCE_HEADER,
  SELECTED_VIDEO_TEMPLATE_HEADER,
} from '@shared/prompt-blocks'
import {
  TRACKS,
  VIDEO_FPS,
  VIDEO_RATIOS,
  isTemplateStamp,
  isVideoEdit,
  type VideoOperation,
  type VideoRatio,
  type VideoTrack,
} from '@shared/video'
import { STYLE_GROUPS, type StyleId } from '@shared/video/presets'
import { SCENE_KINDS, type SceneKind } from '@shared/video/scenes'
import type { TemplateSlot } from '@shared/video/template-catalog'
import type { TemplateOperation, TemplateStamp } from '@shared/video/template-input'
import type { Grade } from '@shared/video/visual-catalog'

interface VideoTarget {
  id: string
  version: number
  fps: number
  playhead?: number
}
export interface ClipReference extends VideoTarget {
  clip: string
  shot?: string
  number: number
  track: VideoTrack
  start: number
  end: number
  frame?: number
  scene?: SceneKind
  sceneClip?: string
  mainClip?: string
  template?: TemplateStamp
}
export type TemplateAction =
  | Extract<
      VideoOperation,
      { op: 'transition' | 'sound' | 'effect' | 'animate' | 'filter' | 'captions' }
    >
  | TemplateOperation
  | { op: 'set'; clip: string; set: { grade: Grade } }
  | { op: 'preset'; preset: StyleId; clip?: string }
export interface TemplateReference extends VideoTarget {
  resourceName?: { name: string; nameZh: string }
  ratio: VideoRatio
  operation: TemplateAction
  focusedSlot?: number
  slots?: (Pick<TemplateSlot, 'kind' | 'role' | 'seconds'> & {
    clip?: string
    main?: string
  })[]
}
export type VideoReference = ClipReference | TemplateReference
export type VideoSelection = VideoReference & {
  panel: string
  /** The user explicitly asked to take this reference to chat. */
  inChat?: boolean
  thumb?: string
  browsing?: boolean
  pinned: boolean
  pending?: 'saving' | 'failed' | 'changed' | 'recovered'
}
const marker = '\n\n' + SELECTED_VIDEO_HEADER + '\n'
const templateMarker = '\n\n' + SELECTED_VIDEO_TEMPLATE_HEADER + '\n'
const resourceMarker = '\n\n' + SELECTED_VIDEO_RESOURCE_HEADER + '\n'
const styleMarker = '\n\n' + SELECTED_VIDEO_STYLE_HEADER + '\n'
const previousMarker = '\n\n' + PREVIOUS_VIDEO_HEADER + '\n'
const legacyMarker = '\n\n[Kettu video] '
const clipId = /^[a-zA-Z0-9_-]{1,80}$/
function validSlots(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length <= 16 &&
    value.every(
      (slot) =>
        slot &&
        SCENE_KINDS.includes(slot.kind) &&
        typeof slot.role === 'string' &&
        slot.role.length <= 32 &&
        Number.isFinite(slot.seconds) &&
        slot.seconds > 0 &&
        [slot.clip, slot.main].every(
          (id) => id === undefined || (typeof id === 'string' && clipId.test(id)),
        ),
    )
  )
}
const legacyInstruction =
  'Read the referenced video.json version using read_artifact. For edits, reply with a fenced kettu-video JSON proposal only. Use {"id":"…","version":1,"clip":"…","set":{"motion":"push","strength":20}} with actual identifiers and only requested fields. To append a storyboard use {"id":"…","version":1,"shots":[{"prompt":"…","narration":"…","seconds":5,"title":"…"}]}. Do not write files or request paid media.'
export function referencePrompt(body: string, ref: VideoSelection) {
  const { id, version, fps } = ref
  if ('operation' in ref) {
    const { ratio, operation, focusedSlot, slots } = ref
    return (
      body +
      (operation.op === 'template'
        ? templateMarker
        : operation.op === 'preset'
          ? styleMarker
          : resourceMarker) +
      JSON.stringify({
        id,
        version,
        fps,
        ratio,
        operation,
        focusedSlot,
        slots,
        playhead: operation.op === 'template' ? undefined : ref.playhead,
      })
    )
  }
  const { clip, shot, number, track, start, end, frame, scene, template } = ref
  return (
    body +
    marker +
    JSON.stringify({
      id,
      version,
      clip,
      shot,
      number,
      track,
      start,
      end,
      fps,
      frame,
      playhead: frame === undefined ? ref.playhead : undefined,
      scene,
      sceneClip: ref.sceneClip,
      mainClip: ref.mainClip,
      template,
    })
  )
}
export function splitVideoReference(text: string): { text: string; ref: VideoReference } | null {
  const legacy = text.endsWith(legacyInstruction)
  const markers = legacy
    ? [legacyMarker]
    : [templateMarker, styleMarker, resourceMarker, marker, previousMarker]
  const index = Math.max(...markers.map((m) => text.lastIndexOf(m)))
  if (index < 0) return null
  const prefix = markers.find((m) => text.startsWith(m, index))!
  try {
    const payload = text.slice(
      index + prefix.length,
      legacy ? -legacyInstruction.length - 1 : undefined,
    )
    if (payload.length > (prefix === templateMarker || prefix === resourceMarker ? 68000 : 1024))
      return null
    const data = JSON.parse(payload)
    if (!VIDEO_FPS.includes(data.fps)) return null
    if (
      data.playhead !== undefined &&
      (!Number.isSafeInteger(data.playhead) ||
        data.playhead < 0 ||
        data.playhead >= 86400 * data.fps)
    )
      return null
    if (prefix === templateMarker || prefix === styleMarker || prefix === resourceMarker) {
      const { id, version, operation, ratio, focusedSlot, slots } = data
      if (
        !VIDEO_RATIOS.includes(ratio) ||
        (prefix === templateMarker && operation?.op !== 'template' && operation?.op !== 'preset') ||
        (prefix === resourceMarker &&
          operation?.op !== 'transition' &&
          !(
            operation?.op === 'set' &&
            operation.set?.grade &&
            Object.keys(operation.set).length === 1
          ) &&
          !['sound', 'effect', 'animate', 'filter', 'captions'].includes(operation?.op)) ||
        (prefix === styleMarker && operation.op !== 'preset') ||
        !isVideoEdit({ id, version, operations: [operation] }) ||
        (operation.op === 'preset' &&
          !Object.values(STYLE_GROUPS).some((group) => Object.hasOwn(group, operation.preset))) ||
        (slots !== undefined && !validSlots(slots)) ||
        (focusedSlot !== undefined && (!Number.isSafeInteger(focusedSlot) || !slots?.[focusedSlot]))
      )
        return null
      return { text: text.slice(0, index), ref: data }
    }
    if (
      typeof data.id !== 'string' ||
      !ARTIFACT_ID.test(data.id) ||
      'operation' in data ||
      (data.template !== undefined && !isTemplateStamp(data.template)) ||
      (data.scene !== undefined && !SCENE_KINDS.includes(data.scene)) ||
      [data.sceneClip, data.mainClip, data.shot].some(
        (id) => id !== undefined && (typeof id !== 'string' || !clipId.test(id)),
      ) ||
      typeof data.clip !== 'string' ||
      !clipId.test(data.clip) ||
      !TRACKS.includes(data.track) ||
      (data.frame !== undefined &&
        (!Number.isSafeInteger(data.frame) || data.frame < data.start || data.frame >= data.end)) ||
      ![data.start, data.end, data.number, data.version].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      )
    )
      return null
    return { text: text.slice(0, index), ref: data }
  } catch {
    return null
  }
}
