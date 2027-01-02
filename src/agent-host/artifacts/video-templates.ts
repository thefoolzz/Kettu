import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  filmStyle,
  reviewFocus,
  sceneSource,
  templateSeconds,
  type TemplateLocale,
} from '@shared/video/template-catalog'
import { GRADE_KEYS } from '@shared/video/visual-catalog'
import { bundledResources, matchesResource } from '@shared/video/catalog-defaults'
import {
  bundledSound,
  catalogTemplate,
  isSoundResource,
  isTemplateResource,
  resourceName,
  resourceRef,
  resourceScene,
  templateLayout,
  templateMusic,
  type VideoResource,
  type TemplateResource,
} from '@shared/video/catalog'
import { object } from '@shared/video/template-input'
import type { ArtifactToolsDeps } from './tools'
import { TEXT_PRESETS, STYLE_GROUPS } from '@shared/video/presets'
import en from '@shared/locales/en/video-resources.json'
import zh from '@shared/locales/zh-CN/video-resources.json'
import {
  adjustable,
  directional,
  DIRECTIONS,
  TRANSITION_EASES,
} from '@shared/video/transition-catalog'
import { VIDEO_FPS, VIDEO_RATIOS } from '@shared/video'
import {
  SCENE_LAYOUTS,
  SCENE_LIMITS,
  SCENE_PALETTES,
  SCENE_PHOTOS,
  sceneTiming,
} from '@shared/video/scenes'
import { createFromVideoTemplate } from '@shared/video/templates'
import { result } from './tool-results'

const resourceKinds = [
  'scene',
  'film',
  'transition',
  'music',
  'sfx',
  'animation',
  'filter',
  'text',
  'effect',
]
const annotations = { readOnlyHint: true, openWorldHint: false }
const locale = { type: 'string', enum: ['en', 'zh-CN'] }
const palette = { type: 'string', enum: [...SCENE_PALETTES] }
const rate = { type: 'integer', enum: [...VIDEO_FPS], default: 30 }
const script = { type: 'string', maxLength: 4000 }
const value = { type: 'number', minimum: -SCENE_LIMITS.value, maximum: SCENE_LIMITS.value }
export const TEMPLATE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Published template id from get_video_template.' },
    version: { type: 'integer', minimum: 1 },
    locale,
    palette,
    totalSeconds: {
      type: 'number',
      exclusiveMinimum: 0,
      maximum: 600,
      description:
        'Film duration. Explicit slot seconds stay fixed. Other shots share the remaining time, limited by source footage.',
    },
    music: {
      type: ['string', 'null'],
      description: 'Use a template music id or null to remove it. Add other tracks with op sound.',
    },
    soundCuts: {
      type: 'boolean',
      description: 'Fill unscored internal transitions with editable sounds.',
    },
    captions: {
      type: 'boolean',
      description: 'Sync subtitles to the narration text of this film.',
    },
    slots: {
      type: 'array',
      description: 'Ordered slot overrides. Use {} to skip a slot. Use actual copy and data.',
      maxItems: 16,
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', maxLength: SCENE_LIMITS.title },
          subtitle: { type: 'string', maxLength: SCENE_LIMITS.subtitle },
          unit: { type: 'string', maxLength: SCENE_LIMITS.unit },
          value,
          rows: {
            type: 'array',
            minItems: 1,
            maxItems: SCENE_LIMITS.rows,
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', maxLength: SCENE_LIMITS.label },
                value: { ...value, minimum: 0 },
              },
              required: ['label', 'value'],
              additionalProperties: false,
            },
          },
          palette,
          layout: { type: 'string', enum: Object.keys(SCENE_LAYOUTS) },
          photo: { type: 'string', enum: [...SCENE_PHOTOS] },
          extraPhotos: {
            type: 'array',
            maxItems: SCENE_LIMITS.extraPhotos,
            items: { type: 'string', enum: [...SCENE_PHOTOS] },
          },
          backdrop: { type: 'string', enum: ['solid', 'shade', 'clear'] },
          enterFrames: { type: 'integer', minimum: 1, maximum: SCENE_LIMITS.enterFrames },
          asset: {
            type: 'string',
            description:
              'Project image or video id. Insert or customize sets the background and keeps the editable graphics.',
          },
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: 600 },
          prompt: script,
          narration: { ...script, description: 'Spoken script only. Does not generate audio.' },
          visual: {
            type: 'object',
            description:
              'Optional enter, cycle, exit, effects and grade defaults. Use the fields returned by list_video_templates.',
          },
        },
        additionalProperties: false,
      },
    },
  },
  required: ['id'],
  additionalProperties: false,
}
export const CREATE_TEMPLATE_SCHEMA = {
  ...TEMPLATE_SCHEMA,
  properties: {
    ...TEMPLATE_SCHEMA.properties,
    fps: rate,
    ratio: { type: 'string', enum: [...VIDEO_RATIOS] },
    assets: { type: 'array', items: { type: 'object' }, maxItems: 1000 },
  },
}
export const VIDEO_TEMPLATE_TOOLS: Tool[] = [
  {
    name: 'list_video_templates',
    title: 'List video templates',
    description:
      'Search films, scenes, transitions, music, sounds, animations, text, effects and filters. Set kind for the resource catalog.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: resourceKinds },
        query: { type: 'string', maxLength: 80 },
        locale,
      },
      additionalProperties: false,
    },
    annotations,
  },
  {
    name: 'get_video_template',
    title: 'Get video template',
    description:
      'Get ordered slots, editable defaults, sources and review frames for a video template.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 80 },
        locale,
        fps: rate,
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations,
  },
]
export async function videoResources(deps: ArtifactToolsDeps, invalid: (message: string) => Error) {
  if (!deps.videoCatalog) return bundledResources()
  const result = await deps.videoCatalog({ action: 'list' })
  if (!result || !('resources' in result) || result.source === 'unavailable')
    throw invalid('Video catalog unavailable. Try again.')
  return result.resources
}

export function reportUse(deps: ArtifactToolsDeps, item: VideoResource) {
  void deps.videoCatalog?.({ action: 'use', ref: resourceRef(item) }).catch(() => {})
}

function summary(
  resource: TemplateResource,
  catalog: VideoResource[],
  language: TemplateLocale,
  fps = 30,
) {
  const item = templateLayout(resource, fps)
  const { id, version, kind, tags, collection } = resource
  return {
    id,
    version,
    kind,
    tags,
    collection,
    title: resourceName(resource, language),
    ratio: item.ratio,
    purpose: item.purpose,
    ...(item.kind === 'film' && {
      group: resource.category,
      motionStyle: filmStyle(item, resource.params.slots?.[0]),
      music: templateMusic(resource, catalog),
    }),
    seconds: templateSeconds(item),
    posterSeconds: Math.min(item.posterSeconds, templateSeconds(item) - 1 / fps),
    sources: [...new Set(item.slots.map((s) => sceneSource(s.kind).name))],
    roles: item.slots.map((s) => s.role),
    scenes: item.slots.map((s) => s.kind),
  }
}
export async function videoTemplates(
  name: string,
  args: Record<string, unknown>,
  invalid: (message: string) => Error,
  deps: ArtifactToolsDeps,
) {
  const language = args.locale ?? 'en'
  if (language !== 'en' && language !== 'zh-CN') throw invalid('Choose locale en or zh-CN.')
  const catalog = await videoResources(deps, invalid)
  if (name === 'list_video_templates') {
    const { kind, query = '' } = args
    if (
      (kind !== undefined && !resourceKinds.includes(String(kind))) ||
      typeof query !== 'string' ||
      query.length > 80
    )
      throw invalid('Choose a supported resource kind and up to 80 search characters.')
    const matches = catalog.filter(
      (item) => (!kind || item.kind === kind) && matchesResource(item, query),
    )
    if (kind === 'effect' || kind === 'filter' || kind === 'animation' || kind === 'text') {
      const labels = language === 'zh-CN' ? zh : en
      const resources: { id: string; name: string; group?: string; operation: object }[] = []
      const defaults: Record<string, object> = {}
      if (kind === 'text') {
        for (const id of TEXT_PRESETS) {
          if (
            ![id, en.presetNames[id], zh.presetNames[id]].some((s) =>
              s.toLowerCase().includes(query.trim().toLowerCase()),
            )
          )
            continue
          resources.push({
            id,
            name: labels.presetNames[id],
            operation: { op: 'preset', clip: 'CLIP', preset: id },
          })
        }
      }
      for (const item of matches) {
        const info = {
          ...resourceRef(item),
          collection: item.collection,
          group: item.category,
          name: resourceName(item, language),
        }
        if (item.kind === 'effect')
          resources.push({ ...info, operation: { op: 'effect', clip: 'CLIP', set: item.params } })
        if (item.kind === 'filter') {
          resources.push({
            ...info,
            operation: { op: 'set', clip: 'CLIP', set: { grade: item.params } },
          })
          defaults[item.id] = item.params
        }
        if (item.kind === 'animation')
          resources.push({
            ...info,
            operation: {
              op: 'animate',
              clip: 'CLIP',
              set: { [item.params.phase]: item.params.animation },
            },
          })
      }
      const data = {
        resources,
        ...(kind === 'filter' ? { fields: GRADE_KEYS, defaults } : {}),
        usage:
          'Replace CLIP with an actual clip id. Op effect appends, or replaces a zero-based index. To delete, pass index and remove:true instead of set. Add optional from, duration and points:[{frame,strength}] to effect set. Animation accepts frames and strength. Time units are frames.',
      }
      return result(JSON.stringify(data), data)
    }
    if (kind === 'music' || kind === 'sfx') {
      const sounds = matches.filter(isSoundResource).map((item) => ({
        ...resourceRef(item),
        ...item.params,
        genre: item.category,
        track: item.kind,
        name: resourceName(item, language),
        collection: item.collection,
        rights: item.rights,
        templateMusic: item.kind === 'music' && !!bundledSound(item),
        operation: { op: 'sound', sound: item.id, version: item.version },
      }))
      const data = {
        sounds,
        usage:
          'Use op sound with sound id and version, optional frame, newId and volume. To replace, specify clip instead of frame and newId. Music loops to the cut. Use op soundCuts for editable transition cues.',
      }
      return result(JSON.stringify(data), data)
    }
    if (kind === 'transition') {
      const transitions = matches
        .filter((item) => item.kind === 'transition')
        .map((item) => ({
          ...resourceRef(item),
          name: resourceName(item, language),
          group: item.category,
          collection: item.collection,
          direction: directional(item.params.transition),
          intensity: adjustable(item.params.transition),
          operation: { op: 'transition', clip: 'incoming', set: item.params },
        }))
      const data = {
        transitions,
        directions: DIRECTIONS,
        easing: TRANSITION_EASES,
        example: transitions[0]?.operation,
        usage:
          'Use an incoming main clip id, or omit clip for every shot boundary. Intensity 0-100. Use none to clear.',
      }
      return result(JSON.stringify(data), data)
    }
    const templates = matches
      .filter(isTemplateResource)
      .map((item) => summary(item, catalog, language))
    const presets = Object.fromEntries(
      Object.entries(STYLE_GROUPS).map(([key, styles]) => [key, Object.keys(styles)]),
    )
    const data = { templates, presets }
    return result(JSON.stringify(data), data)
  }
  const resource = catalogTemplate(catalog, args.id)
  if (!resource) throw invalid('Choose an id from list_video_templates.')
  const fps = args.fps === undefined ? 30 : VIDEO_FPS.find((rate) => rate === args.fps)
  if (!fps) throw invalid('Choose a frame rate of 24, 25, 30, 50, 60, 90 or 120.')
  const item = templateLayout(resource, fps)
  const details = summary(resource, catalog, language, fps)
  let start = 0
  const slots = item.slots.map((slot, index) => {
    const { kind, ...scene } = resourceScene(resource, index, language)
    const override = resource.params.slots?.[index]
    const defaults = {
      ...scene,
      ...(override?.narration && { narration: override.narration }),
      ...(override?.prompt && { prompt: override.prompt }),
      ...(override?.visual && { visual: override.visual }),
    }
    const end = start + slot.seconds
    const timing = sceneTiming(kind, scene.layout)
    const lastFrame = Math.round(end * fps) - 1
    const reviewFrames = timing.reviewSeconds.map((s) =>
      Math.min(lastFrame, Math.round((start + s) * fps)),
    )
    const result = {
      index,
      role: slot.role,
      kind,
      startSeconds: start,
      seconds: slot.seconds,
      narrationSeconds: Math.max(0, slot.seconds - 0.6),
      defaults,
      editableFields: [
        ...new Set([
          ...Object.keys(defaults),
          'enterFrames',
          'backdrop',
          'visual',
          'asset',
          'seconds',
          'prompt',
          'narration',
        ]),
      ],
      timing: {
        ...timing,
        enterFrames: Math.min(
          scene.enterFrames ?? Math.round(timing.enterSeconds * fps),
          Math.round(slot.seconds * fps) - 1,
        ),
      },
      source: sceneSource(kind),
      review: reviewFocus(kind),
      reviewFrames: [...new Set(reviewFrames)],
    }
    start = end
    return result
  })
  const template = { id: resource.id, version: resource.version, locale: language }
  const data = {
    ...details,
    workflow: 'editable',
    fps,
    posterFrame: Math.round(details.posterSeconds * fps),
    ...(item.kind === 'film' ? { fitStyle: item.style } : {}),
    engine: 'remotion',
    transition: item.transition,
    slots,
    limits: SCENE_LIMITS,
    palettes: SCENE_PALETTES,
    create: {
      type: 'video',
      title: details.title,
      video_template: { ...template, fps },
    },
    insert: { op: 'template', template },
    ...(item.kind === 'film' && {
      scored: {
        ...template,
        music: details.music,
        soundCuts: true,
        captions: true,
        totalSeconds: templateSeconds(item),
      },
    }),
    usage:
      'For a timed film set totalSeconds and leave seconds out of slots to be distributed. Use the scored example to add suggested music, cues and captions for supplied narration. Use real content and values in ordered template.slots. In creation, insert and customize, slot.asset sets an existing background image or video and keeps the editable scene over it. For a timed film, short takes give unused time to the other flexible slots. Set prompt and narration on main shots for an editable script. Use after (shot id) to insert. Fit styles a cut without slots. Overlay on main or replace a scene by clip id with visual fields only. To edit a template already in the timeline use mode customize, clip from that instance and only changed slot fields, with {} for skipped slots. To edit a single scene use {op:"scene",clip,set:{title:"..."}} with sceneClip when present. For inspect_video_frames use reviewFrames from the saved update.',
  }
  return result(JSON.stringify(data), data)
}
export async function videoTemplateFiles(
  args: Record<string, unknown>,
  invalid: (message: string) => Error,
  deps: ArtifactToolsDeps,
) {
  if (args.type !== 'video' || args.template != null)
    throw invalid('video_template requires type video and no plugin template.')
  const catalog = await videoResources(deps, invalid)
  const input = args.video_template
  const resource = object(input) ? catalogTemplate(catalog, input.id) : undefined
  if (!resource) throw invalid('Choose an id from list_video_templates.')
  const doc = createFromVideoTemplate(input, catalog)
  if (typeof doc === 'string') throw invalid(doc)
  const files = args.files ?? []
  if (!Array.isArray(files)) throw invalid('Supply embedded media in files.')
  return { files: [{ path: 'video.json', content: JSON.stringify(doc) }, ...files], resource }
}
