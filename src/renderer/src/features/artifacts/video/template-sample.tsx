import { useMemo } from 'react'
import { resourceScene, type templateLayout } from '@shared/video/catalog'
import { sceneFrame } from '@shared/video/scenes'
import { templateSeconds, type TemplateLocale } from '@shared/video/template-catalog'
import { SceneArtwork } from './scene-artwork'
import { VisualFrame } from './visual-frame'

export function TemplateSample({
  item,
  locale,
  elapsed = null,
}: {
  item: ReturnType<typeof templateLayout>
  locale: TemplateLocale
  elapsed?: number | null
}) {
  const { fps, slots, resource } = item
  const length = Math.round(templateSeconds(item) * fps)
  let frame =
    elapsed === null
      ? Math.min(Math.round(item.posterSeconds * fps), length - 1)
      : Math.floor(elapsed * fps) % length
  let index = 0
  let duration = Math.round(slots[index].seconds * fps)
  while (index < slots.length - 1 && frame >= duration) {
    frame -= duration
    index++
    duration = Math.round(slots[index].seconds * fps)
  }
  const scene = useMemo(() => resourceScene(resource, index, locale), [resource, index, locale])
  const visual = resource.params.slots?.[index]?.visual
  return (
    <VisualFrame clip={{ duration, ...visual }} frame={frame} fps={fps}>
      <SceneArtwork scene={scene} {...sceneFrame({ scene, duration }, frame, fps)} />
    </VisualFrame>
  )
}
