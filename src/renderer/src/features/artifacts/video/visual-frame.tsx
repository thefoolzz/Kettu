import { memo, useId, type ReactNode, type CSSProperties } from 'react'
import { VIDEO_PALETTE as color, type VideoClip } from '@shared/video'
import type { EffectId, Grade } from '@shared/video/visual-catalog'
import { effectStrength } from '@shared/video/visual-motion'
import { clamp } from '@shared/video/timing'

const fill: CSSProperties = { position: 'absolute', inset: 0 }
const layer: CSSProperties = { ...fill, pointerEvents: 'none' }

const Grain = memo(function Grain({ amount }: { amount: number }) {
  const id = useId()
  return (
    <svg width="100%" height="100%" style={{ ...layer, mixBlendMode: 'overlay', opacity: amount }}>
      <defs>
        <filter id={id} x="0%" y="0%" width="100%" height="100%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.88"
            numOctaves="2"
            stitchTiles="stitch"
          />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <pattern id={id + '-tile'} width="180" height="180" patternUnits="userSpaceOnUse">
          <rect width="180" height="180" filter={`url(#${id})`} />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id}-tile)`} />
    </svg>
  )
})

const GradeFilter = memo(function GradeFilter({ grade, id }: { grade: Grade; id: string }) {
  const {
    exposure = 0,
    temperature = 0,
    tint = 0,
    contrast = 0,
    brightness = 0,
    saturation = 0,
    shadows = 0,
    highlights = 0,
    sharpness = 0,
  } = grade
  const channel = (delta: number) =>
    Array.from({ length: 17 }, (_, i) => {
      const x = i / 16
      const lift = (shadows * (1 - x) ** 3 + highlights * x ** 3) / 280
      const value =
        (x * 2 ** (exposure / 50) - 0.5) * (1 + contrast / 100) + 0.5 + brightness / 160 + lift
      return clamp(value * (1 + delta / 240), 0, 1).toFixed(4)
    }).join(' ')
  const k = sharpness / 240
  return (
    <svg width="0" height="0" style={layer}>
      <defs>
        <filter id={id} colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="table" tableValues={channel(temperature + tint * 0.4)} />
            <feFuncG type="table" tableValues={channel(-tint * 0.8)} />
            <feFuncB type="table" tableValues={channel(-temperature + tint * 0.4)} />
          </feComponentTransfer>
          <feColorMatrix type="saturate" values={String(1 + saturation / 100)} />
          {k > 0 && (
            <feConvolveMatrix
              order="3"
              kernelMatrix={[0, -k, 0, -k, 1 + 4 * k, -k, 0, -k, 0].join(' ')}
              preserveAlpha="true"
            />
          )}
        </filter>
      </defs>
    </svg>
  )
})

function GradeLayer({ grade, children }: { grade: Grade; children: ReactNode }) {
  const id = useId()
  const { vignette = 0, grain = 0 } = grade
  return (
    <>
      <GradeFilter grade={grade} id={id} />
      <div style={{ ...fill, filter: `url(#${id})` }}>{children}</div>
      {vignette > 0 && (
        <div
          style={{
            ...layer,
            background: `radial-gradient(ellipse closest-side, transparent 40%, ${color.dark})`,
            opacity: vignette / 100,
          }}
        />
      )}
      {grain > 0 && <Grain amount={grain / 100} />}
    </>
  )
}

const particles = Array.from({ length: 54 }, (_, i) => ({
  x: (i * 61.8) % 100,
  y: (i * i * 8.31 + i * 31.9) % 100,
  size: ((i * 7.13) % 9) + 2,
  speed: 0.5 + ((i * 2.83) % 1),
}))
type Atmosphere = 'dust' | 'rain' | 'snow' | 'bokeh'
function AtmosphereLayer({ kind, t, amount }: { kind: Atmosphere; t: number; amount: number }) {
  const rain = kind === 'rain'
  const dots = kind === 'bokeh'
  const upward = kind === 'dust' || dots
  return (
    <div
      style={{
        ...layer,
        containerType: 'size',
        overflow: 'hidden',
        opacity: amount,
        mixBlendMode: 'screen',
      }}
    >
      {particles.slice(0, dots ? 12 : 54).map(({ x, y, size, speed }, i) => {
        const delta = t * (rain ? 120 : dots ? 4 : upward ? 12 : 26) * speed
        const top = upward ? 100 - ((y + delta) % 110) : ((y + delta) % 110) - 10
        const left = rain ? (x + 110 - (delta % 110) * 0.08) % 105 : x + Math.sin(t * speed + i) * 4
        return (
          <span
            key={i}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: rain ? 2 : dots ? size * 12 : size,
              height: rain ? size * 9 : dots ? size * 12 : size,
              borderRadius: '50%',
              background: dots && i % 2 ? color.gold : color.light,
              opacity: dots ? 0.34 : 0.45 + 0.38 * Math.sin(i + t * speed),
              transform: `translate(${left}cqw,${top}cqh) ${rain ? 'rotate(10deg)' : ''}`,
              filter: dots ? 'blur(9px)' : undefined,
            }}
          />
        )
      })}
    </div>
  )
}

function effectLayer(kind: EffectId, amount: number, t: number, children: ReactNode) {
  if (amount <= 0)
    return (
      <div style={fill}>
        <div style={fill}>{children}</div>
      </div>
    )
  const style: CSSProperties = {}
  const over: CSSProperties = { ...layer, opacity: amount }
  let overlay: ReactNode
  const wave = Math.sin(2.6 * t)
  switch (kind) {
    case 'soften':
      style.filter = `blur(${amount * 26}px)`
      break
    case 'tiltShift':
      over.backdropFilter = `blur(${amount * 28}px)`
      over.maskImage = 'linear-gradient(black,transparent 39%,transparent 61%, black)'
      break
    case 'trail':
      style.filter = `drop-shadow(${amount * 16}px 0 ${amount * 8}px ${color.blue})`
      over.backdropFilter = `blur(${amount * 9}px)`
      over.transform = `translateX(${amount * wave * 3}%)`
      over.opacity = 0.55 * amount
      break
    case 'glow':
      style.filter = `brightness(${1 + amount * 0.35}) saturate(${1 + amount * 0.32})`
      over.backdropFilter = `blur(${amount * 25}px)`
      over.mixBlendMode = 'screen'
      over.opacity = amount * 0.48
      break
    case 'flare':
      over.background = `radial-gradient(circle at ${62 + 27 * wave}% 19%,${color.light},${color.gold} 3%,transparent 22%),radial-gradient(circle at ${35 - 18 * wave}% 65%,${color.blue},transparent 9%)`
      over.mixBlendMode = 'screen'
      break
    case 'leak':
      over.background = `radial-gradient(ellipse at ${8 + 20 * wave}% 90%,${color.orange}, transparent 58%),linear-gradient(115deg,${color.rose}, transparent 49%)`
      over.mixBlendMode = 'screen'
      break
    case 'sweep': {
      const x = (t % 2) * 85 - 35
      over.background = `linear-gradient(110deg,transparent ${x - 18}%,${color.light} ${x}%,transparent ${x + 18}%)`
      over.mixBlendMode = 'overlay'
      break
    }
    case 'grain':
      overlay = <Grain amount={amount} />
      break
    case 'tube':
      style.filter = `sepia(${amount * 0.8}) contrast(${1 + amount * 0.65})`
      over.background = `radial-gradient(ellipse at center,transparent 42%,${color.dark}),repeating-linear-gradient(transparent 0 4px,${color.dark} 4px 6px)`
      break
    case 'tape':
      style.filter = `saturate(${1 - amount * 0.65}) blur(${amount * 2}px)`
      over.background = `linear-gradient(transparent 45%,${color.shade} 49%,${color.light} 50%,transparent 54%)`
      over.transform = `translateY(${((t % 3) / 3) * 110 - 55}%)`
      break
    case 'scanlines':
      over.background = `repeating-linear-gradient(transparent 0 5px,${color.dark} 5px 8px)`
      over.backgroundPositionY = `${t * 22}px`
      break
    case 'glitch': {
      const at = (Math.floor(t * 9) * 37) % 90
      over.clipPath = `inset(${at}% 0 ${90 - at}% 0)`
      over.backdropFilter = 'hue-rotate(120deg) invert(1)'
      over.transform = `translateX(${wave * amount * 5}%)`
      break
    }
    case 'rgb':
      style.filter = `drop-shadow(${amount * 12}px 0 0 ${color.rose}) drop-shadow(${-amount * 12}px 0 0 ${color.mint})`
      over.background = `linear-gradient(100deg,${color.rose},transparent 48%,${color.mint})`
      over.mixBlendMode = 'color'
      break
    case 'rain':
    case 'snow':
    case 'bokeh':
    case 'dust':
      overlay = <AtmosphereLayer kind={kind} t={t} amount={amount} />
      break
    case 'shake':
      style.transform = `scale(${1 + 0.08 * amount}) translate(${Math.sin(t * 41) * amount * 3}%,${Math.cos(t * 55) * amount * 2}%)`
      break
    case 'breathing':
      style.transform = `scale(${1 + (1 - wave) * amount * 0.09})`
      break
    case 'zoom':
      style.transform = `scale(${1 + amount * 0.6 * (1 - Math.exp(-t))})`
      break
    case 'circle':
      style.clipPath = `circle(${75 - 60 * amount}% at 50% 50%)`
      break
    case 'rectangle':
      style.clipPath = `inset(${amount * 29}% round ${amount * 10}%)`
      break
    case 'gradient':
      style.maskImage = `linear-gradient(black ${100 - amount * 90}%,transparent)`
      break
    case 'feather':
      style.maskImage = `radial-gradient(ellipse,black ${100 - amount * 95}%,transparent)`
      break
    case 'cinemascope':
      style.clipPath = `inset(${amount * 21}% 0)`
      break
  }
  return (
    <div style={{ ...fill, isolation: 'isolate' }}>
      <div style={{ ...fill, ...style }}>{children}</div>
      {overlay ?? ((over.background || over.backdropFilter) && <div style={over} />)}
    </div>
  )
}

export function VisualFrame({
  clip,
  frame,
  fps,
  children,
}: {
  clip: Pick<VideoClip, 'effects' | 'grade' | 'duration'>
  frame: number
  fps: number
  children: ReactNode
}) {
  let content = children
  if (clip.grade && Object.keys(clip.grade).length)
    content = <GradeLayer grade={clip.grade}>{content}</GradeLayer>
  for (const effect of clip.effects ?? []) {
    const local = frame - (effect.from ?? 0)
    const inactive =
      effect.disabled || local < 0 || (effect.duration !== undefined && local >= effect.duration)
    const value = inactive ? 0 : effectStrength(effect, local)
    content = effectLayer(effect.kind, value / 100, local / fps, content)
  }
  return content
}
