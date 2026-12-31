import { isSound, isText, type VideoProject, type VideoClip } from '../video'

const titles = {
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
export type TextPreset = keyof typeof titles
export type StyleId = TextPreset | keyof typeof motions | keyof typeof cuts | keyof typeof palettes
export function presetFields(c: VideoClip, id: string): Partial<VideoClip> | undefined {
  if (Object.hasOwn(titles, id) && isText(c.track)) return titles[id as keyof typeof titles]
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
