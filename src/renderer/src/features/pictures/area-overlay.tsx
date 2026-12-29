import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react'
import {
  AiMagicIcon,
  Delete02Icon,
  EraserAutoIcon,
  Move01Icon,
  ScissorRectangleIcon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { PanelButton, PaneIcon } from '@renderer/features/shell/panel-button'
import { corners, type Handle } from './area-geometry'
import type { Crop } from './pixels'

export interface AreaActions {
  describe?: () => void
  cutout?: () => void
  erase?: () => void
  clear: () => void
  adjust: () => void
  multiple: boolean
}

export function AreaOverlay({
  box,
  width,
  height,
  outline,
  movable,
  oval,
  actions,
  start,
}: {
  box: Crop
  width: number
  height: number
  outline: RefObject<HTMLDivElement | null>
  movable: boolean
  oval: boolean
  actions: AreaActions
  start: (event: PointerEvent, handle: Handle | 'move') => void
}) {
  const { t } = useTranslation('artifacts')
  const bar = useRef<HTMLDivElement>(null)
  const space = useRef<HTMLDivElement>(null)
  const left = box.x / width
  const top = box.y / height
  const span = box.width / width
  const depth = box.height / height

  useLayoutEffect(() => {
    const el = bar.current!
    const plane = space.current!
    // Work in screen pixels. Panning moves the whole plane without a React update.
    const place = () => {
      const w = plane.clientWidth
      const h = plane.clientHeight
      const bw = el.offsetWidth
      const bh = el.offsetHeight
      const gap = bh / 3
      const x = Math.min(w - bw - gap, Math.max(gap, (left + span / 2) * w - bw / 2))
      const below = (top + depth) * h + gap
      const y = below + bh + gap <= h ? below : top * h - bh - gap
      el.style.visibility = w >= bw + 2 * gap && y >= gap ? '' : 'hidden'
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(plane)
    observer.observe(el)
    return () => observer.disconnect()
  }, [left, top, span, depth])

  return (
    <div
      className="picture-plane pointer-events-none absolute top-0 left-0 origin-top-left"
      ref={space}
    >
      {movable && (
        <div
          className="picture-box absolute origin-top-left"
          ref={outline}
          style={{
            left: `${left * 100}%`,
            top: `${top * 100}%`,
            width: `${span * 100}%`,
            height: `${depth * 100}%`,
          }}
        >
          <div
            data-area-move=""
            title={t('pictures.moveHint')}
            className={`pointer-events-auto absolute inset-0 cursor-move touch-none ${oval ? 'rounded-full' : ''}`}
            onPointerDown={(e) => start(e, 'move')}
          />
          {corners.map((handle) => (
            <span
              key={handle}
              data-area-corner={handle}
              className="picture-grip pointer-events-auto absolute size-2 -translate-1/2 touch-none rounded-full bg-(--media-control) ring-1 ring-(--media-control-ink)/60 after:absolute after:-inset-1"
              style={{
                left: handle.includes('w') ? 0 : '100%',
                top: handle.includes('n') ? 0 : '100%',
                cursor: `${handle}-resize`,
              }}
              onPointerDown={(e) => start(e, handle)}
            />
          ))}
        </div>
      )}
      <div
        ref={bar}
        className="avs-dock picture-quick absolute top-0 left-0"
        role="group"
        aria-label={t('pictures.quick')}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.preventDefault()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {actions.describe && (
          <Button size="xs" variant="ghost" onClick={actions.describe}>
            <PaneIcon icon={AiMagicIcon} />
            {t('pictures.describe')}
          </Button>
        )}
        {!movable && (
          <PanelButton size="icon-xs" label={t('pictures.moveArea')} onClick={actions.adjust}>
            <PaneIcon icon={Move01Icon} />
          </PanelButton>
        )}
        {actions.cutout && (
          <PanelButton size="icon-xs" label={t('pictures.cutout')} onClick={actions.cutout}>
            <PaneIcon icon={ScissorRectangleIcon} />
          </PanelButton>
        )}
        {actions.erase && (
          <PanelButton size="icon-xs" label={t('pictures.erase')} onClick={actions.erase}>
            <PaneIcon icon={EraserAutoIcon} />
          </PanelButton>
        )}
        <PanelButton
          size="icon-xs"
          label={t(actions.multiple ? 'pictures.removeArea' : 'pictures.clear')}
          onClick={actions.clear}
        >
          <PaneIcon icon={Delete02Icon} />
        </PanelButton>
      </div>
    </div>
  )
}
