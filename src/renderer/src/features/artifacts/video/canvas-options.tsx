import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { ZoomInAreaIcon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { Switch } from '@renderer/components/ui/switch'
import { Choice, Field, NumberField } from './controls'
import type { CanvasView } from './use-canvas-view'
import type { PreviewMedia } from './use-preview-media'
import { useWorkspace } from './context'
import { VIDEO_FPS, type VideoProject } from '@shared/video'

export function CanvasOptions({
  view,
  media,
  fps,
  changeFps,
}: {
  view: CanvasView
  media: PreviewMedia
  fps: number
  changeFps: (fps: VideoProject['fps']) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { play, doc } = useWorkspace()
  const rates = VIDEO_FPS.filter((rate) => rate % doc.fps === 0)
  const qualities = {
    original: t('previewSource'),
    auto: t('previewAuto'),
    half: t('previewMedium'),
    quarter: t('previewLow'),
  }
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="sm" variant="ghost" className="kv-view-settings" />}
        aria-label={t('previewSettings')}
        title={t('previewSettings')}
      >
        <HugeiconsIcon icon={ZoomInAreaIcon} strokeWidth={1.9} className="size-4" />
        <span className="kv-resolution tabular-nums">
          {view.zoom === 100 ? t('previewFit') : view.zoom + '%'}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-64 gap-2 p-3">
        <div className="flex items-center justify-between text-small">
          <b>{t('previewSettings')}</b>
          <span className="text-secondary tabular-nums">1080p · {doc.fps} fps</span>
        </div>
        {rates.length > 1 && (
          <Field label={t('previewFps')}>
            <Choice
              label={t('previewFps')}
              items={rates.map(String)}
              value={String(fps)}
              display={(value) => value + ' fps'}
              onChange={(value) => {
                play.pause()
                changeFps(rates.find((n) => String(n) === value) ?? doc.fps)
              }}
            />
          </Field>
        )}
        <NumberField
          label={t('previewZoom') + ' %'}
          min={50}
          max={400}
          step={5}
          slider
          value={view.zoom}
          change={view.setZoom}
        />
        <Field label={t('previewPan')}>
          <Switch
            size="sm"
            aria-label={t('previewPan')}
            checked={view.hand}
            disabled={view.zoom <= 100}
            onCheckedChange={view.setPan}
          />
        </Field>
        <Button
          size="xs"
          variant="outline"
          disabled={view.zoom === 100}
          onClick={() => view.setZoom(100)}
        >
          {t('previewReset')}
        </Button>
        {media.available && (
          <div className="grid gap-2 border-t pt-2">
            <Field label={t('previewProxy')}>
              <Choice
                label={t('previewProxy')}
                items={['auto', 'original', 'half', 'quarter']}
                value={media.quality}
                display={(level) => qualities[level]}
                onChange={(quality) => {
                  play.pause()
                  media.select(quality)
                }}
                disabled={media.clearing}
              />
            </Field>
            {(media.pending || media.failed) && (
              <small role="status" className="text-secondary">
                {t(media.failed ? 'previewFallback' : 'previewBusy')}
              </small>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={media.clearing}
              onClick={() => {
                play.pause()
                void media.clear()
              }}
            >
              {t(media.clearing ? 'previewClearing' : 'previewClear')}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
