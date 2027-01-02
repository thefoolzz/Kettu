import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { INLINE_FILE_BYTES } from '@shared/artifact-files'
import {
  isVideoEdit,
  isSound,
  parseVideo,
  MAX_VIDEO_OPERATIONS,
  videoLength,
  type VideoClip,
  type VideoProject,
} from '@shared/video'
import { changedEffectFrames } from '@shared/video/visual-catalog'
import { changedAnimationFrames } from '@shared/video/visual-motion'
import { videoIssues } from '@shared/video/diagnostics'
import { applyVideoEdit } from '@shared/video/edit'
import {
  bundledSound,
  catalogSound,
  catalogTemplate,
  resourceRef,
  type VideoResource,
} from '@shared/video/catalog'
import { MAX_INSPECTION_FRAMES } from '@shared/video/frames'
import { scenePosterFrame } from '@shared/video/scenes'
import { transitionFrame, transitionSources } from '@shared/video/transitions'
import { TRANSITION_KEYS } from '@shared/video/transition-catalog'
import { pairedTemplateClip } from '@shared/video/templates'
import { ArtifactError, type FoundVersion } from './store'
import type { ArtifactToolsDeps, Caller } from './tools'
import { reportUse, TEMPLATE_SCHEMA, videoResources } from './video-templates'

const clip = { type: 'string', maxLength: 80 }
const frame = { type: 'integer', minimum: 0 }
export const VIDEO_EDIT_RESULT = {
  changedClips: { type: 'array', items: clip },
  duration: frame,
  moreChangedClips: { type: 'integer', minimum: 0 },
  issues: { type: 'array', items: { type: 'object' } },
  templateClips: { type: 'array', items: { type: 'object' }, maxItems: 16 },
  audioClips: {
    type: 'array',
    items: { type: 'object' },
    maxItems: 16,
    description:
      'Saved mix settings for up to 16 changed audio clips. Volume and duck are percentages. Recovery is in frames.',
  },
  reviewFrames: {
    type: 'array',
    items: frame,
    maxItems: MAX_INSPECTION_FRAMES,
    uniqueItems: true,
    description:
      'Inspect these visual changes only when nonempty. For audio-only edits, verify audioClips instead.',
  },
}
export const VIDEO_EDIT_SCHEMA = {
  type: 'object',
  description: 'Atomic operations, clip + set, or shots. See video format.',
  properties: {
    clip,
    set: { type: 'object' },
    operations: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_VIDEO_OPERATIONS,
      items: {
        type: 'object',
        properties: {
          op: {
            type: 'string',
            enum: [
              'template',
              'scene',
              'preset',
              'transition',
              'sound',
              'soundCuts',
              'alignBeats',
              'animate',
              'filter',
              'effect',
              'captions',
              'set',
              'keyframe',
              'trim',
              'split',
              'duplicate',
              'delete',
              'moveShot',
              'replace',
              'insert',
            ],
          },
          mode: {
            type: 'string',
            enum: ['insert', 'fit', 'overlay', 'replace', 'customize'],
            description:
              'Template only. Customize edits the matching instance at clip in place. Insert adds new shots. Fit styles existing shots without slots.',
          },
          template: TEMPLATE_SCHEMA,
          clip: {
            anyOf: [clip, { type: 'object' }],
            description: 'Existing clip id, or a new clip object for op insert.',
          },
          after: { ...clip, description: 'Shot id for template insertion.' },
          frame,
          set: {
            type: 'object',
            description:
              'For op scene, supply changed fields without kind. For op transition, supply transition, optional transitionFrames, transitionDirection, transitionEase and transitionIntensity. Omit clip for all cuts. For op set, supply clip fields.',
          },
          preset: clip,
          sound: {
            ...clip,
            description:
              'Music or sfx id from list_video_templates. Use clip to replace existing audio or frame to insert.',
          },
          version: {
            type: 'integer',
            minimum: 1,
            maximum: 65535,
            description: 'Version returned for op sound.',
          },
          volume: { type: 'integer', minimum: 0, maximum: 100 },
          asset: clip,
          shot: clip,
          index: frame,
          edge: { type: 'string', enum: ['left', 'right'] },
          ripple: { type: 'boolean' },
          align: { type: 'boolean' },
          newId: clip,
          moveTo: frame,
          remove: { type: 'boolean' },
        },
        required: ['op'],
        additionalProperties: false,
      },
    },
    shots: { type: 'array', items: { type: 'object' } },
  },
  additionalProperties: false,
}

function audioClip(c: VideoClip) {
  return {
    clip: c.id,
    track: c.track,
    sound: c.sound,
    asset: c.asset,
    start: c.start,
    duration: c.duration,
    volume: c.volume ?? 100,
    muted: !!c.muted,
    gain: c.gain ?? 0,
    duck: c.duck,
    recovery: c.recovery,
    volumePointCount: c.volumePoints?.length,
  }
}

function templateClip(project: VideoProject, c: VideoClip) {
  const pair = pairedTemplateClip(project, c)
  const visual = pair?.scene ? pair : c
  return {
    ...c.template,
    clip: c.id,
    shot: c.shot,
    track: c.track,
    scene: c.scene?.kind,
    sceneClip: pair?.scene ? pair.id : undefined,
    mainClip: pair?.track === 'main' ? pair.id : undefined,
    start: c.start,
    duration: c.duration,
    reviewFrame: visual.scene
      ? scenePosterFrame(visual, project.fps)
      : visual.start + Math.floor(visual.duration / 2),
  }
}

/** Only the host translates an agent's bounded edit into a complete project file. */
export function videoUpdate(
  deps: ArtifactToolsDeps,
  caller: Caller,
  input: Record<string, unknown>,
  id: string,
  version: number,
  invalid: (message: string) => Error,
) {
  const { store } = deps
  const turn = deps.runningTurn(caller.sessionId)
  if (!turn || caller.external) throw invalid('Video changes need a live conversation.')
  if (
    Object.keys(input).some(
      (key) => !['id', 'base_version', 'note', 'video'].includes(key) && input[key] != null,
    )
  )
    throw invalid('Supply only id, base_version, video and an optional note for a video update.')
  const change = input.video
  if (
    !change ||
    typeof change !== 'object' ||
    Array.isArray(change) ||
    'id' in change ||
    'version' in change ||
    JSON.stringify(change).length > 64000
  )
    throw invalid('Invalid video edit.')
  const edit = { ...change, id, version }
  if (!isVideoEdit(edit))
    throw invalid(
      'Give 1-50 valid operations, clip and set, or shots to append. Check field names, values and scene parameters.',
    )
  const account = store.account()
  const used = new Set<VideoResource>()
  function check() {
    if (store.account() !== account || deps.runningTurn(caller.sessionId) !== turn)
      throw invalid('The conversation changed.')
  }
  let summary:
    | {
        changedClips: string[]
        moreChangedClips: number
        duration: number
        issues: ReturnType<typeof videoIssues>
        templateClips: ReturnType<typeof templateClip>[]
        audioClips: ReturnType<typeof audioClip>[]
        reviewFrames: number[]
      }
    | undefined
  return {
    summary() {
      for (const item of used) reportUse(deps, item)
      return summary
    },
    check,
    async file(head: FoundVersion) {
      const path = CONTENT_ENTRIES.video
      const file = head.files.find((f) => f.path === path)
      if (head.type?.name !== 'video' || !file) throw invalid('Expected a video artifact.')
      if (head.version.version !== version)
        throw new ArtifactError('conflict', 'The video changed.', {
          version: head.artifact.head,
          deleted: false,
        })
      const doc = parseVideo((await store.bytes(head, file)).toString('utf8'))
      const operations = 'operations' in edit ? edit.operations : []
      const needsCatalog = operations.some(
        (op) => op.op === 'sound' || op.op === 'soundCuts' || op.op === 'template',
      )
      const catalog = needsCatalog ? await videoResources(deps, invalid) : []
      const audioKeys = new Map<string, string>()
      for (const op of operations) {
        if (op.op === 'template' && op.mode !== 'customize') {
          const resource = catalogTemplate(catalog, op.template.id, op.template.version)
          if (!resource) throw invalid('Choose a published template and version.')
          used.add(resource)
        }
        if (op.op !== 'sound') continue
        const sound = catalogSound(catalog, op.sound, op.version)
        if (!sound) throw invalid('Choose a published sound and version.')
        used.add(sound)
        if (bundledSound(sound) || audioKeys.has(op.sound)) continue
        check()
        const audio = await deps.videoCatalog?.({ action: 'attach', id, ref: resourceRef(sound) })
        if (!audio || !('key' in audio))
          throw invalid('Could not attach the selected audio. Refresh the catalog and try again.')
        audioKeys.set(op.sound, audio.key)
      }
      check()
      const next = applyVideoEdit(doc, edit, { catalog, audioKeys })
      if (typeof next === 'string') throw invalid(next)
      const before = new Map(doc.clips.map((c) => [c.id, c]))
      const cuts = transitionSources(next)
      const frames = new Set<number>()
      const changedClips: string[] = []
      const audioClips: ReturnType<typeof audioClip>[] = []
      const edited: VideoClip[] = []
      const shifted: VideoClip[] = []
      for (const c of next.clips) {
        const prior = before.get(c.id)
        if (prior !== c) {
          changedClips.push(c.id)
          if (isSound(c.track) && audioClips.length < 16) audioClips.push(audioClip(c))
          const cut = cuts.get(c.id)
          for (const frame of changedEffectFrames(c, prior)) frames.add(frame)
          if (cut?.start === c.start && prior && TRANSITION_KEYS.some((k) => prior[k] !== c[k]))
            frames.add(transitionFrame(c, cut.duration))
          for (const frame of changedAnimationFrames(c, prior, next.fps)) frames.add(frame)
          // Inserting near the beginning can shift hundreds of older template clips.
          if (c.template && c.track !== 'music') {
            const moved = prior && prior.start !== c.start && prior.scene === c.scene
            const list = moved ? shifted : edited
            if (list.length < 16) list.push(c)
          }
        }
        before.delete(c.id)
      }
      changedClips.push(...before.keys())
      const templateClips = [...edited, ...shifted].slice(0, 16).map((c) => templateClip(next, c))
      for (const clip of templateClips) frames.add(clip.reviewFrame)
      for (const c of next.clips) {
        if (frames.size >= MAX_INSPECTION_FRAMES) break
        if (
          !c.template &&
          changedClips.includes(c.id) &&
          !isSound(c.track) &&
          !next.hidden?.includes(c.track)
        )
          frames.add(c.start + Math.floor(c.duration / 2))
      }
      summary = {
        changedClips: changedClips.slice(0, 100),
        moreChangedClips: Math.max(0, changedClips.length - 100),
        templateClips,
        audioClips,
        reviewFrames: [...frames].slice(0, MAX_INSPECTION_FRAMES),
        duration: videoLength(next),
        issues: videoIssues(next),
      }
      const bytes = Buffer.from(JSON.stringify(next))
      if (bytes.length > INLINE_FILE_BYTES) throw invalid('The video document exceeds 5 MiB.')
      return { path, bytes }
    },
  }
}
