import { activeTransitions, transitionSources } from './transitions'
import { end } from './timing'
import { VIDEO_FPS, isSound, videoLength, videoSize, type VideoProject } from '../video'
import { object, onlyKeys } from './template-input'

export const EXPORT_SIZES = [720, 1080, 1440, 2160] as const
export type ExportResolution = (typeof EXPORT_SIZES)[number]
export type ExportQuality = 'standard' | 'high'
export type VideoExport = { resolution: ExportResolution } & (
  | {
      format: 'mp4' | 'webm'
      fps: VideoProject['fps']
      quality: ExportQuality
      bitrate?: number
      from: number
      to: number
    }
  | { format: 'png'; frame: number; transparent: boolean }
)

export function exportDimensions(project: VideoProject, resolution: ExportResolution) {
  const { width, height } = videoSize(project.ratio)
  const scale = resolution / 1080
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale }
}

const integer = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value)

/** The destination is chosen by the native dialog. Only validated encoder settings cross IPC. */
export function exportSettings(doc: VideoProject, value: unknown): VideoExport {
  const length = videoLength(doc)
  if (!length) throw new Error('Empty video')
  if (value === 'high' || value === 'standard')
    return { format: 'mp4', resolution: 1080, fps: doc.fps, quality: value, from: 0, to: length }
  if (!object(value)) throw new Error('Invalid export options')
  const resolution = EXPORT_SIZES.find((n) => n === value.resolution)
  if (!resolution) throw new Error('Invalid export resolution')
  const { format, frame, transparent, quality, from, to, bitrate } = value
  if (format === 'png') {
    if (
      !onlyKeys(value, 'format', 'frame', 'resolution', 'transparent') ||
      !integer(frame) ||
      frame < 0 ||
      frame >= length ||
      typeof transparent !== 'boolean'
    )
      throw new Error('Invalid still frame')
    return { format, resolution, frame, transparent }
  }
  const fps = VIDEO_FPS.find((n) => n === value.fps)
  if (
    !onlyKeys(value, 'format', 'resolution', 'fps', 'quality', 'bitrate', 'from', 'to') ||
    (format !== 'mp4' && format !== 'webm') ||
    !fps ||
    (quality !== 'standard' && quality !== 'high') ||
    !integer(from) ||
    !integer(to) ||
    from < 0 ||
    to <= from ||
    to > length ||
    (bitrate !== undefined && (!integer(bitrate) || bitrate < 100 || bitrate > 200000))
  )
    throw new Error('Invalid video export')
  return { format, resolution, fps, quality, from, to, ...(bitrate !== undefined && { bitrate }) }
}

/** A range can start in a transition that uses the preceding shot. */
export function exportClips(doc: VideoProject, settings: VideoExport) {
  const still = settings.format === 'png'
  const start = still ? settings.frame : settings.from
  const finish = still ? start + 1 : settings.to
  const active = doc.clips.filter(
    (c) =>
      !doc.hidden?.includes(c.track) &&
      (!still || !isSound(c.track)) &&
      c.start < finish &&
      end(c) > start,
  )
  for (const { transition } of activeTransitions(transitionSources(doc), doc.clips, start))
    active.push(transition.previous)
  return active
}

export function targetBitrate(settings: Extract<VideoExport, { fps: number }>) {
  if (settings.bitrate) return settings.bitrate
  const base = { 720: 5000, 1080: 8500, 1440: 16500, 2160: 38000 }[settings.resolution]
  return Math.round(base * (settings.quality === 'high' ? 1.75 : 1) * (settings.fps > 30 ? 1.5 : 1))
}
