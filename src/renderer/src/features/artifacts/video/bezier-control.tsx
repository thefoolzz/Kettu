import { useTranslation } from 'react-i18next'
import type { Bezier, VideoPoint } from '@shared/video'
import { clamp } from '@shared/video/timing'

export function BezierControl({
  ease,
  change,
}: {
  ease: VideoPoint['ease']
  change: (ease: Bezier) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  if (!Array.isArray(ease)) return null
  const [a, b, c, d] = ease
  const round = (n: number) => clamp(Math.round(n * 100) / 100, 0, 1)
  function move(i: number, x: number, y: number) {
    const next: Bezier = [a, b, c, d]
    next[i] = round(x)
    next[i + 1] = round(y)
    change(next)
  }
  return (
    <div className="kv-bezier">
      <svg viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden>
        <path
          d={`M0 100 L${a * 200} ${100 - b * 100} M200 0 L${c * 200} ${100 - d * 100}`}
          stroke="var(--text-tertiary)"
          strokeDasharray="4 3"
        />
        <path
          d={`M0 100 C${a * 200} ${100 - b * 100} ${c * 200} ${100 - d * 100} 200 0`}
          stroke="var(--video-accent)"
          strokeWidth="2"
          fill="none"
        />
      </svg>
      {[0, 2].map((i) => (
        <button
          type="button"
          key={i}
          aria-label={t('fxBezierPoint', { index: i / 2 + 1 })}
          title={ease[i] + ', ' + ease[i + 1]}
          style={{ left: ease[i] * 100 + '%', top: (1 - ease[i + 1]) * 100 + '%' }}
          className="focus-ring"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            const rect = e.currentTarget.parentElement!.getBoundingClientRect()
            move(i, (e.clientX - rect.left) / rect.width, 1 - (e.clientY - rect.top) / rect.height)
          }}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
            e.preventDefault()
            e.stopPropagation()
            const step = e.shiftKey ? 0.1 : 0.01
            move(
              i,
              ease[i] + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
              ease[i + 1] + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0),
            )
          }}
        />
      ))}
    </div>
  )
}
