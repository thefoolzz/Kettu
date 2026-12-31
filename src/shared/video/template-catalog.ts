import en from '../locales/en/video-templates.json'
import zh from '../locales/zh-CN/video-templates.json'
import { video as labelsEn } from '../locales/en/artifacts.json'
import { video as labelsZh } from '../locales/zh-CN/artifacts.json'
import type { VideoClip, VideoMotion, VideoRatio } from '../video'
import type { TextPreset } from './presets'
import {
  SCENE_KINDS,
  sceneTiming,
  type SceneKind,
  type ScenePalette,
  type VideoScene,
} from './scenes'

export type TemplateLocale = 'en' | 'zh-CN'
type Role = 'hook' | 'setup' | 'proof' | 'turn' | 'payoff' | 'cta' | 'a-roll'
type Sample = keyof typeof en
export interface TemplateSlot {
  kind: SceneKind
  role: Role
  seconds: number
  sample: Sample
}
export type FilmId = 'science' | 'launch' | 'report' | 'travel' | 'presenter' | 'flash'
interface FilmStyle {
  title: TextPreset
  subtitle: TextPreset
  motions: VideoMotion[]
  strength: number
  transitionSeconds: number
}
export type VideoTemplate = (
  { kind: 'film'; id: FilmId; style: FilmStyle } | { kind: 'scene'; id: SceneKind }
) & {
  posterSeconds: number
  version: number
  title: string
  purpose: string
  tags: string[]
  ratio: VideoRatio
  palette: ScenePalette
  transition: NonNullable<VideoClip['transition']>
  slots: TemplateSlot[]
}

const ORBIT_SOURCE = {
  kind: 'motion-guide',
  workflow: 'recreate',
  author: 'OpenMotion contributors',
  recommendedLength: { title: 24, subtitle: 48 },
  name: 'OpenMotion',
  id: 'motion-orbit-launch',
  license: 'Apache-2.0',
  url: 'https://github.com/nexu-io/openmotion/tree/c30a2ea9ba20d68a51e652214432ce3a93d0621d/library/templates/catalog/motion-orbit-launch',
  adaptation:
    'Remotion recreation of the motion recipe with a responsive layout and selectable palettes.',
}
const LINE_SOURCE = {
  kind: 'code-example',
  name: 'RenderComp',
  id: 'line-chart-anim',
  license: 'MIT',
  url: 'https://github.com/RenderComp/free-remotion-templates',
  adaptation: 'Responsive chart with editable points, labels and entrance duration.',
}

export function sceneSource(kind: SceneKind) {
  if (kind === 'orbit') return ORBIT_SOURCE
  if (kind === 'line') return LINE_SOURCE
  return { name: 'Kettu', kind: 'builtin', id: kind }
}

const slot = (
  kind: SceneKind,
  role: Role,
  seconds: number,
  sample: Sample = kind,
): TemplateSlot => ({ kind, role, seconds, sample })
const baseStyle: FilmStyle = {
  title: 'clean',
  subtitle: 'outline',
  motions: ['push', 'pull'],
  strength: 6,
  transitionSeconds: 0.4,
}
const films: VideoTemplate[] = [
  {
    id: 'science',
    posterSeconds: 2,
    style: { ...baseStyle, title: 'amber' },
    version: 1,
    kind: 'film',
    title: 'Science explainer',
    purpose: 'Ask a question, quantify it and reveal the answer.',
    tags: ['education', 'science', '科普', '解说'],
    ratio: '16:9',
    palette: 'ocean',
    transition: 'dissolve',
    slots: [
      slot('kinetic', 'hook', 3, 'sun'),
      slot('counter', 'proof', 4, 'distance'),
      slot('endCard', 'payoff', 3, 'answer'),
    ],
  },
  {
    id: 'launch',
    posterSeconds: 3.5,
    style: baseStyle,
    version: 1,
    kind: 'film',
    title: 'Product launch',
    purpose: 'Introduce a product and contrast the new workflow before a call to action.',
    tags: ['product', 'marketing', '产品', '发布'],
    ratio: '16:9',
    palette: 'ocean',
    transition: 'wipe',
    slots: [
      slot('orbit', 'hook', 6, 'product'),
      slot('wordStack', 'setup', 3, 'focus'),
      slot('comparison', 'turn', 4, 'before'),
      slot('endCard', 'cta', 3, 'discover'),
    ],
  },
  {
    id: 'report',
    posterSeconds: 5.5,
    style: { ...baseStyle, title: 'mono' },
    version: 1,
    kind: 'film',
    title: 'Data report',
    purpose: 'Summarize a trend, compare segments and highlight a result.',
    tags: ['business', 'analytics', '数据', '报告'],
    ratio: '16:9',
    palette: 'iris',
    transition: 'slide',
    slots: [
      slot('chapter', 'setup', 3, 'growth'),
      slot('line', 'proof', 5, 'trend'),
      slot('bars', 'proof', 5, 'markets'),
      slot('counter', 'payoff', 3, 'increase'),
    ],
  },
  {
    id: 'travel',
    posterSeconds: 2,
    style: { ...baseStyle, title: 'editorial', motions: ['push', 'pan'] },
    version: 1,
    kind: 'film',
    title: 'Travel diary',
    purpose: 'Introduce a route and group footage by day.',
    tags: ['travel', 'vlog', '旅行', '日记'],
    ratio: '9:16',
    palette: 'ember',
    transition: 'dissolve',
    slots: [
      slot('typewriter', 'hook', 3, 'route'),
      slot('chapter', 'setup', 4, 'day1'),
      slot('chapter', 'turn', 4, 'day2'),
      slot('quoteCard', 'payoff', 3, 'home'),
    ],
  },
  {
    id: 'presenter',
    posterSeconds: 2,
    style: { ...baseStyle, subtitle: 'boxed', motions: ['none'] },
    version: 1,
    kind: 'film',
    title: 'Tech presenter',
    purpose: 'Introduce a host, demonstrate a tip and recap.',
    tags: ['tutorial', 'speaker', '口播', '科技'],
    ratio: '9:16',
    palette: 'iris',
    transition: 'wipe',
    slots: [
      slot('kinetic', 'hook', 3, 'talk'),
      slot('lowerThird', 'a-roll', 4, 'host'),
      slot('typewriter', 'proof', 5, 'demo'),
      slot('endCard', 'cta', 3, 'recap'),
    ],
  },
  {
    id: 'flash',
    posterSeconds: 0.95,
    style: { ...baseStyle, title: 'headline', strength: 16, transitionSeconds: 0.12 },
    version: 1,
    kind: 'film',
    title: 'Photo flash',
    purpose: 'Cut a sequence of pictures to short, rhythmic text beats.',
    tags: ['photo', 'shorts', '快闪', '图文'],
    ratio: '9:16',
    palette: 'ember',
    transition: 'iris',
    slots: [
      slot('wordStack', 'hook', 1, 'flash1'),
      slot('wordStack', 'setup', 1, 'flash2'),
      slot('wordStack', 'turn', 1, 'flash3'),
      slot('kinetic', 'payoff', 2, 'flash4'),
      slot('endCard', 'cta', 2, 'flash5'),
    ],
  },
]

// Each scene supplies its own review criterion, including when used inside a film.
const scenes: Record<SceneKind, [string, Role, ScenePalette, string, string]> = {
  orbit: [
    'Orbit Launch',
    'hook',
    'ocean',
    'Reveal a product after an orbiting signal settles.',
    'Check the marker stops at the right edge and the supporting line clears the headline.',
  ],
  line: [
    'Line chart',
    'proof',
    'ocean',
    'Reveal a data trend over time.',
    'Check data order, readable labels and the last point.',
  ],
  bars: [
    'Bar chart',
    'proof',
    'ocean',
    'Compare nonnegative values.',
    'Check units, labels and relative lengths.',
  ],
  counter: [
    'Animated number',
    'payoff',
    'iris',
    'Count up to a measured result.',
    'Check the settled value, sign and unit.',
  ],
  kinetic: [
    'Animated title',
    'hook',
    'ember',
    'Introduce a title with a rising reveal.',
    'Check the title wraps inside the frame.',
  ],
  chapter: [
    'Chapter heading',
    'setup',
    'ember',
    'Mark a new chapter.',
    'Keep the chapter label shorter than the heading.',
  ],
  lowerThird: [
    'Lower third',
    'a-roll',
    'ocean',
    'Identify a presenter on footage.',
    'Leave space above captions and below the subject.',
  ],
  typewriter: [
    'Typewriter',
    'setup',
    'ocean',
    'Type a question or short note.',
    'Hold the completed text long enough to read.',
  ],
  wordStack: [
    'Stacked type',
    'hook',
    'iris',
    'Emphasize a short line in two beats.',
    'Keep each line short and check vertical spacing.',
  ],
  comparison: [
    'Comparison',
    'turn',
    'ember',
    'Contrast two short statements.',
    'Check both sides fit and keep the same reading order.',
  ],
  endCard: [
    'End card',
    'cta',
    'iris',
    'Close with a call to action.',
    'Hold the final message before the cut.',
  ],
  quoteCard: [
    'Quotation',
    'payoff',
    'ember',
    'Highlight a quote with attribution.',
    'Check the full quote and attribution are visible.',
  ],
}
export const VIDEO_TEMPLATES: readonly VideoTemplate[] = [
  ...films,
  ...SCENE_KINDS.map((kind): VideoTemplate => {
    const [title, role, palette, purpose] = scenes[kind]
    return {
      id: kind,
      version: 1,
      kind: 'scene',
      posterSeconds: sceneTiming(kind).posterSeconds,
      title,
      purpose,
      ratio: '16:9',
      tags: [role, kind, sceneSource(kind).name],
      palette,
      transition: 'none',
      slots: [slot(kind, role, kind === 'orbit' ? 6 : 4)],
    }
  }),
]
export function templateName(item: VideoTemplate, locale: TemplateLocale) {
  const labels = locale === 'zh-CN' ? labelsZh : labelsEn
  return item.kind === 'film' ? labels.filmNames[item.id] : labels[item.id]
}

export function matchesTemplate(item: VideoTemplate, query: string) {
  const terms = [
    item.id,
    item.title,
    item.purpose,
    templateName(item, 'en'),
    templateName(item, 'zh-CN'),
    ...item.tags,
  ]
  for (const slot of item.slots) {
    const source = sceneSource(slot.kind)
    terms.push(
      slot.kind,
      scenes[slot.kind][0],
      labelsEn[slot.kind],
      labelsZh[slot.kind],
      slot.role,
      source.name,
      source.id,
    )
  }
  const text = terms.join(' ').toLowerCase()
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}
export const findTemplate = (id: unknown) => VIDEO_TEMPLATES.find((item) => item.id === id)
export const reviewFocus = (kind: SceneKind) => scenes[kind][4]
export const templateSeconds = (item: VideoTemplate) =>
  item.slots.reduce((total, s) => total + s.seconds, 0)
export function sceneDefault(
  kind: SceneKind,
  locale: TemplateLocale,
  sample: Sample = kind,
): VideoScene {
  const [title, subtitle = ''] = (locale === 'zh-CN' ? zh : en)[sample]
  const palette = scenes[kind][2]
  if (kind === 'bars' || kind === 'line') {
    const values = kind === 'bars' ? [18, 36, 52, 78] : [32, 54, 46, 65, 78, 96]
    const rows = values.map((value, i) => ({
      label:
        sample === 'markets'
          ? String.fromCharCode(65 + i)
          : (kind === 'line' ? 'M' : 'Q') + (i + 1),
      value,
    }))
    return { kind, title, palette, rows }
  }
  if (kind === 'counter')
    return {
      kind,
      title,
      palette,
      value: sample === 'distance' ? 149.6 : sample === 'increase' ? 28 : 86,
      unit: subtitle || '%',
    }
  return { kind, title, palette, subtitle }
}
export function slotScene(item: VideoTemplate, index: number, locale: TemplateLocale) {
  const { kind, sample } = item.slots[index]
  return { ...sceneDefault(kind, locale, sample), palette: item.palette }
}
