import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { INLINE_FILE_BYTES } from '@shared/artifact-files'
import {
  isVideoEdit,
  parseVideo,
  MAX_VIDEO_OPERATIONS,
  videoLength,
  type VideoClip,
  type VideoProject,
} from '@shared/video'
import { videoIssues } from '@shared/video/diagnostics'
import { applyVideoEdit } from '@shared/video/edit'
import { MAX_INSPECTION_FRAMES } from '@shared/video/frames'
import { scenePosterFrame } from '@shared/video/scenes'
import { transitionFrame, transitionSources } from '@shared/video/transitions'
import { TRANSITION_KEYS } from '@shared/video/transition-catalog'
import { pairedTemplateClip } from '@shared/video/templates'
import { ArtifactError, type FoundVersion } from './store'
import type { ArtifactToolsDeps, Caller } from './tools'
import { TEMPLATE_SCHEMA } from './video-templates'

const clip = { type: 'string', maxLength: 80 }
const frame = { type: 'integer', minimum: 0 }
export const VIDEO_EDIT_RESULT = {
  changedClips: { type: 'array', items: clip },
  duration: frame,
  moreChangedClips: { type: 'integer', minimum: 0 },
  issues: { type: 'array', items: { type: 'object' } },
  templateClips: { type: 'array', items: { type: 'object' }, maxItems: 16 },
  reviewFrames: { type: 'array', items: frame, maxItems: MAX_INSPECTION_FRAMES, uniqueItems: true },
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
              'Built-in music or sfx id from list_video_templates. Use clip to replace existing audio or frame to insert.',
          },
          volume: { type: 'integer', minimum: 0, maximum: 100 },
          asset: clip,
          shot: clip,
          index: frame,
          edge: { type: 'string', enum: ['left', 'right'] },
          ripple: { type: 'boolean' },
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
  let summary:
    | {
        changedClips: string[]
        moreChangedClips: number
        duration: number
        issues: ReturnType<typeof videoIssues>
        templateClips: ReturnType<typeof templateClip>[]
        reviewFrames: number[]
      }
    | undefined
  return {
    summary: () => summary,
    check() {
      if (store.account() !== account || deps.runningTurn(caller.sessionId) !== turn)
        throw invalid('The conversation changed.')
    },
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
      const next = applyVideoEdit(doc, edit)
      if (typeof next === 'string') throw invalid(next)
      const before = new Map(doc.clips.map((c) => [c.id, c]))
      const cuts = transitionSources(next)
      const frames = new Set<number>()
      const changedClips: string[] = []
      const edited: VideoClip[] = []
      const shifted: VideoClip[] = []
      for (const c of next.clips) {
        const prior = before.get(c.id)
        if (prior !== c) {
          changedClips.push(c.id)
          const cut = cuts.get(c.id)
          if (cut?.start === c.start && prior && TRANSITION_KEYS.some((k) => prior[k] !== c[k]))
            frames.add(transitionFrame(c, cut.duration))
          // Inserting near the beginning can shift hundreds of older template clips.
          if (c.template) {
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
      summary = {
        changedClips: changedClips.slice(0, 100),
        moreChangedClips: Math.max(0, changedClips.length - 100),
        templateClips,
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
