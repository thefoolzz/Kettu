import { addSound } from '@shared/video/audio'
import type { SoundId } from '@shared/video/audio-catalog'
import { useWorkspace } from './context'
import { useResources } from './state/resources'

export function useAudio() {
  const { doc, apply } = useWorkspace()
  const resources = useResources('audio')
  const insert = (sound: SoundId, frame?: number, clip?: string) => {
    const next = addSound(doc, { op: 'sound', sound, frame, clip })
    if (typeof next === 'string') return
    if (apply(next, clip ?? next.clips.at(-1)?.id)) resources.remember(sound)
  }
  return { resources, insert }
}
