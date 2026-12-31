import type { VideoClip } from '@shared/video'
import type { SoundId } from '@shared/video/audio-catalog'
import peaks from './audio-peaks.json'

const waves = new Map<SoundId, number[]>()
export function soundPeaks(id: SoundId) {
  const cached = waves.get(id)
  if (cached) return cached
  const data = Array.from(atob(peaks[id]), (c) => c.charCodeAt(0))
  waves.set(id, data)
  return data
}
export function clipPeaks(clip: VideoClip, imported: Record<string, number[]>) {
  return clip.sound ? soundPeaks(clip.sound) : clip.asset ? imported[clip.asset] : undefined
}
