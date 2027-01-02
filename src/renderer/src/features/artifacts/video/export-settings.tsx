import { useTranslation } from 'react-i18next'
import { VIDEO_FPS, videoTime, type VideoProject } from '@shared/video'
import {
  EXPORT_SIZES,
  exportDimensions,
  targetBitrate,
  type VideoExport,
} from '@shared/video/export'
import { Switch } from '@renderer/components/ui/switch'
import { Choice, Field, NumberField } from './controls'

type RangeMode = 'all' | 'clips' | 'manual'

export function ExportSettings({
  options,
  change,
  range,
  choose,
  selection,
  length,
  doc,
  setFormat,
}: {
  options: VideoExport
  change: (options: VideoExport) => void
  range: RangeMode
  choose: (mode: RangeMode) => void
  selection: boolean
  length: number
  doc: VideoProject
  setFormat: (format: VideoExport['format']) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { format, resolution } = options
  const size = exportDimensions(doc, resolution)
  const names = { mp4: 'MP4 · H.264', webm: t('exportWebM'), png: t('exportPng') }
  const modes = { all: t('exportAll'), clips: t('exportSelection'), manual: t('exportCustom') }
  const time = (frame: number) => videoTime(frame, doc.fps)
  return (
    <div className="grid min-w-0 gap-2 text-ui tabular-nums">
      <Field label={t('exportFormat')}>
        <Choice
          label={t('exportFormat')}
          value={format}
          items={['mp4', 'webm', 'png']}
          display={(v) => names[v]}
          onChange={setFormat}
        />
      </Field>
      <Field label={t('exportResolution')}>
        <Choice
          label={t('exportResolution')}
          value={String(resolution)}
          items={EXPORT_SIZES.map(String)}
          display={(v) => (v === '1440' ? '2K · 1440p' : v === '2160' ? '4K · 2160p' : v + 'p')}
          onChange={(v) =>
            change({ ...options, resolution: EXPORT_SIZES.find((n) => String(n) === v)! })
          }
        />
      </Field>
      {options.format === 'png' ? (
        <>
          <NumberField
            label={t('exportStill')}
            value={options.frame}
            max={length - 1}
            change={(frame) => change({ ...options, frame })}
          />
          <Field label={t('exportAlpha')}>
            <Switch
              size="sm"
              aria-label={t('exportAlpha')}
              checked={options.transparent}
              onCheckedChange={(transparent) => change({ ...options, transparent })}
            />
          </Field>
        </>
      ) : (
        <>
          <Field label={t('fps')}>
            <Choice
              label={t('fps')}
              value={String(options.fps)}
              items={VIDEO_FPS.map(String)}
              display={(v) => v + ' fps'}
              onChange={(v) => change({ ...options, fps: VIDEO_FPS.find((f) => String(f) === v)! })}
            />
          </Field>
          <Field label={t('quality')}>
            <Choice
              label={t('quality')}
              value={options.bitrate ? 'custom' : options.quality}
              items={['standard', 'high', 'custom'] as const}
              display={(v) => (v === 'custom' ? t('exportRate') : t(v))}
              onChange={(v) =>
                change(
                  v === 'custom'
                    ? { ...options, bitrate: targetBitrate(options) }
                    : { ...options, quality: v, bitrate: undefined },
                )
              }
            />
          </Field>
          {options.bitrate !== undefined && (
            <NumberField
              label={t('exportMbps')}
              min={0.1}
              max={200}
              step={0.1}
              value={options.bitrate / 1000}
              change={(value) => change({ ...options, bitrate: Math.round(value * 1000) })}
            />
          )}
          <Field label={t('exportMode')}>
            <Choice
              label={t('exportMode')}
              value={range}
              items={selection ? ['all', 'clips', 'manual'] : ['all', 'manual']}
              display={(v) => modes[v]}
              onChange={choose}
            />
          </Field>
          {range === 'manual' && (
            <>
              <div className="flex flex-wrap justify-between gap-2">
                <NumberField
                  label={t('exportIn')}
                  value={options.from}
                  max={options.to - 1}
                  change={(from) => change({ ...options, from })}
                />
                <NumberField
                  label={t('exportOut')}
                  min={options.from}
                  value={options.to - 1}
                  max={length - 1}
                  change={(last) => change({ ...options, to: last + 1 })}
                />
              </div>
              <small className="text-secondary">{t('exportRangeHint')}</small>
            </>
          )}
        </>
      )}
      {(options.format === 'webm' || (options.format === 'png' && options.transparent)) && (
        <small className="text-secondary">{t('exportAlphaHint')}</small>
      )}
      <div className="flex flex-wrap justify-between gap-2 border-t pt-3 text-small text-secondary">
        <b className="text-primary">
          {size.width} × {size.height}
        </b>
        {options.format === 'png' ? (
          <span>{time(options.frame)}</span>
        ) : (
          <>
            <span>
              {time(options.from)} – {time(options.to - 1)}
            </span>
            <span>
              {Number(((options.to - options.from) / doc.fps).toFixed(3))}s ·{' '}
              {targetBitrate(options) / 1000} Mbps
            </span>
          </>
        )}
      </div>
    </div>
  )
}
