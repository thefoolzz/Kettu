import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  DiamondIcon,
  Delete02Icon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { CURVES, MAX_KEYFRAMES, type VideoClip } from '@shared/video'
import { resourceName } from '@shared/video/catalog'
import {
  canRecordPoint,
  curve,
  movePoint,
  pointBounds,
  putPoint,
  removePoint,
  transformAt,
} from '@shared/video/animation'
import { mainClips } from '@shared/video/timing'
import { transitionWindow, transitionFrame } from '@shared/video/transitions'
import {
  adjustable,
  directional,
  DIRECTIONS,
  TRANSITION_EASES,
  defaultDirection,
} from '@shared/video/transition-catalog'
import { BezierControl } from './bezier-control'
import { Button } from '@renderer/components/ui/button'
import { useCut } from './use-cut'
import { Choice, Field, Tool, NumberField } from './controls'
import { useWorkspace } from './context'

export function Keyframes({ clip, frame }: { clip: VideoClip; frame: number }) {
  const { play, doc, change } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const points = clip.keyframes ?? []
  const visible = points.filter((p) => p.frame >= 0 && p.frame < clip.duration)
  const prev = visible.findLast((p) => p.frame < frame)
  const next = visible.find((p) => p.frame > frame)
  const active = visible.find((p) => p.frame === frame)
  const full = !canRecordPoint(clip, frame)
  const seek = (at: number) => {
    play.pause()
    play.seek(doc, clip.start + at)
  }
  function toggle() {
    const pose = transformAt(clip, frame)
    const keyframes = active
      ? removePoint(clip, frame)
      : putPoint(clip, {
          frame,
          x: Math.round(pose.x),
          y: Math.round(pose.y),
          scale: Math.round(pose.scale),
          rotation: Math.round(pose.rotation),
          opacity: Math.round(pose.opacity),
        })
    change({ keyframes })
  }
  const segment = active ?? prev
  return (
    <div className="kv-keyframes">
      <div className="kv-heading">
        <b>{t('keyframes')}</b>
        <span className="flex-1" />
        {points.length > 0 && (
          <Tool
            label={t('clearPoints')}
            icon={Delete02Icon}
            action={() => change({ keyframes: [] })}
          />
        )}
        <Tool
          label={t('prevPoint')}
          icon={ArrowLeft01Icon}
          disabled={!prev}
          action={() => prev && seek(prev.frame)}
        />
        <Tool
          label={t(active ? 'removePoint' : 'addPoint')}
          icon={DiamondIcon}
          active={!!active}
          disabled={frame < 0 || frame >= clip.duration || full}
          action={toggle}
        />
        <Tool
          label={t('nextPoint')}
          icon={ArrowRight01Icon}
          disabled={!next}
          action={() => next && seek(next.frame)}
        />
      </div>
      {full && (
        <p className="text-small text-secondary">{t('pointLimit', { count: MAX_KEYFRAMES })}</p>
      )}
      {active && (
        <NumberField
          label={t('pointFrame')}
          value={frame}
          {...pointBounds(clip, frame)}
          change={(at) => {
            change({ keyframes: movePoint(clip, frame, at) })
            seek(at)
          }}
        />
      )}
      {segment && (
        <Field label={t('curve')}>
          <svg aria-hidden="true" width="42" height="24" viewBox="0 0 42 24">
            <polyline
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              points={
                segment.ease === 'hold'
                  ? '1,22 41,22 41,2'
                  : Array.from({ length: 41 }, (_, i) =>
                      [1 + i, 22 - 20 * curve(i / 40, segment.ease)].join(','),
                    ).join(' ')
              }
            />
          </svg>
          <Choice
            items={[...CURVES, 'fxBezier'] as const}
            value={Array.isArray(segment.ease) ? 'fxBezier' : (segment.ease ?? 'linear')}
            label={t('curve')}
            display={(e) => t(e)}
            onChange={(ease) =>
              change({
                keyframes: putPoint(clip, {
                  ...segment,
                  ease: ease === 'fxBezier' ? [0.35, 0, 0.65, 1] : ease,
                }),
              })
            }
          />
        </Field>
      )}
      {segment && (
        <BezierControl
          ease={segment.ease}
          change={(ease) =>
            change({ keyframes: putPoint(clip, { ...segment, ease }) }, 'ease:' + segment.frame)
          }
        />
      )}
    </div>
  )
}

export function TransitionFields({ clip }: { clip: VideoClip }) {
  const { doc, change, play, referenceTemplate } = useWorkspace()
  const { set, items, current: matching } = useCut()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const main = mainClips(doc)
  const { enabled, duration, max } = transitionWindow(
    main,
    main.findIndex((c) => c.id === clip.id),
    doc.fps,
  )
  const current = clip.transition ?? 'none'
  const chosen = matching(clip)
  if (!enabled && current === 'none') return null
  function preview(fields: Partial<VideoClip>, group?: string) {
    change(fields, group)
    play.pause()
    play.seek(doc, transitionFrame(clip, fields.transitionFrames ?? duration))
  }
  return (
    <section className="kv-transition-fields">
      <Field label={t('transition')}>
        <Choice
          items={enabled ? ['none', ...items.map((item) => item.id)] : ['none']}
          label={t('transition')}
          value={chosen?.id ?? current}
          display={(id) => {
            const item = items.find((entry) => entry.id === id)
            return item
              ? resourceName(item, i18n.language)
              : resourceNames.cuts[id === 'none' ? 'none' : current]
          }}
          onChange={(id) =>
            set(items.find((item) => item.id === id) ?? { transition: 'none' }, clip)
          }
        />
      </Field>
      {current !== 'none' && (
        <NumberField
          label={t('transitionFrames')}
          min={1}
          max={max}
          slider
          value={duration}
          change={(transitionFrames) => preview({ transitionFrames }, 'transitionFrames')}
        />
      )}
      {current !== 'none' && enabled && (
        <>
          {directional(current) && (
            <Field label={t('direction')}>
              <Choice
                items={DIRECTIONS}
                label={t('direction')}
                value={clip.transitionDirection ?? defaultDirection(current)}
                display={(d) => t(`cutDirs.${d}`)}
                onChange={(transitionDirection) => preview({ transitionDirection })}
              />
            </Field>
          )}
          {adjustable(current) && (
            <NumberField
              label={t('cutPower')}
              max={100}
              slider
              value={clip.transitionIntensity ?? 65}
              change={(transitionIntensity) =>
                preview({ transitionIntensity }, 'transitionIntensity')
              }
            />
          )}
          <Field label={t('cutEase')}>
            <Choice
              items={TRANSITION_EASES}
              label={t('cutEase')}
              value={clip.transitionEase ?? 'smooth'}
              display={(e) => t(e)}
              onChange={(transitionEase) => preview({ transitionEase })}
            />
          </Field>
          <Button
            size="xs"
            variant="outline"
            className="w-full"
            onClick={() =>
              referenceTemplate(
                {
                  op: 'transition',
                  clip: clip.id,
                  set: {
                    transition: current,
                    transitionFrames: duration,
                    transitionDirection: clip.transitionDirection,
                    transitionIntensity: clip.transitionIntensity,
                    transitionEase: clip.transitionEase,
                  },
                },
                'chat',
              )
            }
          >
            {t('templateAI')}
          </Button>
        </>
      )}
    </section>
  )
}
