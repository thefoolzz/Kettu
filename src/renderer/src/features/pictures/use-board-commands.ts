import { useEffect, useEffectEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ImageModel } from '@shared/generated-image'
import { PICTURE_EDGE, PICTURE_PIXELS } from '@shared/artifact-pictures'
import type { ViewerRequest } from '@renderer/stores/viewer'
import type { ViewerItem } from '../session/media/viewer-items'
import { toast } from '@renderer/components/ui/toast'
import { errorMessage } from '@renderer/lib/host'
import type { Drawing } from './pixels'
import type { Expansion } from './picture-geometry'
import { estimate, pricedEdit } from './picture-pricing'
import { usePictureGeneration } from './use-picture-generation'

export function useBoardCommands({
  sessionId,
  id,
  targets,
  reference,
  references,
  drawings,
  models,
}: {
  sessionId: string | null
  id: string
  targets: ViewerItem[]
  reference?: ViewerItem
  references: ViewerRequest['references']
  drawings?: Map<string, Drawing>
  models: ImageModel[]
}) {
  const { t } = useTranslation('artifacts')
  const [busy, setBusy] = useState(false)
  const { requestGeneration, confirmation } = usePictureGeneration(sessionId, targets)
  const draftInChat = async (
    prompt?: string,
    options: {
      expand?: Expansion
      marked?: boolean
      combine?: boolean
      exactSize?: string
      matchFirst?: boolean
    } = {},
  ) => {
    if (!sessionId || !targets.length || busy) return false
    setBusy(true)
    try {
      const { focusPictureChat } = await import('./picture-actions')
      const guide = options.matchFirst ? { ...targets[0]!, role: 'style' as const } : undefined
      return !!(await focusPictureChat(
        sessionId,
        id,
        guide ? targets.slice(1) : targets,
        guide ?? reference,
        options.marked ? drawings : undefined,
        prompt,
        options.expand,
        options.combine,
        guide ? [guide] : references,
        options.exactSize,
      ))
    } catch (error) {
      toast(errorMessage(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  const transparent = pricedEdit(models, undefined, true)
  const removeBackground = {
    label: transparent
      ? t('pictures.removeBackground') + ' · ' + estimate(transparent, targets.length)
      : t('pictures.removeInChat'),
    onSelect: () => {
      const prompt = t('pictures.removeBackgroundPrompt')
      if (transparent)
        requestGeneration({ model: transparent, prompt, options: { transparent: true } })
      else void draftInChat(prompt)
    },
  }
  const pick = targets.length === 1 ? targets[0] : undefined
  const [pixels, setPixels] = useState<{ key: string; width: number; height: number }>()
  const pixelKey = pick?.source.kind === 'picture' ? pick.source.hash : undefined
  const measure = useEffectEvent(async () => {
    if (!pick || !pixelKey || !sessionId) return
    const { readItem } = await import('./picture-actions')
    const file = await readItem({ sessionId, projectPath: null }, pick)
    const bytes = await file.slice(0, 24).arrayBuffer()
    const info = new DataView(bytes)
    return { key: pixelKey, width: info.getUint32(16), height: info.getUint32(20) }
  })
  const larger = models.some(
    (m) => m.capabilities.edits && m.capabilities.sizes.some((s) => s !== 'auto'),
  )
  useEffect(() => {
    if (!larger || !pixelKey) return
    let alive = true
    void measure().then(
      (value) => {
        if (alive) setPixels(value)
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [pixelKey, larger])
  const upscaleItems = ([2, 4] as const).flatMap((factor) => {
    if (!pixels || pixels.key !== pixelKey) return []
    const w = pixels.width * factor,
      h = pixels.height * factor
    const exactSize = w + 'x' + h
    if (
      w > PICTURE_EDGE ||
      h > PICTURE_EDGE ||
      w * h > PICTURE_PIXELS ||
      !models.some(
        (m) =>
          m.capabilities.edits &&
          m.capabilities.formats.includes('png') &&
          m.capabilities.sizes.includes(exactSize),
      )
    )
      return []
    const paid = pricedEdit(models, exactSize)
    const scale = factor + '×'
    return (['faithful', 'creative'] as const).map((style) => ({
      description: w + ' × ' + h + (paid ? ' · ' + estimate(paid) : ' · ' + t('pictures.toChat')),
      label: t('pictures.upscaleChoice', {
        scale,
        style: t(`pictures.upscaleStyle.${style}`),
      }),
      onSelect: () => {
        const prompt = t('pictures.upscalePrompt', {
          scale,
          style: t(`pictures.upscaleStyle.${style}`),
          instruction: t(`pictures.upscaleInstruction.${style}`),
        })
        if (paid) requestGeneration({ model: paid, prompt, options: { exactSize } })
        else void draftInChat(prompt, { exactSize })
      },
    }))
  })
  function expand(plan: Expansion, ratio: string, paid: ImageModel | undefined, close: () => void) {
    const prompt = t(targets.length === 1 ? 'pictures.expandPrompt' : 'pictures.expandManyPrompt', {
      ratio,
    })
    if (!paid) return draftInChat(prompt, { expand: plan })
    requestGeneration({ model: paid, prompt, options: { expand: plan }, afterSubmit: close })
    return Promise.resolve(false)
  }
  return { draftInChat, confirmation, removeBackground, upscaleItems, expand }
}
