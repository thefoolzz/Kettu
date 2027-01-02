import { addSound } from '@shared/video/audio'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { bundledSound, resourceRef, type SoundResource } from '@shared/video/catalog'
import { toast } from '@renderer/components/ui/toast'
import { useWorkspace } from './context'
import { useResources } from './state/resources'

export function useAudio() {
  const { id, doc, apply, catalog, rememberSources } = useWorkspace()
  const resources = useResources('audio')
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [pending, setPending] = useState(false)
  async function insert(item: SoundResource, frame?: number, clip?: string) {
    if (pending) return
    const bundled = bundledSound(item)
    try {
      if (!bundled) setPending(true)
      const source = bundled ? undefined : await window.kettu.video?.attach(id, resourceRef(item))
      const next = addSound(
        doc,
        { op: 'sound', sound: item.id, version: item.version, frame, clip },
        catalog,
        source?.key,
      )
      if (typeof next === 'string') throw new Error(next)
      if (!apply(next, clip ?? next.clips.at(-1)?.id)) return
      const asset = source && next.assets.find((a) => a.key === source.key)
      if (asset && source) rememberSources({ [asset.id]: source.url })
      resources.remember(item)
    } catch {
      toast(t('audioMissing'), undefined, { tone: 'warning' })
    } finally {
      if (!bundled) setPending(false)
    }
  }
  return { resources, insert, pending }
}
