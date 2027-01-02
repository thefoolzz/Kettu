import {
  emptyVideo,
  isSound,
  isText,
  videoProblem,
  type VideoClip,
  type VideoProject,
} from '../video'
import { insertClip, mainEnd, patch, replaceAsset, resizeShot, shots, uid } from './operations'
import { cutSounds, addSound } from './audio'
import {
  bundledSound,
  catalogSound,
  catalogTemplate,
  templatePreset,
  type TemplateResource,
  type VideoResource,
} from './catalog'
import { shotCaptions, syncNarration, alignCaptions } from './captions'
import { end } from './timing'
import { presetFields } from './presets'
import { findTemplate, slotScene, type VideoTemplate } from './template-catalog'
import {
  object,
  templateInput,
  templateFrames,
  withSlotDefaults,
  type TemplateInput,
  type TemplateOperation,
} from './template-input'

function stamp(item: VideoTemplate, slot: number, instance?: string, resource?: TemplateResource) {
  return {
    id: item.id,
    version: item.version,
    slot,
    ...(instance && { instance }),
    ...(resource &&
      (resource.id !== item.id || resource.version !== item.version) && {
        resource: { id: resource.id, version: resource.version },
      }),
  }
}

/** Map the opening and ending beats to the existing cut. Never substitute sample copy for user content. */
function fit(
  p: VideoProject,
  item: VideoTemplate,
  input: TemplateInput,
  resource?: TemplateResource,
): VideoProject | string {
  const list = shots(p)
  if (!list.length || item.kind !== 'film' || input.slots !== undefined)
    return 'Fit requires a film and existing shots. Omit slots.'
  const { style } = item
  const firstClips = new Set(list.map((shot) => shot.first))
  const byShot = new Map(
    list.map((s, i) => [
      s.first.shot,
      Math.round((i * (item.slots.length - 1)) / Math.max(1, list.length - 1)),
    ]),
  )
  const palette = input.palette ?? item.palette
  const clips = p.clips.map((c) => {
    if (isSound(c.track)) return c
    const slot = byShot.get(c.shot) ?? 0
    const template = c.template ?? stamp(item, slot, undefined, resource)
    if (isText(c.track)) {
      const preset = c.track === 'subtitle' ? style.subtitle : style.title
      return { ...c, ...presetFields(c, preset), template }
    }
    if (c.track !== 'main' && !c.scene) return c
    const scene = c.scene ? { ...c.scene, palette } : undefined
    const effect =
      firstClips.has(c) && c.start > 0
        ? {
            transition: item.transition,
            transitionFrames: Math.max(
              1,
              Math.min(c.duration, Math.round(p.fps * item.style.transitionSeconds)),
            ),
          }
        : {}
    const movement =
      c.asset && c.track === 'main' && !c.keyframes?.length && !c.motionWindow
        ? { motion: style.motions[slot % style.motions.length], strength: style.strength }
        : {}
    return { ...c, template, ...effect, ...movement, ...(scene ? { scene } : {}) }
  })
  return { ...p, clips }
}

export interface TemplatePart {
  scene: VideoClip & { scene: NonNullable<VideoClip['scene']> }
  main?: VideoClip
}

/** Older films have only slot numbers. Accept a complete sequence around the selected shot. */
function legacyMembers(p: VideoProject, target: VideoClip, item: VideoTemplate) {
  if (item.kind === 'scene')
    return target.shot ? p.clips.filter((c) => c.shot === target.shot) : [target]
  const list = shots(p)
  const start = list.findIndex((s) => s.first.shot === target.shot) - target.template!.slot
  if (start < 0) return []
  const sequence = list.slice(start, start + item.slots.length)
  if (sequence.some((s, i) => s.pieces > 1 || s.first.template?.slot !== i)) return []
  const ids = new Set(sequence.map((s) => s.first.shot))
  return p.clips.filter((c) => ids.has(c.shot))
}

/** Never guess which copy or which half of a split scene a group edit should change. */
export function templateParts(p: VideoProject, target: VideoClip): TemplatePart[] | null {
  const tag = target.template
  const item = findTemplate(tag?.id)
  if (!tag || !item || tag.version !== item.version) return null
  const candidates = tag.instance ? p.clips : legacyMembers(p, target, item)
  const members = candidates.filter(
    (c) =>
      c.template?.id === tag.id &&
      c.template.version === tag.version &&
      c.template.instance === tag.instance &&
      (c.track === 'main' || c.scene),
  )
  const result: TemplatePart[] = []
  for (const [index, slot] of item.slots.entries()) {
    const layers = members.filter((c) => c.template!.slot === index)
    const scenes = layers.filter((c): c is TemplatePart['scene'] => !!c.scene)
    const mains = layers.filter((c) => c.track === 'main')
    const main = mains[0]
    const scene = scenes[0]
    if (
      scenes.length !== 1 ||
      scene.scene.kind !== slot.kind ||
      mains.length > 1 ||
      (item.kind === 'film' && !main) ||
      (main && main.shot !== scene.shot)
    )
      return null
    result.push({ scene, main })
  }
  return result.some(({ main, scene }) => main?.id === target.id || scene.id === target.id)
    ? result
    : null
}

/** A media slot has separate script and graphics layers. Only link an unambiguous pair. */
export function pairedTemplateClip(project: VideoProject, clip: VideoClip) {
  if (!clip.template || !clip.shot || (clip.track === 'main' ? clip.scene : !clip.scene)) return
  const part = templateParts(project, clip)?.[clip.template.slot]
  return clip.track === 'main' ? part?.scene : part?.main
}

function customize(
  p: VideoProject,
  clip: string,
  item: VideoTemplate,
  input: TemplateInput,
  catalog?: VideoResource[],
): VideoProject | string {
  const target = p.clips.find((c) => c.id === clip)
  const parts = target?.template?.id === input.id && templateParts(p, target)
  if (!parts)
    return 'Choose a clip in an intact matching template. For a single scene use op scene.'
  const frames = templateFrames(
    item,
    input,
    p.fps,
    parts.map(({ main, scene }) => main ?? scene),
    p.assets,
  )
  if (!frames) return 'Choose durations that fit the fixed shots and available footage.'
  let next = p
  for (const [i, { scene, main }] of parts.entries()) {
    const params = { ...input.slots?.[i] }
    if (input.totalSeconds !== undefined || (params.asset && main && main.duration > frames[i]))
      params.seconds = frames[i] / p.fps
    if (!input.palette && !Object.keys(params).length) continue
    const original = scene.scene
    const resolved = withSlotDefaults(
      input.palette ? { ...original, palette: input.palette } : original,
      params,
    )
    if (!resolved) return 'Invalid fields for slot ' + i + ' (' + original.kind + ').'
    const { seconds, narration, prompt, asset, visual } = resolved
    if (visual) next = patch(next, (main ?? scene).id, visual)
    if (asset && !main) return 'A standalone overlay has no background shot.'
    if (seconds !== undefined || narration !== undefined || prompt !== undefined) {
      if (!main) return 'Only a main shot accepts timing or script changes.'
      const current = next.clips.find((c) => c.id === main.id)!
      if (seconds !== undefined) {
        const duration = Math.round(seconds * p.fps)
        if (duration < 1) return 'A template slot must last at least one frame.'
        next = resizeShot(next, current, duration)
      }
      if (
        (narration !== undefined && narration !== (current.narration ?? '')) ||
        (prompt !== undefined && prompt !== (current.prompt ?? ''))
      )
        next = patch(next, main.id, {
          ...(narration !== undefined && { narration }),
          ...(prompt !== undefined && { prompt }),
        })
    }
    if (main && asset && asset !== main.asset) {
      const media = p.assets.find((a) => a.id === asset && a.kind !== 'audio')
      if (!media) return 'Choose an existing image or video asset for slot ' + i + '.'
      const current = next.clips.find((c) => c.id === main.id)!
      if (media.frames && media.frames < current.duration)
        return 'Shorten slot ' + i + ' to fit the selected video or choose longer footage.'
      next = replaceAsset(next, current, media)
      if (main.id === scene.id) {
        next = addGraphics(next, current, resolved.scene)
        continue
      }
    }
    if (JSON.stringify(original) !== JSON.stringify(resolved.scene))
      next = patch(next, scene.id, { scene: resolved.scene })
  }
  if (item.kind !== 'film') return next
  const ids = parts.map(({ main }) => main!.id)
  return finishFilm(next, item, input, ids, catalog)
}

function finishFilm(
  doc: VideoProject,
  item: Extract<VideoTemplate, { kind: 'film' }>,
  input: TemplateInput,
  ids: string[],
  catalog?: VideoResource[],
): VideoProject | string {
  const mains = ids.map((id) => doc.clips.find((c) => c.id === id)!)
  const first = mains[0]
  const instance = first.template?.instance
  let next = doc
  if (input.captions) {
    for (const main of mains) {
      const prior = shotCaptions(next, main.shot!)
      if (!main.narration?.trim()) {
        if (input.slots?.[main.template!.slot]?.narration === '' && prior.length)
          next = syncNarration(next, main)
        continue
      }
      next = syncNarration(next, main)
      if (!prior.length) {
        const cue = next.clips.at(-1)!
        next = patch(next, cue.id, { ...presetFields(cue, item.style.subtitle) })
        const voice = next.clips.filter((c) => c.shot === main.shot && c.track === 'voice')
        if (voice.length) {
          const start = Math.min(...voice.map((c) => c.start))
          next = alignCaptions(next, { ...main, start }, Math.max(...voice.map(end)) - start)
        }
      }
    }
  }
  if (input.soundCuts) next = cutSounds(next, new Set(ids.slice(1)), catalog)
  if (input.music === undefined) return next
  if (!instance) return 'Use op sound to score a legacy template.'
  const beds = next.clips.filter((c) => c.track === 'music' && c.template?.instance === instance)
  if (beds.length > 1) return 'Use op sound to change an individual music clip after splitting.'
  const bed = beds[0]
  if (input.music === null)
    return bed ? { ...next, clips: next.clips.filter((c) => c !== bed) } : next
  if (bed?.sound === input.music) return next
  const start = Math.min(...mains.map((c) => c.start))
  const duration = Math.max(...mains.map(end)) - start
  const scored = addSound(
    next,
    { op: 'sound', sound: input.music, frame: start, clip: bed?.id },
    catalog,
  )
  if (typeof scored === 'string' || bed) return scored
  const music = scored.clips.at(-1)!
  return patch(scored, music.id, { duration, template: first.template, followEnd: false })
}

export function applyTemplate(
  p: VideoProject,
  op: TemplateOperation,
  instance = uid(),
  catalog?: VideoResource[],
): VideoProject | string {
  const resource = catalog && catalogTemplate(catalog, op.template.id, op.template.version)
  const saved =
    op.mode === 'customize' ? p.clips.find((c) => c.id === op.clip)?.template : undefined
  let input = op.template
  if (saved && [saved.id, saved.resource?.id].includes(input.id)) {
    // A saved instance can outlive a publication or a change of its underlying layout.
    input = { ...input, id: saved.id, version: saved.version }
  } else if (resource) {
    input = templatePreset(resource, input, op.mode)
    if (catalog && input.music && op.template.music === undefined) {
      const music = catalogSound(catalog, input.music)
      if (!music || !bundledSound(music)) delete input.music
    }
  } else if (catalog) return 'Unknown template id or version. Use list_video_templates.'
  const item = findTemplate(input.id)
  if (!item || (input.version !== undefined && item.version !== input.version))
    return 'Unknown template id or version. Use list_video_templates.'
  if (
    (item.kind !== 'film' || op.mode === 'fit') &&
    [input.music, input.captions, input.soundCuts, input.totalSeconds].some((v) => v !== undefined)
  )
    return 'Timing, music, soundCuts and captions require a film insert or customize.'
  if (op.mode === 'fit') return fit(p, item, input, resource)
  if ((input.slots?.length ?? 0) > item.slots.length) return 'Too many slots for this template.'
  if (op.mode === 'customize') return customize(p, op.clip, item, input, catalog)
  const frames = templateFrames(item, input, p.fps, undefined, p.assets)
  if (!frames) return 'Choose durations that fit the fixed shots and available footage.'
  const mainIds: string[] = []
  const single = 'clip' in op
  let start = mainEnd(p)
  if (!single) {
    if (op.after !== undefined) {
      const prev = shots(p).find((s) => s.first.shot === op.after)
      if (!prev) return 'Choose an existing shot id for after.'
      start = prev.end
    } else if (op.frame !== undefined) start = op.frame
    if (start > mainEnd(p) || shots(p).some((s) => s.start < start && start < s.end))
      return 'Insert on a shot boundary.'
  }
  let next = p
  for (const [i, slot] of item.slots.entries()) {
    const params = input.slots?.[i] ?? {}
    const defaults = slotScene(item, i, input.locale ?? 'en')
    const resolved = withSlotDefaults(
      { ...defaults, palette: input.palette ?? item.palette },
      params,
    )
    if (!resolved)
      return 'Invalid parameters for slot ' + i + ' (' + slot.kind + '). See get_video_template.'
    const { asset, seconds, narration, prompt, visual } = resolved
    const template = stamp(item, i, instance, resource)
    const scene = resolved.scene
    if (single) {
      if (
        item.kind !== 'scene' ||
        asset ||
        seconds !== undefined ||
        narration !== undefined ||
        prompt !== undefined
      )
        return 'Overlay and replace accept one scene without media, duration or script fields.'
      const target = p.clips.find((c) => c.id === op.clip)
      if (!target) return 'Unknown template target clip.'
      if (op.mode === 'replace') {
        if (!target.scene) return 'Replace requires a scene. Use overlay on footage.'
        return {
          ...p,
          clips: p.clips.map((c) =>
            c === target ? { ...c, ...visual, scene, template, trim: undefined } : c,
          ),
        }
      }
      if (target.track !== 'main') return 'Choose a main clip for the overlay.'
      const overlay: VideoClip = {
        id: instance + '-overlay',
        track: 'overlay',
        start: target.start,
        duration: target.duration,
        shot: target.shot,
        scene: overFootage(scene),
        template,
        ...visual,
      }
      return insertClip(p, overlay)
    }
    const duration = frames[i]
    if (duration < 1) return 'A template slot must last at least one frame.'
    if (asset && !p.assets.some((a) => a.id === asset && a.kind !== 'audio'))
      return 'Choose an existing image or video asset for slot ' + i + '.'
    // Stable keys let Remotion keep the media mounted as a preview's text and timing change.
    const shot = instance + '-' + i
    const main: VideoClip = {
      id: shot + '-main',
      track: 'main',
      start,
      duration,
      shot,
      template,
      ...(narration !== undefined && { narration }),
      ...(prompt !== undefined && { prompt }),
      ...(asset ? { asset } : { scene }),
    }
    mainIds.push(main.id)
    if (item.kind === 'film') {
      const { enter, exit, motions, strength } = item.style
      if (i === 0 && enter) main.enter = { kind: enter }
      if (i === item.slots.length - 1 && exit)
        main.exit = {
          kind: exit,
          frames: Math.max(1, Math.min(Math.floor(duration / 4), Math.round(p.fps * 0.35))),
        }
      if (asset && strength) {
        main.motion = motions[i % motions.length]
        main.strength = strength
      }
    }
    if (start > 0 && item.kind === 'film' && item.transition !== 'none') {
      main.transition = item.transition
      main.transitionFrames = Math.min(duration, Math.round(p.fps * item.style.transitionSeconds))
    }
    if (visual) Object.assign(main, visual)
    next = insertClip(next, main)
    if (asset) next = addGraphics(next, main, scene)
    start += duration
  }
  return item.kind === 'film' ? finishFilm(next, item, input, mainIds, catalog) : next
}

function addGraphics(doc: VideoProject, main: VideoClip, scene: NonNullable<VideoClip['scene']>) {
  const id = main.shot + '-overlay'
  return insertClip(doc, {
    id: id.length <= 80 && !doc.clips.some((c) => c.id === id) ? id : uid(),
    track: 'overlay',
    shot: main.shot,
    start: main.start,
    duration: main.duration,
    template: main.template,
    scene: overFootage(scene),
  })
}

function overFootage(scene: NonNullable<VideoClip['scene']>) {
  const layer = { ...scene }
  layer.backdrop ??= scene.kind === 'lowerThird' ? 'clear' : 'shade'
  // The user's media replaces the example still, including on subsequent backdrop edits.
  delete layer.photo
  delete layer.extraPhotos
  return layer
}

/** Creation accepts embedded assets only. The normal typed artifact draft verifies the files. */
export function createFromVideoTemplate(
  value: unknown,
  catalog?: VideoResource[],
): VideoProject | string {
  if (!object(value) || JSON.stringify(value).length > 64000)
    return 'Expected a video_template object up to 64000 characters.'
  const resource = catalog && catalogTemplate(catalog, value.id)
  const {
    assets = [],
    fps = 30,
    ratio = findTemplate(resource?.params.id ?? value.id)?.ratio,
    ...input
  } = value
  if (!templateInput(input)) return 'Check template id, version, locale, palette and slots.'
  if (!Array.isArray(assets) || assets.some((a) => !object(a) || 'key' in a || 'receipt' in a))
    return 'Use embedded media paths only.'
  const project = { ...emptyVideo(), assets, ratio, fps }
  const problem = videoProblem(project)
  if (problem) return problem
  const next = applyTemplate(
    project as VideoProject,
    { op: 'template', template: input },
    undefined,
    catalog,
  )
  return typeof next === 'string' ? next : (videoProblem(next) ?? next)
}
