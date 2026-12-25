import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  SlidersHorizontalIcon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { Kbd } from '@renderer/components/ui/kbd'
import type { FitMode } from '@renderer/stores/artifact-viewer'
import { useCanvasState, type CanvasControls } from './canvas-controls'
import { compareTool, type CompareSwitch } from './compare-dock'
import { fitItems } from './fit-items'
import { DockButton, ViewerDock, ViewerZoom, type DockAsk } from './viewer-dock'
import { useShell } from './viewer-shell-context'

/** The tools under a canvas: the opened frame's neighbours and the way back, then the tweaks. */
export function CanvasTools({
  opened,
  frames,
  tweaks,
  compare,
  ask,
}: {
  opened: {
    where: string
    first: boolean
    last: boolean
    projected: boolean
    onStep: (step: 1 | -1) => void
    onBack: () => void
  } | null
  /** The whole page's frames, walked one by one; `at` is the only one selected, from 0. */
  frames: { count: number; at: number | null; onStep: (step: 1 | -1) => void } | null
  tweaks: { open: boolean; toggle: () => void } | null
  compare: CompareSwitch | null
  ask: DockAsk | null
}) {
  const { t } = useTranslation('artifacts')
  const { tier } = useShell()
  return (
    <ViewerDock
      ask={ask}
      tools={[
        frames && {
          id: 'frames',
          group: 'pager',
          node: (
            <>
              <DockButton
                label={t('canvas.previousFrame')}
                icon={ArrowLeft01Icon}
                disabled={frames.at === 0}
                onClick={() => frames.onStep(-1)}
              />
              {/* As wide as the longer of the two, so walking the frames moves nothing. */}
              <span className="avs-dock__count avs-dock__either" aria-live="polite">
                <span hidden={frames.at !== null}>
                  {t('pages.frames', { count: frames.count })}
                </span>
                <span hidden={frames.at === null}>
                  {t('canvas.counter', { number: (frames.at ?? 0) + 1, count: frames.count })}
                </span>
              </span>
              <DockButton
                label={t('canvas.nextFrame')}
                icon={ArrowRight01Icon}
                disabled={frames.at === frames.count - 1}
                onClick={() => frames.onStep(1)}
              />
            </>
          ),
        },
        opened && {
          id: 'pager',
          group: 'pager',
          node: (
            <>
              <DockButton
                label={t('canvas.previous')}
                icon={ArrowLeft01Icon}
                disabled={opened.first}
                onClick={() => opened.onStep(-1)}
              />
              <span className="avs-dock__count">{opened.where}</span>
              <DockButton
                label={t('canvas.next')}
                icon={ArrowRight01Icon}
                disabled={opened.last}
                onClick={() => opened.onStep(1)}
              />
            </>
          ),
        },
        opened && {
          id: 'back',
          group: 'back',
          node: (
            <DockButton
              label={t(opened.projected ? 'canvas.backToCanvas' : 'frame.back')}
              onClick={opened.onBack}
            >
              {opened.projected
                ? t('canvas.backToCanvas')
                : tier === 'narrow'
                  ? t('frame.backShort')
                  : t('frame.back')}
              {tier === 'wide' && <Kbd>Esc</Kbd>}
            </DockButton>
          ),
        },
        compare && compareTool(compare, t),
        tweaks && {
          id: 'tweaks',
          group: 'tweaks',
          node: (
            <DockButton
              label={t('board.top.tweaks')}
              icon={SlidersHorizontalIcon}
              pressed={tweaks.open}
              onClick={tweaks.toggle}
            />
          ),
          more: [
            { label: t('board.top.tweaks'), icon: SlidersHorizontalIcon, onSelect: tweaks.toggle },
          ],
        },
      ]}
    />
  )
}

/** The canvas's zoom; an opened frame has the ways it can fit the view instead. */
export function CanvasZoom({
  controls,
  fit,
  onFit,
  onZoom,
  onWidth,
  onScale,
}: {
  controls: CanvasControls
  /** How the opened frame fits; null while none is open. */
  fit: FitMode | null
  onFit: (fit: FitMode) => void
  onZoom: (direction: 1 | -1) => void
  onWidth: () => void
  onScale: (zoom: number) => void
}) {
  const { t } = useTranslation('artifacts')
  const { zoom } = useCanvasState(controls)
  const label = t('canvas.zoom', { percent: Math.round(zoom * 100) })
  if (fit !== null) {
    return (
      <ViewerZoom label={label} name={t('reading.fit.label')} items={fitItems(fit, onFit, t)} />
    )
  }
  return (
    <ViewerZoom
      label={label}
      name={t('tools.zoom')}
      onStep={onZoom}
      items={[
        { label: t('canvas.fitWidth'), onSelect: onWidth },
        ...[0.5, 1, 2].map((z, i) => ({
          label: t('canvas.zoom', { percent: z * 100 }),
          divider: i === 0,
          checked: Math.round(zoom * 100) === z * 100,
          onSelect: () => onScale(z),
        })),
      ]}
    />
  )
}
