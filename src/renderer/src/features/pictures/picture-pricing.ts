import { defaultImageModel, type ImageModel } from '@shared/generated-image'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import { modelMoney } from '@renderer/lib/model-money'
import { i18n } from '@renderer/lib/i18n'

export function pricedEdit(models: ImageModel[], size?: string, transparent = false) {
  const available = models.filter(
    ({ capabilities, priceMicroCny }) =>
      priceMicroCny !== undefined &&
      capabilities.edits &&
      capabilities.formats.includes('png') &&
      (!size || capabilities.sizes.includes(size)) &&
      (!transparent || capabilities.backgrounds.includes('transparent')),
  )
  return defaultImageModel(available) ?? available[0]
}

export function estimate(model?: ImageModel, count = 1) {
  return model?.priceMicroCny === undefined
    ? i18n.t('artifacts:studio.unknown')
    : '≈ ' + modelMoney(model.priceMicroCny * count)
}
export function charge(amount?: number) {
  return amount === undefined ? '' : modelMoney(Math.round(amount * MICRO_CNY_PER_YUAN))
}
