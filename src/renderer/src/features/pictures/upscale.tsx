import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { i18n } from '@renderer/lib/i18n'
import { PictureRange, PictureRow } from './picture-controls'
import { checkSize, fitsPicture } from './pixels'
import Enhancer from './upscale-worker?worker'

async function resize(image: HTMLImageElement, factor: number, strength: number) {
  checkSize(image.naturalWidth * factor, image.naturalHeight * factor)
  const worker = new Enhancer()
  try {
    const bitmap = await createImageBitmap(image)
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const fail = () => reject(new Error(i18n.t('session:media.pictureUnread')))
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<ArrayBuffer | 'tooBig' | 'failed'>) => {
        if (data === 'tooBig') reject(new Error(i18n.t('artifacts:pictures.tooBig')))
        else if (data === 'failed') fail()
        else resolve(data)
      }
      worker.postMessage({ image: bitmap, factor, strength }, [bitmap])
    })
  } finally {
    worker.terminate()
  }
}

export function Upscale({
  image,
  disabled,
  preview,
}: {
  image: HTMLImageElement
  disabled: boolean
  preview: (load: () => Promise<ArrayBuffer>, label: string) => void
}) {
  const { t } = useTranslation('artifacts')
  const [scale, setScale] = useState('2')
  const [strength, setStrength] = useState(30)
  const { naturalWidth: width, naturalHeight: height } = image
  const fits = (n: number) => fitsPicture(width * n, height * n)
  if (!fits(2))
    return (
      <p role="status" className="px-1 text-small text-secondary">
        {t('pictures.scaleLimit')}
      </p>
    )
  const factor = scale === '4' && fits(4) ? 4 : 2
  const dimensions = t('pictures.scaleHint', { width: width * factor, height: height * factor })
  return (
    <>
      <PictureRow className="gap-x-5 px-1">
        <SegmentedControl
          size="small"
          aria-label={t('pictures.localScale')}
          value={String(factor)}
          onChange={setScale}
          segments={[2, 4].map((n) => ({
            value: String(n),
            label: n + '×',
            disabled: disabled || !fits(n),
          }))}
        />
        <PictureRange
          label={t('pictures.sharpen')}
          min={0}
          max={100}
          value={strength}
          disabled={disabled}
          onChange={setStrength}
        />
      </PictureRow>
      <PictureRow className="picture-panel__footer justify-end">
        <span className="mr-auto truncate px-1 text-meta text-secondary tabular" aria-live="polite">
          {dimensions}
        </span>
        <Button
          size="sm"
          disabled={disabled}
          onClick={() => preview(() => resize(image, factor, strength), dimensions)}
        >
          {t('pictures.enhance')}
        </Button>
      </PictureRow>
    </>
  )
}
