import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AiMagicIcon, Sun03Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import { cn } from '@renderer/lib/utils'
import { checkSize, encode, type Point } from './pixels'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { PictureRange, PictureRow } from './picture-controls'
import './lighting.css'

const temperatures = ['warm', 'day', 'cool'] as const
interface Light extends Point {
  tone: (typeof temperatures)[number]
  power: number
  spread: number
}

const initial: Light = { x: 0.28, y: 0.25, tone: 'warm', power: 60, spread: 70 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))

// Use the same normalized light field for the bounded preview and the full-size export.
// Source-atop keeps the original alpha, including semitransparent hair and brush edges.
function illuminate(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  image: HTMLImageElement,
  light: Light,
  style: CSSStyleDeclaration,
) {
  const { width, height } = ctx.canvas
  const x = light.x * width
  const y = light.y * height
  const radius = (Math.max(width, height) * light.spread) / 100
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  ctx.save()
  ctx.globalCompositeOperation = 'source-atop'
  const falloff = ctx.createRadialGradient(x, y, 0, x, y, radius)
  falloff.addColorStop(0, style.getPropertyValue(`--picture-light-${light.tone}`))
  falloff.addColorStop(0.72, 'transparent')
  falloff.addColorStop(1, style.getPropertyValue('--picture-light-shadow'))
  ctx.globalAlpha = light.power / 200
  ctx.fillStyle = falloff
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

export function Lighting({
  image,
  overlay,
  disabled,
  panning,
  preview,
  reviewing,
  ask,
}: {
  image: HTMLImageElement
  overlay: HTMLDivElement
  disabled: boolean
  panning: boolean
  reviewing: boolean
  preview: (load: () => Promise<ArrayBuffer>, label: string) => void
  ask?: (prompt: string) => void
}) {
  const { t } = useTranslation('artifacts')
  const [light, setLight] = useState<Light>(initial)
  const canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ id: number; start: Light; box: DOMRect } | null>(null)
  const { naturalWidth: width, naturalHeight: height } = image
  const scale = Math.min(1, 1440 / Math.max(width, height))
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const id = requestAnimationFrame(() =>
      illuminate(ctx, image, light, getComputedStyle(canvas.current!)),
    )
    return () => cancelAnimationFrame(id)
  }, [image, light, overlay, reviewing])
  const move = (event: PointerEvent) => {
    if (drag.current?.id !== event.pointerId) return
    const { box } = drag.current
    setLight({
      ...light,
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    })
  }
  const hint = t('pictures.placeLight')
  return (
    <>
      {!reviewing &&
        createPortal(
          <button
            type="button"
            aria-label={hint}
            title={hint}
            disabled={disabled}
            className={cn(
              'absolute inset-0 size-full touch-none bg-card focus-ring',
              !panning && 'pointer-events-auto cursor-crosshair',
            )}
            onPointerDown={(e) => {
              if (e.button !== 0 || drag.current) return
              const el = e.currentTarget
              el.setPointerCapture(e.pointerId)
              drag.current = { id: e.pointerId, start: light, box: el.getBoundingClientRect() }
              move(e)
            }}
            onPointerMove={move}
            onLostPointerCapture={() => {
              drag.current = null
            }}
            onPointerCancel={() => {
              if (drag.current) setLight(drag.current.start)
              drag.current = null
            }}
            onKeyDown={(event) => {
              const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
              const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
              if (!dx && !dy) return
              event.preventDefault()
              event.stopPropagation()
              const step = event.shiftKey ? 0.1 : 0.01
              setLight({ ...light, x: clamp(light.x + dx * step), y: clamp(light.y + dy * step) })
            }}
          >
            <canvas
              ref={canvas}
              width={Math.max(1, Math.round(width * scale))}
              height={Math.max(1, Math.round(height * scale))}
              className="picture-light size-full checkerboard"
            />
            <span
              className="absolute grid size-7 cursor-grab place-items-center rounded-full bg-(--media-control) text-(--media-control-ink) shadow-float active:cursor-grabbing"
              style={{
                left: `${100 * light.x}%`,
                top: `${100 * light.y}%`,
                transform:
                  'translate(-50%, -50%) scale(calc(var(--unscale) * var(--picture-unscale)))',
              }}
            >
              <PaneIcon icon={Sun03Icon} size={17} />
            </span>
          </button>,
          overlay,
        )}
      <SegmentedControl
        size="small"
        aria-label={t('pictures.temperature')}
        className="w-full"
        value={light.tone}
        segments={temperatures.map((tone) => ({
          value: tone,
          label: t(`pictures.tones.${tone}`),
          disabled,
        }))}
        onChange={(tone) => setLight({ ...light, tone })}
      />
      <PictureRow className="gap-x-5 px-1">
        {(['power', 'spread'] as const).map((control) => (
          <PictureRange
            key={control}
            label={t(`pictures.${control}`)}
            min={control === 'power' ? 0 : 15}
            max={control === 'power' ? 100 : 150}
            value={light[control]}
            disabled={disabled}
            onChange={(value) => setLight({ ...light, [control]: value })}
          />
        ))}
      </PictureRow>
      <PictureRow className="picture-panel__footer justify-end">
        <Button
          className="mr-auto"
          size="sm"
          variant="ghost"
          disabled={disabled || light === initial}
          onClick={() => setLight(initial)}
        >
          {t('pictures.reset')}
        </Button>
        {ask && (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled || !light.power}
            onClick={() =>
              ask(
                t('pictures.lightPrompt', {
                  tone: t(`pictures.tones.${light.tone}`),
                  x: Math.round(100 * light.x),
                  y: Math.round(100 * light.y),
                  power: light.power,
                  spread: light.spread,
                }),
              )
            }
          >
            <PaneIcon icon={AiMagicIcon} />
            {t('pictures.lightInChat')}
          </Button>
        )}
        <Button
          size="sm"
          disabled={disabled || !light.power}
          onClick={() =>
            preview(async () => {
              checkSize(width, height)
              const surface = new OffscreenCanvas(width, height)
              const ctx = surface.getContext('2d')
              if (!ctx) throw new Error(t('media.pictureUnread', { ns: 'session' }))
              illuminate(ctx, image, light, getComputedStyle(canvas.current!))
              return encode(surface)
            }, t('pictures.relight'))
          }
        >
          {t('pictures.preview')}
        </Button>
      </PictureRow>
    </>
  )
}
