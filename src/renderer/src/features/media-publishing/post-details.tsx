import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaCopy, MediaPreview } from '@shared/media-publishing'

export function PostDetails({ target, copy }: { target: MediaPreview; copy?: MediaCopy }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const [open, setOpen] = useState(false)
  const { title, imageCount, cover } = target
  return (
    <div className="flex min-w-0 flex-col gap-1 text-small">
      <bdi className="wrap-anywhere font-medium text-foreground">{title}</bdi>
      <span className="text-muted-foreground tabular-nums">
        {imageCount === 1 ? t('singleImage') : t('imageCount', { amount: imageCount })} ·{' '}
        {t(`cover.${cover}`)}
      </span>
      {target.sourceChanged && <span className="text-(--warning)">{t('sourceChanged')}</span>}
      {target.checkPrevious && <span className="text-(--warning)">{t('checkPrevious')}</span>}
      {copy && (copy.summary || copy.parts.length > 0) && (
        <details className="min-w-0" onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="focus-ring w-fit cursor-pointer rounded-sm text-(--control-on) hover:underline">
            {t('finalCopy')}
          </summary>
          {open && (
            <div className="mt-1.5 flex flex-col gap-2 rounded-md bg-muted p-2 break-words whitespace-pre-wrap select-text">
              {copy.summary && <span>{t('digest', { summary: copy.summary })}</span>}
              {copy.parts.map((part, i) => (
                <bdi key={i} className="wrap-anywhere">
                  {typeof part === 'number' ? t('inlineImage', { number: part }) : part}
                </bdi>
              ))}
            </div>
          )}
        </details>
      )}
    </div>
  )
}
