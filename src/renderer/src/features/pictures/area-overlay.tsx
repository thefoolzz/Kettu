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
  erasePrice?: string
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
    const stage = plane.closest('.k-ce, [data-picture-stage]')
    const dock = stage?.closest('.avs')?.querySelector('.avs-foot')
    const camera = plane.closest('[data-item]')?.parentElement
    // The image may extend past the viewport or underneath the board's tools.
    const place = () => {
      const image = plane.getBoundingClientRect()
      const view = stage?.getBoundingClientRect() ?? image
      const x0 = Math.max(0, view.left - image.left)
      const x1 = Math.min(image.right, view.right) - image.left
      const y0 = Math.max(0, view.top - image.top)
      const y1 =
        Math.min(image.bottom, view.bottom, dock?.getBoundingClientRect().top ?? view.bottom) -
        image.top
      const bw = el.offsetWidth
      const bh = el.offsetHeight
      const gap = bh / 3
      const start = Math.max(x0, left * image.width)
      const end = Math.min(x1, (left + span) * image.width)
      const center = (start + end) / 2
      const x = Math.min(x1 - bw - gap, Math.max(x0 + gap, center - bw / 2))
      const below = (top + depth) * image.height + gap
      const y = below + bh + gap <= y1 ? below : top * image.height - bh - gap
      const visible = start < end && x1 - x0 >= bw + 2 * gap && y >= y0 + gap && y + bh + gap <= y1
      el.style.visibility = visible ? '' : 'hidden'
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(plane)
    observer.observe(el)
    if (stage) observer.observe(stage)
    if (dock) observer.observe(dock)
    // A pan changes only the camera transform, without resizing the image or rendering React.
    let pending = 0
    const pan = new MutationObserver(() => {
      if (pending) return
      pending = requestAnimationFrame(() => {
        pending = 0
        place()
      })
    })
    if (camera) pan.observe(camera, { attributes: true, attributeFilter: ['style'] })
    return () => {
      observer.disconnect()
      pan.disconnect()
      cancelAnimationFrame(pending)
    }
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
        {actions.erase && actions.erasePrice ? (
          <Button size="xs" variant="ghost" onClick={actions.erase}>
            {t('pictures.eraseShort') + actions.erasePrice}
          </Button>
        ) : (
          actions.erase && (
            <PanelButton size="icon-xs" label={t('pictures.erase')} onClick={actions.erase}>
              <PaneIcon icon={EraserAutoIcon} />
            </PanelButton>
          )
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
