import type { ImageModel } from '@shared/generated-image'
import type { PictureInput } from '@shared/picture-jobs'
import { i18n } from '@renderer/lib/i18n'
import { command, requestId, updateStudio } from '@renderer/stores/picture-jobs'
import type { ViewerItem } from '../session/media/viewer-items'
import { expansion, type Expansion } from './picture-geometry'
import type { Drawing } from './pixels'
import { annotations, expandedLayers, readItem } from './picture-actions'

export async function generatePicture(
  sessionId: string,
  targets: ViewerItem[],
  model: ImageModel,
  prompt: string,
  options: {
    expand?: Expansion
    exactSize?: string
    transparent?: boolean
    erase?: Drawing
  },
) {
  const inputs: PictureInput[] = []
  for (const item of targets) {
    const source = item.source
    if (source.kind !== 'picture' || source.readOnly)
      throw new Error(i18n.t('artifacts:studio.sizeError'))
    const { id, frame, version, hash } = source
    const input: PictureInput = { role: 'target', source: { id, frame, version, hash } }
    if (options.expand || options.erase) {
      const file = await readItem({ sessionId, projectPath: null }, item)
      if (options.expand) {
        const bitmap = await createImageBitmap(file)
        const { width, height } = bitmap
        bitmap.close()
        const box = expansion(width, height, options.expand)
        Object.assign(input, await expandedLayers(file, box, width, height))
      } else if (options.erase) {
        const layers: File[] = []
        await annotations(file, { ...options.erase, ink: [] }, layers, [], 1)
        if (layers.length !== 1) throw new Error(i18n.t('artifacts:pictures.emptyRegion'))
        input.mask = await layers[0]!.arrayBuffer()
      }
    }
    inputs.push(input)
  }
  const request = requestId()
  await command({
    op: 'start',
    sessionId,
    request,
    model: model.id,
    modelVersion: model.version,
    quality: model.capabilities.qualities[0]!,
    size: options.expand?.size ?? options.exactSize ?? model.capabilities.sizes[0]!,
    transparent: options.transparent,
    prompt,
    count: 1,
    inputs,
    combine: false,
  })
  updateStudio(sessionId, { follow: request, review: undefined })
}
