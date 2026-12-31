import type { CSSProperties } from 'react'
import { VIDEO_PALETTE } from '@shared/video'
import {
  defaultDirection,
  type TransitionKind,
  type TransitionFields,
} from '@shared/video/transition-catalog'

interface Layers {
  previous?: CSSProperties
  incoming: CSSProperties
  light?: CSSProperties
}

/** The held frame sits underneath the live clip. Both the swatch and the composition sample this function. */
export function transitionStyle(
  kind: TransitionKind,
  t: number,
  direction: TransitionFields['transitionDirection'] = defaultDirection(kind),
  intensity = 65,
  scale = 1,
): Layers {
  if (t >= 1) return { incoming: {} }
  const a = intensity / 100
  const rest = 1 - t
  const peak = Math.sin(t * Math.PI) * a
  const vertical = direction === 'up' || direction === 'down'
  const sign = direction === 'up' || direction === 'left' ? -1 : 1
  const axis = vertical ? 'Y' : 'X'
  const angle = { left: 270, right: 90, up: 0, down: 180 }[direction]
  const move = (n: number) => `translate${axis}(${sign * n * 100}%)`
  const blur = (pixels: number) => `blur(${pixels * peak * scale}px)`
  const reveal = (n: number) => {
    const amount = (1 - n) * 100
    return {
      clipPath: `inset(${direction === 'up' ? amount : 0}% ${direction === 'right' ? amount : 0}% ${direction === 'down' ? amount : 0}% ${direction === 'left' ? amount : 0}%)`,
    }
  }
  const fade = { opacity: t }
  const white = VIDEO_PALETTE.light
  const ink = VIDEO_PALETTE.dark
  switch (kind) {
    case 'dissolve':
      return { incoming: fade }
    case 'dipBlack':
    case 'dipWhite':
    case 'flash':
      return {
        incoming: fade,
        light: {
          background: kind === 'dipBlack' ? ink : white,
          opacity: Math.pow(Math.sin(Math.PI * t), kind === 'flash' ? 12 : 1.6) * (0.35 + a * 0.65),
        },
      }
    case 'wipe':
      return { incoming: reveal(t) }
    case 'softWipe': {
      const width = 5 + a * 65
      const stop = t * (100 + width)
      return {
        incoming: {
          maskImage: `linear-gradient(${angle}deg, ${ink} ${stop - width}%, transparent ${stop}%)`,
        },
      }
    }
    case 'iris':
      return { incoming: { clipPath: `circle(${t * 72}% at center)` } }
    case 'diamond': {
      const side = t * 100
      return {
        incoming: {
          clipPath: `polygon(50% ${50 - side}%, ${50 + side}% 50%, 50% ${50 + side}%, ${50 - side}% 50%)`,
        },
      }
    }
    case 'splitOpen':
      return { incoming: { clipPath: `inset(0 ${50 * rest}%)` } }
    case 'diagonal': {
      const width = 4 + a * 45
      const stop = t * (100 + width)
      return {
        incoming: {
          maskImage: `linear-gradient(${angle + (Math.atan(width / 100) * 180) / Math.PI}deg, ${ink} ${stop - width * rest}%, transparent ${stop - width * rest}%)`,
        },
      }
    }
    case 'blinds': {
      const count = 4 + Math.round(a * 12)
      const step = 100 / count
      return {
        incoming: {
          maskImage: `repeating-linear-gradient(${angle}deg, ${ink} 0% ${t * step}%, transparent ${t * step}% ${step}%)`,
        },
      }
    }
    case 'slide':
      return { incoming: { transform: move(-rest) } }
    case 'pushSlide':
      return { previous: { transform: move(t) }, incoming: { transform: move(-rest) } }
    case 'uncover':
      return { previous: { transform: move(t) }, incoming: reveal(t) }
    case 'parallax':
      return {
        previous: { transform: move(t * a * 0.6) },
        incoming: { transform: move(-rest) + ` scale(${1 + peak * 0.18})` },
      }
    case 'zoomIn':
    case 'zoomOut': {
      const zoom = (kind === 'zoomIn' ? 1 : -1) * a
      return {
        previous: { transform: `scale(${1 + zoom * t * 0.5})` },
        incoming: { ...fade, transform: `scale(${1 - zoom * rest * 0.5})` },
      }
    }
    case 'punch':
    case 'pullBack': {
      const punch = kind === 'punch'
      const zoom = (n: number) => ({ transform: `scale(${1 + n * n * a * 1.4})`, filter: blur(7) })
      return {
        previous: punch ? zoom(t) : undefined,
        incoming: {
          opacity: Math.min(1, Math.max(0, t * 2 - 0.5)),
          ...(punch ? undefined : zoom(rest)),
        },
      }
    }
    case 'blur':
    case 'focusPull':
      return {
        previous: {
          filter: blur(kind === 'blur' ? 14 : 26 * t),
          transform: `scale(${1 + peak * 0.08})`,
        },
        incoming: {
          ...fade,
          filter: blur(kind === 'blur' ? 14 : 26 * rest),
          transform: `scale(${1 + peak * 0.08})`,
        },
      }
    case 'speedBlur':
    case 'whip': {
      const amount = kind === 'whip' ? t ** 3 : t
      const smear = `scale${axis}(${1 + peak * 0.45})`
      return {
        previous: { transform: move(amount) + smear, filter: blur(10) },
        incoming: {
          transform: move(kind === 'whip' ? -(rest ** 3) : -rest) + smear,
          filter: blur(10),
          opacity: kind === 'whip' ? t : 1,
        },
      }
    }
    case 'spin':
      return {
        previous: { transform: `scale(${1 + peak}) rotate(${a * t * 130}deg)` },
        incoming: { ...fade, transform: `scale(${1 + peak}) rotate(${-a * rest * 130}deg)` },
      }
    case 'tilt':
      return {
        previous: {
          transform: move(t) + ` skew${axis}(${sign * peak * 24}deg) scale(${1 + peak * 0.4})`,
        },
        incoming: {
          transform: move(-rest) + ` skew${axis}(${sign * peak * 24}deg) scale(${1 + peak * 0.4})`,
        },
      }
    case 'roll': {
      const rotate = (n: number) =>
        `perspective(${1800 * scale}px) rotate${vertical ? 'X' : 'Y'}(${n * sign * (55 + 35 * a)}deg)`
      return { previous: { transform: rotate(t) }, incoming: { ...fade, transform: rotate(-rest) } }
    }
    case 'lightLeak':
    case 'glowSweep': {
      const wide = kind === 'lightLeak'
      return {
        incoming: fade,
        light: {
          transform: move((t - 0.5) * 2),
          background: `linear-gradient(${angle + 12}deg, transparent ${wide ? 0 : 29}%, ${wide ? VIDEO_PALETTE.orange : white} 50%, transparent ${wide ? 100 : 71}%)`,
          opacity: peak,
          mixBlendMode: 'screen',
        },
      }
    }
    case 'expose': {
      const filter = `brightness(${1 + peak * 3}) saturate(${1 - peak})`
      return { previous: { filter }, incoming: { ...fade, filter } }
    }
    case 'glitch': {
      const jump = Math.sin(Math.floor(t * 11) * 23) * peak
      return {
        previous: { transform: `translateX(${jump * 6}%)` },
        incoming: {
          ...fade,
          transform: `translateX(${-jump * 9}%) skewX(${jump * 6}deg)`,
          filter: `contrast(${1 + peak * 1.2})`,
        },
      }
    }
    case 'chroma':
      return {
        previous: {
          filter: `hue-rotate(${-peak * 145}deg) saturate(${1 + peak * 2})`,
          transform: `translateX(${-peak * 2}%)`,
        },
        incoming: {
          ...fade,
          filter: `hue-rotate(${peak * 145}deg) saturate(${1 + peak * 2})`,
          transform: `translateX(${peak * 2}%)`,
        },
      }
    case 'scan':
      return {
        incoming: reveal(t),
        light: {
          opacity: peak,
          background: `repeating-linear-gradient(${angle}deg, transparent 0% .5%, ${ink} .5% .8%)`,
        },
      }
  }
}
