import { SOUNDS } from './audio-catalog'
import {
  VIDEO_TEMPLATES,
  findTemplate,
  matchesTemplate,
  slotArtwork,
  templateName,
} from './template-catalog'
import { ANIMATIONS, PHASES, EFFECT_GROUPS, FILTER_IDS, FILTERS } from './visual-catalog'
import { TRANSITION_GROUPS } from './transition-catalog'
import { videoLabels } from './resource-labels'
import { motionFamily } from './scenes'
import type { VideoResource } from './catalog'
import { video as enUi } from '../locales/en/artifacts.json'
import { video as zhUi } from '../locales/zh-CN/artifacts.json'

const en = videoLabels('en')
const zh = videoLabels('zh-CN')

// Seed data for the administrator's import and standalone editing with cloud services off.
export function bundledResources(): VideoResource[] {
  const rows: VideoResource[] = []
  const info = (id: string, name: string, nameZh: string, category: string) => ({
    id,
    version: 1,
    name,
    nameZh,
    category,
    rank: rows.length + 1,
    collection: 'standard' as const,
    tags: [],
    premium: false,
    files: {},
    rights: '',
  })
  for (const base of VIDEO_TEMPLATES) {
    const motion = motionFamily(base.slots[0].layout)
    rows.push({
      ...info(
        base.id,
        templateName(base, 'en'),
        templateName(base, 'zh-CN'),
        base.kind === 'film' ? base.group : base.slots[0].role,
      ),
      kind: base.kind,
      tags: base.tags,
      ...(motion && { collection: 'new' }),
      params: {
        id: base.id,
        version: base.version,
        palette: base.palette,
        ...(motion && { slots: base.slots.map(slotArtwork) }),
      },
    })
  }
  for (const [group, ids] of Object.entries(EFFECT_GROUPS))
    for (const id of ids)
      rows.push({
        ...info(id, en.effects[id], zh.effects[id], group),
        kind: 'effect',
        params: { kind: id, strength: 50 },
      })
  for (const phase of PHASES)
    for (const kind of ANIMATIONS[phase])
      rows.push({
        ...info(phase + '-' + kind, en.animations[kind], zh.animations[kind], phase),
        kind: 'animation',
        params: { phase, animation: { kind } },
      })
  for (const id of FILTER_IDS)
    rows.push({
      ...info(id, en.filters[id], zh.filters[id], 'filter'),
      kind: 'filter',
      params: FILTERS[id],
    })
  for (const [group, ids] of Object.entries(TRANSITION_GROUPS))
    for (const id of ids)
      rows.push({
        ...info(id, en.cuts[id], zh.cuts[id], group),
        kind: 'transition',
        params: { transition: id },
      })
  for (const sound of SOUNDS)
    rows.push({
      ...info(sound.id, en.sounds[sound.id], zh.sounds[sound.id], sound.genre),
      rights: 'Kettu',
      kind: sound.track,
      params: { seconds: sound.seconds, ...('bpm' in sound && { bpm: sound.bpm }) },
    })
  return rows
}

export function categoryName(kind: VideoResource['kind'], category: string, locale: string) {
  const ui = locale.startsWith('zh') ? zhUi : enUi
  const names: Partial<Record<VideoResource['kind'], Record<string, string>>> = {
    film: videoLabels(locale).filmGroups,
    scene: ui.templateRoles,
    animation: ui.fxPhase,
    effect: ui.fxGroups,
    transition: ui.cutGroups,
    music: ui.soundGroups,
    sfx: ui.soundGroups,
    filter: { filter: ui.filtersLibrary },
  }
  const labels = names[kind]
  return labels && Object.hasOwn(labels, category) ? labels[category] : category
}

export function matchesResource(item: VideoResource, query: string) {
  if (!query.trim()) return true
  if (item.kind === 'film' || item.kind === 'scene') {
    const template = findTemplate(item.params.id)
    if (template && matchesTemplate(template, query, item.params.slots)) return true
  }
  const terms = [
    item.name,
    item.nameZh,
    item.id,
    item.category,
    item.collection,
    ...item.tags,
    categoryName(item.kind, item.category, 'zh-CN'),
    categoryName(item.kind, item.category, 'en'),
  ]
  if (item.kind === 'music' || item.kind === 'sfx')
    terms.push(item.params.mood ?? '', String(item.params.bpm ?? ''))
  const full = terms.join(' ').toLowerCase()
  return query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => full.includes(word))
}
