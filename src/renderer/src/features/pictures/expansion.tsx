import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { PICTURE_EDGE, PICTURE_PIXELS } from '@shared/artifact-pictures'
import type { ImageModel } from '@shared/generated-image'
import { estimate, pricedEdit } from './picture-pricing'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { ViewerSlot } from '@renderer/features/artifacts/viewer-shell'
import { useDockWidth } from '@renderer/features/artifacts/viewer-shell-context'
import { errorMessage } from '@renderer/lib/host'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import type { CanvasPage } from '@shared/canvas-doc'
import { readItem } from './picture-actions'
import { expansion, ratios, type Expansion } from './picture-geometry'
import { ArrowExpand01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { PanelButton, PaneIcon } from '@renderer/features/shell/panel-button'
import { PicturePanel, PictureRange, PictureRatios, PictureRow } from './picture-controls'

const clamp = (n: number) => Math.min(1, Math.max(0, n))

// Preview inside each selected frame. The saved canvas is untouched until a result is adopted.
export default function ExpansionPreview({
  targets,
  models,
  pages,
  sessionId,
  stage,
  close,
  apply,
}: {
  models: ImageModel[]
  targets: ViewerItem[]
  pages: readonly CanvasPage[]
  sessionId: string
  stage: RefObject<HTMLDivElement | null>
  close: () => void
  apply: (plan: Expansion, label: string, model?: ImageModel) => Promise<boolean>
}) {
  const { t } = useTranslation('artifacts')
  const room = useDockWidth()
  const [plan, setPlan] = useState<Expansion>({ ratio: 1, padding: 15, x: 0.5, y: 0.5 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [size, setSize] = useState('')
  const [dimensions, setDimensions] = useState<Record<string, { width: number; height: number }>>(
    {},
  )
  const sizes = [
    ...new Set(
      models
        .filter((m) => m.capabilities.edits && m.capabilities.formats.includes('png'))
        .flatMap((m) => m.capabilities.sizes),
    ),
  ].filter((s) => {
    const [w, h] = s.split('x').map(Number)
    return (
      w &&
      h &&
      w <= PICTURE_EDGE &&
      h <= PICTURE_EDGE &&
      w * h <= PICTURE_PIXELS &&
      targets.every((item) => {
        const d = dimensions[item.key]
        return d && d.width <= w && d.height <= h && (d.width < w || d.height < h)
      })
    )
  })
  const loaded = targets.every((item) => dimensions[item.key])
  const fixed = sizes.includes(size) ? size : sizes[0]
  const paid = fixed ? pricedEdit(models, fixed) : undefined
  const actual = fixed ? { ...plan, size: fixed } : plan
  const label = fixed?.replace('x', ' × ') ?? ratios.find(([, value]) => value === plan.ratio)![0]
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.isComposing ||
        e.keyCode === 229 ||
        e.defaultPrevented ||
        !(e.target instanceof Element) ||
        !stage.current?.closest('.avs')?.contains(e.target)
      )
        return
      e.preventDefault()
      e.stopPropagation()
      if (!busy) close()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [stage, busy, close])
  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (await apply(actual, label, paid)) close()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {targets.map((item) => {
        const page = pages.find((p) => p.id === item.key)
        if (!page || item.source.kind !== 'picture') return null
        return (
          <div
            key={item.key + item.source.hash}
            className="absolute overflow-hidden bg-canvas"
            style={{ left: page.x, top: page.y, width: page.width, height: page.height }}
          >
            <Placement
              item={item}
              sessionId={sessionId}
              plan={actual}
              measured={(width, height) =>
                setDimensions((d) =>
                  d[item.key]?.width === width && d[item.key]?.height === height
                    ? d
                    : { ...d, [item.key]: { width, height } },
                )
              }
              change={setPlan}
              disabled={busy}
            />
          </div>
        )
      })}
      <ViewerSlot slot="dock">
        <PicturePanel
          room={room}
          label={t('pictures.expand')}
          focus={() => stage.current?.focus({ preventScroll: true })}
        >
          <PictureRow className="flex-nowrap pl-1">
            <PaneIcon icon={ArrowExpand01Icon} />
            <span className="shrink-0 text-ui font-medium">{t('pictures.expand')}</span>
            <span
              className="ml-1 min-w-0 flex-1 truncate text-hint text-muted-foreground"
              title={t('pictures.position')}
            >
              {t('pictures.position')}
            </span>
            <PanelButton
              label={t('pictures.cancel')}
              shortcut="Esc"
              disabled={busy}
              onClick={close}
            >
              <PaneIcon icon={Cancel01Icon} />
            </PanelButton>
          </PictureRow>
          {fixed ? (
            <PictureRow>
              {sizes.map((s) => (
                <Button
                  key={s}
                  size="xs"
                  variant={s === fixed ? 'secondary' : 'quiet'}
                  disabled={busy}
                  onClick={() => setSize(s)}
                >
                  {s.replace('x', ' × ')}
                </Button>
              ))}
            </PictureRow>
          ) : (
            <PictureRatios
              ratio={plan.ratio}
              choose={(ratio) => setPlan({ ...plan, ratio })}
              disabled={busy}
            />
          )}
          <PictureRow className="gap-3 pl-1">
            {fixed ? (
              <span className="text-meta text-secondary">{paid?.id ?? estimate()}</span>
            ) : (
              <PictureRange
                label={t('pictures.padding')}
                min={0}
                max={100}
                step={5}
                value={plan.padding}
                disabled={busy}
                onChange={(padding) => setPlan({ ...plan, padding })}
              />
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || (plan.x === 0.5 && plan.y === 0.5)}
              onClick={() => setPlan({ ...plan, x: 0.5, y: 0.5 })}
            >
              {t('pictures.centered')}
            </Button>
          </PictureRow>
          <PictureRow className="picture-panel__footer justify-end">
            <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
              {t('pictures.cancel')}
            </Button>
            <Button size="sm" disabled={busy || !loaded} onClick={() => void confirm()}>
              {paid
                ? t('studio.expand', { size: label }) + ' · ' + estimate(paid, targets.length)
                : t('pictures.expandInChat')}
            </Button>
          </PictureRow>
          {loaded && models.length > 0 && !fixed && (
            <span className="text-meta text-secondary">{t('studio.unavailable')}</span>
          )}
          {busy && <Skeleton className="h-1 w-full" />}
          {error && (
            <span role="alert" className="text-meta text-danger">
              {error}
            </span>
          )}
        </PicturePanel>
      </ViewerSlot>
    </>
  )
}

function Placement({
  item,
  measured,
  sessionId,
  plan,
  change,
  disabled,
}: {
  item: ViewerItem
  measured: (width: number, height: number) => void
  sessionId: string
  plan: Expansion
  change: (plan: Expansion) => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [error, setError] = useState('')
  const notify = useEffectEvent(measured)
  const drag = useRef<{
    id: number
    x: number
    y: number
    dx: number
    dy: number
    start: Expansion
  } | null>(null)
  useEffect(() => {
    let alive = true
    const img = new Image()
    void readItem({ sessionId, projectPath: null }, item)
      .then(async (file) => {
        if (!alive) return
        img.src = URL.createObjectURL(file)
        await img.decode()
        if (alive) {
          setImage(img)
          notify(img.naturalWidth, img.naturalHeight)
        }
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
    return () => {
      alive = false
      if (img.src) URL.revokeObjectURL(img.src)
    }
  }, [sessionId, item])
  if (error)
    return (
      <ViewerSlot slot="pill">
        <span role="alert" className="avs-pill__in text-danger">
          {error}
        </span>
      </ViewerSlot>
    )
  if (!image) return <Skeleton className="size-full" />
  const { naturalWidth: width, naturalHeight: height } = image
  const box = expansion(width, height, plan)
  const hint = t('pictures.position')
  return (
    <div
      className="absolute inset-0 grid place-items-center bg-subtle"
      style={{ containerType: 'size' }}
    >
      <div
        className="relative checkerboard"
        style={{
          width: `min(100cqw, ${(100 * box.width) / box.height}cqh)`,
          aspectRatio: `${box.width} / ${box.height}`,
          outline: 'calc(1px * var(--unscale)) dashed var(--control-on)',
          outlineOffset: 'calc(-1px * var(--unscale))',
        }}
      >
        <button
          type="button"
          aria-label={hint}
          title={hint}
          disabled={disabled}
          className="pointer-events-auto absolute cursor-grab touch-none focus-ring active:cursor-grabbing"
          style={{
            left: `${(100 * box.left) / box.width}%`,
            top: `${(100 * box.top) / box.height}%`,
            width: `${(100 * width) / box.width}%`,
            height: `${(100 * height) / box.height}%`,
          }}
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current) return
            const button = e.currentTarget
            const parent = button.parentElement!.getBoundingClientRect()
            const rect = button.getBoundingClientRect()
            button.setPointerCapture(e.pointerId)
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              dx: parent.width - rect.width,
              dy: parent.height - rect.height,
              start: plan,
            }
          }}
          onPointerMove={(e) => {
            const a = drag.current
            if (!a || a.id !== e.pointerId) return
            change({
              ...a.start,
              x: a.dx > 0 ? clamp(a.start.x + (e.clientX - a.x) / a.dx) : a.start.x,
              y: a.dy > 0 ? clamp(a.start.y + (e.clientY - a.y) / a.dy) : a.start.y,
            })
          }}
          onLostPointerCapture={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            if (drag.current) change(drag.current.start)
            drag.current = null
          }}
          onKeyDown={(e) => {
            const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
            const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
            if (!dx && !dy) return
            e.preventDefault()
            e.stopPropagation()
            change({ ...plan, x: clamp(plan.x + dx / 10), y: clamp(plan.y + dy / 10) })
          }}
        >
          <img src={image.src} alt="" draggable={false} className="pointer-events-none size-full" />
        </button>
      </div>
    </div>
  )
}
