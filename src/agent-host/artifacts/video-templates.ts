import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  VIDEO_TEMPLATES,
  findTemplate,
  matchesTemplate,
  reviewFocus,
  sceneSource,
  slotScene,
  templateName,
  templateSeconds,
  type TemplateLocale,
  type VideoTemplate,
} from '@shared/video/template-catalog'
import { STYLE_GROUPS } from '@shared/video/presets'
import { SOUNDS } from '@shared/video/audio-catalog'
import { video as en } from '@shared/locales/en/artifacts.json'
import { video as zh } from '@shared/locales/zh-CN/artifacts.json'
import {
  adjustable,
  directional,
  TRANSITION_GROUPS,
  DIRECTIONS,
  TRANSITION_EASES,
  type TransitionGroup,
} from '@shared/video/transition-catalog'
import { VIDEO_FPS, VIDEO_RATIOS } from '@shared/video'
import { SCENE_LIMITS, SCENE_PALETTES, sceneTiming } from '@shared/video/scenes'
import { createFromVideoTemplate } from '@shared/video/templates'
import { result } from './tool-results'

const annotations = { readOnlyHint: true, openWorldHint: false }
const locale = { type: 'string', enum: ['en', 'zh-CN'] }
const palette = { type: 'string', enum: [...SCENE_PALETTES] }
const rate = { type: 'integer', enum: [...VIDEO_FPS], default: 30 }
const script = { type: 'string', maxLength: 4000 }
const value = { type: 'number', minimum: -SCENE_LIMITS.value, maximum: SCENE_LIMITS.value }
export const TEMPLATE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'Built-in template id from get_video_template.' },
    version: { type: 'integer', minimum: 1 },
    locale,
    palette,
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
          backdrop: { type: 'string', enum: ['solid', 'shade', 'clear'] },
          enterFrames: { type: 'integer', minimum: 1, maximum: SCENE_LIMITS.enterFrames },
          asset: { type: 'string', description: 'Image or video id for insertion.' },
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: 600 },
          prompt: script,
          narration: { ...script, description: 'Spoken script only. Does not generate audio.' },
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
      'Search films, scenes, transitions, music and sound effects. Set kind for the resource catalog.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['scene', 'film', 'transition', 'music', 'sfx'] },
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
function summary(item: VideoTemplate, language: TemplateLocale) {
  const { id, version, kind, ratio, tags, purpose } = item
  return {
    id,
    version,
    title: templateName(item, language),
    kind,
    ratio,
    tags,
    purpose,
    seconds: templateSeconds(item),
    posterSeconds: item.posterSeconds,
    sources: [...new Set(item.slots.map((s) => sceneSource(s.kind).name))],
    roles: item.slots.map((s) => s.role),
    scenes: item.slots.map((s) => s.kind),
  }
}
export function videoTemplates(
  name: string,
  args: Record<string, unknown>,
  invalid: (message: string) => Error,
) {
  const language = args.locale ?? 'en'
  if (language !== 'en' && language !== 'zh-CN') throw invalid('Choose locale en or zh-CN.')
  if (name === 'list_video_templates') {
    const { kind, query = '' } = args
    if (
      (kind !== undefined &&
        kind !== 'film' &&
        kind !== 'scene' &&
        kind !== 'transition' &&
        kind !== 'music' &&
        kind !== 'sfx') ||
      typeof query !== 'string' ||
      query.length > 80
    )
      throw invalid('Choose a supported resource kind and up to 80 search characters.')
    if (kind === 'music' || kind === 'sfx') {
      const labels = language === 'zh-CN' ? zh : en
      const sounds = SOUNDS.filter(
        ({ id, genre, track }) =>
          track === kind &&
          [
            id,
            genre,
            en.sounds[id],
            zh.sounds[id],
            en.soundGroups[genre],
            zh.soundGroups[genre],
          ].some((label) => label.toLowerCase().includes(query.trim().toLowerCase())),
      ).map((s) => ({ ...s, name: labels.sounds[s.id] }))
      const data = {
        sounds,
        usage:
          'Use op sound with sound id, optional frame, newId and volume. To replace, specify clip instead of frame and newId. Music loops to the cut. Use op soundCuts for editable transition cues.',
      }
      return result(JSON.stringify(data), data)
    }
    if (kind === 'transition') {
      const labels = language === 'zh-CN' ? zh : en
      const transitions = Object.entries(TRANSITION_GROUPS).flatMap(([key, ids]) => {
        const group = key as TransitionGroup
        return ids
          .filter((id) =>
            [id, group, en.cuts[id], zh.cuts[id], en.cutGroups[group], zh.cutGroups[group]].some(
              (name) => name.toLowerCase().includes(query.trim().toLowerCase()),
            ),
          )
          .map((id) => ({
            id,
            name: labels.cuts[id],
            group,
            direction: directional(id),
            intensity: adjustable(id),
          }))
      })
      const data = {
        transitions,
        directions: DIRECTIONS,
        easing: TRANSITION_EASES,
        example: {
          op: 'transition',
          clip: 'incoming',
          set: {
            transition: 'whip',
            transitionDirection: 'left',
            transitionEase: 'easeOut',
            transitionFrames: 12,
            transitionIntensity: 60,
          },
        },
        usage:
          'Use an incoming main clip id, or omit clip for every shot boundary. Intensity 0-100. Use none to clear.',
      }
      return result(JSON.stringify(data), data)
    }
    const templates = VIDEO_TEMPLATES.filter(
      (item) => (!kind || kind === item.kind) && matchesTemplate(item, query),
    ).map((item) => summary(item, language))
    const presets = Object.fromEntries(
      Object.entries(STYLE_GROUPS).map(([key, styles]) => [key, Object.keys(styles)]),
    )
    const data = { templates, presets }
    return result(JSON.stringify(data), data)
  }
  const item = findTemplate(args.id)
  if (!item) throw invalid('Choose an id from list_video_templates.')
  const fps = args.fps === undefined ? 30 : VIDEO_FPS.find((rate) => rate === args.fps)
  if (!fps) throw invalid('Choose a frame rate of 24, 25, 30 or 60.')
  let start = 0
  const slots = item.slots.map((slot, index) => {
    const { kind, ...defaults } = slotScene(item, index, language)
    const end = start + slot.seconds
    const timing = sceneTiming(kind)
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
      defaults,
      editableFields: [
        ...Object.keys(defaults),
        'enterFrames',
        'backdrop',
        'asset',
        'seconds',
        'prompt',
        'narration',
      ],
      timing: {
        ...timing,
        enterFrames: Math.min(
          Math.round(timing.enterSeconds * fps),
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
  const template = { id: item.id, version: item.version, locale: language }
  const data = {
    ...summary(item, language),
    workflow: 'editable',
    fps,
    posterFrame: Math.round(item.posterSeconds * fps),
    ...(item.kind === 'film' ? { fitStyle: item.style } : {}),
    engine: 'remotion',
    transition: item.transition,
    slots,
    limits: SCENE_LIMITS,
    palettes: SCENE_PALETTES,
    create: {
      type: 'video',
      title: templateName(item, language),
      video_template: { ...template, fps },
    },
    insert: { op: 'template', template },
    usage:
      'Use real content and values in ordered template.slots. On insert or creation, an asset id places the scene over that media. Set prompt and narration on main shots for an editable script. Use after (shot id) to insert. Fit styles a cut without slots. Overlay on main or replace a scene by clip id with visual fields only. To edit a template already in the timeline use mode customize, clip from that instance and only changed slot fields, with {} for skipped slots. To edit a single scene use {op:"scene",clip,set:{title:"..."}} with sceneClip when present. For inspect_video_frames use reviewFrames from the saved update.',
  }
  return result(JSON.stringify(data), data)
}
export function videoTemplateFiles(
  args: Record<string, unknown>,
  invalid: (message: string) => Error,
) {
  if (args.type !== 'video' || args.template != null)
    throw invalid('video_template requires type video and no plugin template.')
  const doc = createFromVideoTemplate(args.video_template)
  if (typeof doc === 'string') throw invalid(doc)
  const files = args.files ?? []
  if (!Array.isArray(files)) throw invalid('Supply embedded media in files.')
  return [{ path: 'video.json', content: JSON.stringify(doc) }, ...files]
}
