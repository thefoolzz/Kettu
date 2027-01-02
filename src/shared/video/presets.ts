import { isSound, isText, type VideoProject, type VideoClip } from '../video'

const titles = {
  promoTitle: {
    face: 'sans',
    ink: 'light',
    size: 112,
    stroke: 2,
    background: false,
    enter: { kind: 'zoom' },
    exit: { kind: 'fade' },
  },
  techTitle: {
    face: 'mono',
    ink: 'mint',
    size: 82,
    stroke: 0,
    background: false,
    reveal: 'type',
    enter: { kind: 'focus' },
  },
  chapterTitle: {
    face: 'serif',
    ink: 'light',
    size: 84,
    stroke: 0,
    background: false,
    enter: { kind: 'rise' },
    exit: { kind: 'sink' },
  },
  nameplate: {
    face: 'sans',
    ink: 'light',
    size: 54,
    background: true,
    badge: true,
    align: 'left',
    y: 28,
    enter: { kind: 'slide' },
  },
  callout: {
    face: 'sans',
    ink: 'gold',
    background: true,
    badge: true,
    size: 48,
    enter: { kind: 'pop' },
  },
  statistic: { face: 'mono', ink: 'mint', size: 108, background: false, reveal: 'count' },
  keyboard: { face: 'mono', ink: 'light', size: 66, background: true, reveal: 'type' },
  keywords: {
    face: 'sans',
    ink: 'light',
    accent: 'orange',
    stroke: 4,
    background: false,
    reveal: 'punch',
  },
  filmLine: {
    face: 'serif',
    ink: 'light',
    size: 48,
    stroke: 2,
    background: false,
    enter: { kind: 'fade', frames: 5 },
    exit: { kind: 'fade', frames: 5 },
  },
  signOff: {
    face: 'serif',
    ink: 'gold',
    size: 80,
    stroke: 0,
    background: false,
    enter: { kind: 'focus' },
    exit: { kind: 'shrink' },
  },
  singAlong: {
    face: 'sans',
    ink: 'light',
    accent: 'mint',
    stroke: 3,
    size: 58,
    background: true,
    reveal: 'karaoke',
  },
  clean: { face: 'sans', ink: 'light', stroke: 0, background: false },
  amber: { face: 'sans', ink: 'gold', stroke: 2, background: false },
  editorial: { face: 'serif', ink: 'light', stroke: 0, background: false },
  mono: { face: 'mono', ink: 'gold', stroke: 0, background: true },
  boxed: { face: 'sans', ink: 'light', stroke: 0, background: true },
  outline: { face: 'sans', ink: 'light', stroke: 5, background: false },
  headline: { face: 'sans', ink: 'orange', size: 96, stroke: 2, background: false },
  quiet: { face: 'serif', ink: 'light', size: 38, stroke: 0, background: false },
} as const
const motions = {
  push: 'push',
  pull: 'pull',
  rise: 'rise',
  pan: 'pan',
  fade: 'fade',
  still: 'none',
} as const
const cuts = {
  wipe: 'wipe',
  slide: 'slide',
  dissolve: 'dissolve',
  iris: 'iris',
  cut: 'none',
} as const
const palettes = { ocean: 'ocean', ember: 'ember', violet: 'iris' } as const
export const STYLE_GROUPS = {
  templateText: titles,
  templateMotion: motions,
  templateCut: cuts,
  templatePalette: palettes,
}
export const TEXT_PRESETS = Object.keys(titles) as TextPreset[]
export type TextPreset = keyof typeof titles
export type StyleId = TextPreset | keyof typeof motions | keyof typeof cuts | keyof typeof palettes
export function presetFields(c: VideoClip, id: string): Partial<VideoClip> | undefined {
  if (Object.hasOwn(titles, id) && isText(c.track)) {
    const style = titles[id as TextPreset]
    return {
      reveal: 'none',
      badge: false,
      enter: undefined,
      exit: undefined,
      motionWindow: undefined,
      ...style,
    }
  }
  if (Object.hasOwn(motions, id) && !isSound(c.track))
    return { motion: motions[id as keyof typeof motions], strength: 12, motionWindow: undefined }
  if (Object.hasOwn(cuts, id) && c.track === 'main')
    return { transition: cuts[id as keyof typeof cuts] }
  if (Object.hasOwn(palettes, id) && c.scene)
    return { scene: { ...c.scene, palette: palettes[id as keyof typeof palettes] } }
  return undefined
}
export function applyPreset(p: VideoProject, id: string, clip?: string): VideoProject | string {
  const clips = p.clips.map((c) => {
    if (clip && c.id !== clip) return c
    const fields = presetFields(c, id)
    return fields ? { ...c, ...fields } : c
  })
  return clips.some((c, i) => c !== p.clips[i])
    ? { ...p, clips }
    : 'No applicable clips for this style.'
}
