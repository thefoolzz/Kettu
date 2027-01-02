import type { CSSProperties, ReactElement } from 'react'
import { VIDEO_PALETTE } from '@shared/video'
import { dimensionPaint, type dimensionLayouts } from '@shared/video/dimension-layouts'
import { sceneColors } from '@shared/video/scenes'
import { reveal, typeSize, type MotionArtworkProps } from './scene-motion'

type Geometry = Pick<MotionArtworkProps, 'progress' | 'seconds'> & ReturnType<typeof sceneColors>
const paint = { ...VIDEO_PALETTE, ...dimensionPaint }
const full = { position: 'absolute', inset: 0 } as const
const round = { ...full, borderRadius: '50%' }
const { sin, cos, PI } = Math

function square(x: number, y: number, width: string): CSSProperties {
  return {
    position: 'absolute',
    left: x + '%',
    top: y + '%',
    width,
    aspectRatio: 1,
    translate: '-50% -50%',
  }
}

function layers(count: number, style: (index: number) => CSSProperties) {
  return Array.from({ length: count }, (_, i) => (
    <div key={i} style={{ position: 'absolute', ...style(i) }} />
  ))
}

function Prism({ base, glow, accent, progress, seconds }: Geometry) {
  const rays = [paint.blue, paint.cyan, accent, paint.violet, paint.rose, paint.orange]
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse at 70% 42%, ${glow} 12%, ${base} 59%, ${paint.dark})`,
        }}
      />
      <div
        style={{
          ...square(74, 46, 'min(100cqw, 122cqh)'),
          transform: `rotate(${-13 + 5 * sin(seconds * 0.84)}deg)`,
        }}
      >
        {layers(rays.length, (i) => ({
          left: '-55%',
          top: '47%',
          width: '180%',
          height: '6%',
          transformOrigin: '70% 50%',
          background: `linear-gradient(transparent, ${rays[i]}c4, transparent)`,
          transform: `rotate(${(i - 3) * 4 * reveal(progress)}deg) scaleX(${0.34 + 0.66 * reveal(progress)})`,
        }))}
        {layers(rays.length, (i) => {
          const delay = i * 0.07
          const slide = 1 - reveal(progress, delay, delay + 0.65)
          const offset = (i - 2.5) * 8.3
          const color = rays[i]
          return {
            left: 34 + offset + '%',
            top: '20%',
            width: '32%',
            height: '60%',
            borderRadius: '2cqmin',
            background: `linear-gradient(127deg, ${paint.light}e3, ${color}66 8%, ${base}a0 31%, ${color}b3 56%, ${base}af 80%, ${paint.light}db)`,
            border: '0.24cqmin solid ' + paint.light + 'b0',
            boxShadow: `inset 0.8cqmin 0 0.4cqmin ${color}, inset -1.3cqmin 0 0.5cqmin ${color}ac, 0.5cqmin 0.8cqmin 0.2cqmin ${base}bb`,
            transform: `skewY(27deg) translateY(${offset * 0.75 + 4 * sin(i * 0.65 + seconds * 1.34) + (i % 2 ? 1 : -1) * slide * 85}%)`,
          }
        })}
      </div>
      <div
        style={{
          ...full,
          background: `linear-gradient(42deg, ${base} 18%, ${base}91 36%, transparent 61%)`,
        }}
      />
    </>
  )
}

function Atrium({ base, glow, accent, ink, progress, seconds }: Geometry) {
  const entry = reveal(progress)
  const shade = `repeating-linear-gradient(90deg, ${ink} 0 8%, ${accent} 8% 12%)`
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(125deg, ${base} 52%, ${glow} 120%)` }} />
      <div
        style={{
          ...square(61, 76, '104cqmin'),
          transform: `translateX(${2 * sin(seconds * 0.7)}%)`,
        }}
      >
        <div
          style={{
            ...full,
            clipPath: 'polygon(7% 56%, 91% 56%, 134% 78%, 49% 92%)',
            background: ink + '30',
          }}
        />
        <div style={{ ...full, transform: `translateY(${(1 - entry) * 43}%)` }}>
          <div
            style={{
              ...full,
              background: `linear-gradient(100deg, ${paint.cream}, ${paint.light})`,
              clipPath: 'polygon(7% 19%, 49% 0, 91% 19%, 49% 39%)',
            }}
          />
          {[false, true].map((lit, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: lit ? '49%' : '7%',
                top: '29%',
                width: '42%',
                height: '39%',
                transform: lit ? 'skewY(-25.5deg)' : 'skewY(25.5deg)',
                background: lit ? paint.cream : accent,
              }}
            >
              {layers(3, (j) => ({
                left: 6 + j * 31 + '%',
                top: '22%',
                width: '26%',
                bottom: 0,
                borderRadius: '50% 50% 0 0 / 25% 25% 0 0',
                background: lit ? `linear-gradient(60deg, ${glow}, ${ink} 61%)` : ink,
                boxShadow: `inset ${lit ? -1 : 1}cqmin 0 0 ${lit ? glow : paint.clay}`,
                transformOrigin: 'bottom',
                transform: `scaleY(${reveal(progress, 0.06 + j * 0.08, 0.82 + j * 0.08)})`,
              }))}
            </div>
          ))}
          <div
            style={{
              ...full,
              background: `linear-gradient(125deg, ${ink} 28%, ${accent} 53%)`,
              clipPath: 'polygon(28% 19%, 49% 9%, 70% 19%, 49% 29%)',
            }}
          />
          <div
            style={{
              ...full,
              background: shade,
              clipPath: 'polygon(28% 19%,49% 9%,49% 19%,39% 24%)',
            }}
          />
        </div>
        {layers(7, (i) => ({
          left: 49 + i * 3 + '%',
          top: 64 + i * 3.3 + '%',
          width: '42%',
          height: '4%',
          background: `linear-gradient(${base} 52%, ${accent} 52%)`,
          transform: `skewY(-25.5deg) translateX(${95 * (1 - reveal(progress, i * 0.06, 0.6 + i * 0.06))}%)`,
        }))}
      </div>
    </>
  )
}

function Tunnel({ accent, ink, base, glow, seconds, progress }: Geometry) {
  const speed = seconds * 0.29 + reveal(progress) * 0.31
  return (
    <>
      <div
        style={{
          ...full,
          background: `repeating-conic-gradient(from 15deg, ${ink}55 0 0.14deg, transparent 0.14deg 15deg), radial-gradient(ellipse closest-side, ${base}, ${base} 44%, ${glow} 250%)`,
        }}
      />
      {layers(12, (i) => {
        const depth = (i / 12 + speed) % 1
        const edge = i % 4 === 0 ? accent : ink + 'a8'
        return {
          ...full,
          border: '0.42cqmin solid ' + edge,
          borderRadius: '4cqmin',
          boxShadow: `0 0 2cqmin ${edge},inset 0 0 2cqmin ${edge}`,
          transform: `scale(${0.12 * Math.pow(10, depth)}) rotate(${sin(seconds * 0.74 + depth) * 6 * depth}deg)`,
          opacity: sin(depth * PI),
        }
      })}
      {layers(8, (i) => {
        const depth = (seconds * 0.56 + i * 0.37) % 1
        return {
          ...square(50, 50, '1.6cqmin'),
          borderRadius: '50%',
          background: accent,
          boxShadow: '0 0 3cqmin 0.8cqmin ' + accent,
          transform: `rotate(${15 + i * 45}deg) translateX(${depth * depth * 102}cqmin) scaleX(${1 + 4 * depth})`,
          opacity: sin(PI * depth),
        }
      })}
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse closest-side, ${base} 30%, ${base}f5 54%, transparent 93%)`,
        }}
      />
    </>
  )
}

function Tide({ base, glow, accent, ink, progress, seconds }: Geometry) {
  const surf = [glow, paint.light, paint.cyan, paint.blue, paint.marine, accent, ink]
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(${base} 26%, ${glow})` }} />
      {layers(surf.length, (i) => {
        const moving = sin(seconds * 0.84 + i * 0.87)
        const entry = reveal(progress, i * 0.055, 0.65 + i * 0.055)
        return {
          left: i % 2 ? '-40%' : '-67%',
          top: 44 + i * 7.4 + '%',
          width: '207%',
          height: '73%',
          borderRadius: i % 2 ? '60% 40% 0 0' : '35% 70% 0 0',
          background: `linear-gradient(114deg, ${surf[i]}, ${surf[i + 1] ?? paint.indigo})`,
          boxShadow: `inset 0 0.45cqmin 0 ${paint.light}8c,0 -2cqmin 4cqmin ${ink}24`,
          transform: `translate(${11 * moving}%, ${(1 - entry) * 60 + moving * 4}%) rotate(${(i % 2 ? 8 : -6) + 2 * moving}deg)`,
        }
      })}
    </>
  )
}

function Stars({ ink }: Pick<Geometry, 'ink'>) {
  const dust = (size: number, radius: number) =>
    `radial-gradient(${ink} ${radius}cqmin, transparent ${radius * 1.7}cqmin) 0 0 / ${size}cqmin ${size * 0.77}cqmin`
  return (
    <div
      style={{
        ...full,
        background: [dust(17, 0.12), dust(29, 0.23), dust(9, 0.09)].join(','),
        opacity: 0.7,
        transform: 'rotate(-18deg) scale(1.6)',
      }}
    />
  )
}

function Corona({ base, glow, accent, ink, progress, seconds }: Geometry) {
  const entry = reveal(progress)
  const phase = sin(1.12 * seconds)
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(circle closest-side, ${glow}, ${paint.dark} 155%)`,
        }}
      />
      <Stars ink={ink} />
      <div
        style={{
          ...square(50, 50, '75cqmin'),
          borderRadius: '50%',
          background: ink,
          boxShadow: `0 0 1cqmin 0.5cqmin ${ink},0 0 4cqmin 1.6cqmin ${accent},0 0 19cqmin 4cqmin ${paint.orange}db`,
        }}
      >
        <div
          style={{
            ...round,
            inset: '-38%',
            background: `repeating-conic-gradient(${accent} 0 0.08deg,transparent 0.3deg 1.48deg)`,
            maskImage: `radial-gradient(${ink} 40%, transparent 64%)`,
            transform: `rotate(${4 * seconds}deg)`,
          }}
        />
        <div
          style={{
            ...round,
            background: `radial-gradient(circle at 70% 23%, ${base}, ${paint.dark} 76%)`,
            transform: `translate(${(entry - 1) * 61 + phase * 2}%,1.4%) scale(1.012)`,
          }}
        />
        <div
          style={{
            ...square(81, 11, '4%'),
            background: ink,
            borderRadius: '50%',
            boxShadow: `0 0 2cqmin 1.4cqmin ${ink},0 0 7cqmin 2cqmin ${paint.orange}`,
            transform: `scale(${1.1 + 0.56 * phase})`,
            opacity: entry,
          }}
        />
      </div>
    </>
  )
}

function Coil({ base, accent, glow, ink, progress, seconds }: Geometry) {
  const metal = `conic-gradient(from 45deg,${paint.indigo},${paint.rose},${accent},${paint.light},${paint.iris},${paint.cyan},${paint.indigo},${paint.blue},${paint.indigo})`
  return (
    <>
      <div
        style={{
          ...full,
          background: `linear-gradient(30deg, ${paint.indigo}, ${base} 48%, ${glow})`,
        }}
      />
      <div
        style={{
          ...square(49, 66, 'min(95cqw, 77cqh)'),
          transform: `rotate(${26 + sin(seconds * 1.32) * 8}deg)`,
        }}
      >
        {layers(15, (i) => {
          const turn = i * 0.38 + seconds * 2.36
          const entry = reveal(progress, i * 0.035, 0.46 + i * 0.035)
          return {
            left: '15%',
            top: i * 4.8 + '%',
            width: '70%',
            height: '32%',
            borderRadius: '50%',
            background: `radial-gradient(ellipse closest-side, transparent 0 29%, ${paint.indigo} 33%, transparent 36%), ${metal}`,
            boxShadow: `inset 0 -0.9cqmin 0.1cqmin ${paint.indigo}bc, inset 0 0.36cqmin 0 ${paint.light}ca`,
            maskImage: `radial-gradient(ellipse closest-side, transparent 32%, ${ink} 34%)`,
            transform: `translate(${17 * sin(turn) + (1 - entry) * 85}%, ${5 * cos(turn)}%) rotate(${12 * cos(turn)}deg) scale(${entry})`,
          }
        })}
      </div>
    </>
  )
}

function Pleats({ base, glow, accent, ink, seconds, progress }: Geometry) {
  const folds = [
    [15, 10, 113, paint.cream, glow],
    [79, 4, 87, paint.coral, paint.clay],
    [24, 65, 74, accent, ink],
    [5, 66, 79, base, paint.cream],
  ] as const
  return (
    <>
      {folds.map(([x, y, size, light, dark], i) => {
        const turn = (1 - reveal(progress, i * 0.07, 0.75 + i * 0.07)) * 69 + 4.5 * sin(seconds + i)
        return (
          <div
            key={x}
            style={{
              ...square(x, y, size + 'cqmin'),
              borderRadius: '50%',
              background: `repeating-conic-gradient(${light} 0deg, ${dark} 9deg, ${light} 10deg)`,
              boxShadow: `-1cqmin 1.3cqmin 2cqmin ${ink}3f`,
              transform: `rotate(${i % 2 ? turn : -turn}deg) scale(${1 - turn / 172})`,
            }}
          >
            <div
              style={{
                ...round,
                background: `radial-gradient(circle closest-side, ${dark} 4%, ${light} 4.5% 6%, ${ink}33 6.4%, transparent 61%, ${paint.light}45)`,
              }}
            />
          </div>
        )
      })}
      <div
        style={{ ...full, background: `linear-gradient(318deg, ${base} 27%, transparent 52%)` }}
      />
    </>
  )
}

function Pearl({ base, accent, glow, progress, seconds }: Geometry) {
  const drops = [
    [8, 27, 53],
    [24, 81, 28],
    [5, 65, 7],
    [83, 24, 35],
    [61, 10, 11],
    [85, 83, 50],
    [94, 53, 8],
    [43, 87, 6],
    [67, 68, 4],
  ]
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse at 75% 54%, ${paint.light}, transparent 60%),linear-gradient(150deg, ${glow}, ${base} 55%, ${paint.rose}62)`,
        }}
      />
      {drops.map(([x, y, size], i) => {
        const float = seconds * 0.8 + i * 1.6
        const height = (1 - reveal(progress, i * 0.055, 0.5 + i * 0.055)) * 47
        return (
          <div
            key={x + '-' + y}
            style={{
              ...square(x, y, size + 'cqmin'),
              borderRadius: '50%',
              background: `radial-gradient(ellipse at 28% 18%, ${paint.light} 0 4%, transparent 12%), radial-gradient(ellipse at 70% 86%, ${paint.cyan}c4, transparent 35%), radial-gradient(circle closest-side at 54% 44%,transparent 18%,${base}65 75%,${paint.light} 116%),conic-gradient(from 45deg,${glow},${paint.rose}a8,${paint.gold},${paint.light}aa,${glow})`,
              boxShadow: `inset 0.7cqmin 0.6cqmin 1.6cqmin ${paint.light}, inset -0.5cqmin -0.4cqmin 0.6cqmin ${accent}33, 2.6cqmin 3.2cqmin 4.5cqmin ${accent}25`,
              transform: `translate(${1.8 * cos(float)}cqmin, ${height + 2.5 * sin(float)}cqmin)`,
            }}
          >
            <div
              style={{
                ...round,
                inset: '6% 8% 16% 6%',
                borderTop: '0.84cqmin solid ' + paint.light,
                opacity: 0.78,
                transform: `rotate(${-20 + 12 * cos(float)}deg)`,
              }}
            />
          </div>
        )
      })}
    </>
  )
}

function Helix({ base, glow, accent, ink, progress, seconds }: Geometry) {
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse farthest-side at 37% 25%, ${glow}, ${base})`,
        }}
      />
      <div style={{ ...full, transform: 'rotate(-5deg)' }}>
        {Array.from({ length: 21 }, (_, i) => {
          const phase = i * 0.45 - seconds * 2.13
          const entry = reveal(progress, i * 0.025, 0.49 + i * 0.025)
          const spread = sin(phase) * entry
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: i * 5 + '%',
                top: '12%',
                height: '34%',
                width: '0.65cqmin',
                opacity: entry,
              }}
            >
              <div
                style={{
                  ...full,
                  background: `linear-gradient(${accent}, ${paint.blue}88, ${paint.rose})`,
                  transform: `scaleY(${spread})`,
                }}
              />
              {layers(2, (strand) => {
                const side = strand === 0 ? -1 : 1
                const color = strand === 0 ? accent : paint.rose
                const depth = side * cos(phase)
                return {
                  ...square(50, 50, 'min(4.8cqw, 7cqmin)'),
                  borderRadius: '50%',
                  background: `radial-gradient(circle at 31% 24%, ${ink}, ${color} 30%, ${base} 110%)`,
                  boxShadow: '0 0 2cqmin ' + color + '66',
                  opacity: 0.8 + depth * 0.2,
                  transform: `translateY(${17 * side * spread}cqh) scale(${0.86 + 0.24 * depth})`,
                }
              })}
            </div>
          )
        })}
      </div>
    </>
  )
}

function Loom({ base, accent, glow, ink, seconds, progress }: Geometry) {
  const threads = [accent, paint.cobalt, glow, paint.coral, ink, paint.cream]
  const pitch = 12
  const grain = (angle: number) =>
    `repeating-linear-gradient(${angle}deg, transparent 0 0.4cqmin, ${base}6b 0.4cqmin 0.53cqmin)`
  return (
    <>
      <div style={{ ...full, background: grain(0) }} />
      <div
        style={{ ...full, inset: '-8%', transform: `rotate(${-7 + 2 * sin(seconds * 0.76)}deg)` }}
      >
        {[false, true].map((across, index) => (
          <div key={index} style={full}>
            {layers(8, (i) => {
              const color = threads[(i * 2 + index) % threads.length]
              const offset = i * pitch + 3 + '%'
              const stripe = pitch - 1 + '%'
              const weave = `repeating-linear-gradient(90deg, ${ink} ${3 + (i % 2) * pitch}% ${3 + ((i % 2) + 1) * pitch}%, transparent ${3 + ((i % 2) + 1) * pitch}% ${3 + ((i % 2) + 2) * pitch}%)`
              const direction = i % 2 ? 1 : -1
              const entry = reveal(progress, i * 0.047, 0.63 + i * 0.047)
              return {
                left: across ? 0 : offset,
                top: across ? offset : 0,
                width: across ? '100%' : stripe,
                height: across ? stripe : '100%',
                background: `${grain(across ? 0 : 90)},linear-gradient(${across ? 0 : 90}deg, ${paint.dark}44, transparent 15% 86%, ${paint.light}52),${color}`,
                maskImage: across ? weave : undefined,
                transform: `translate${across ? 'X' : 'Y'}(${direction * (1 - entry) * 111}%)`,
              }
            })}
          </div>
        ))}
      </div>
      <div
        style={{
          ...full,
          inset: '28% 9%',
          background: base,
          boxShadow: `0 1cqmin 3cqmin ${ink}40`,
          transform: `scaleX(${reveal(progress, 0.1, 0.72)})`,
        }}
      />
      <div
        style={{
          ...full,
          inset: '30% 11%',
          border: '0.2cqmin solid ' + accent,
          opacity: reveal(progress, 0.45),
        }}
      />
    </>
  )
}

function Portal({ base, ink, accent, glow, progress, seconds }: Geometry) {
  const stone = [glow, base, paint.cream, accent]
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(85deg, ${base} 44%, ${glow})` }} />
      {layers(4, (i) => {
        const rise = 1 - reveal(progress, i * 0.09, 0.72 + i * 0.09)
        return {
          right: -10 + i * 7 + '%',
          top: 8 + i * 7 + '%',
          bottom: 0,
          width: 72 - i * 11 + '%',
          borderRadius: '50% 50% 0 0 / 44% 44% 0 0',
          background: stone[i],
          boxShadow: `inset 2cqmin 0 2.4cqmin ${ink}26, inset 0 0.35cqmin 0.1cqmin ${paint.light}`,
          transform: `translate(${2.5 * cos(seconds * 0.64 + i * 0.4)}%, ${rise * 77}%)`,
        }
      })}
      <div
        style={{
          ...full,
          inset: '36% 13% 0 54%',
          borderRadius: '50% 50% 0 0 / 45% 45% 0 0',
          overflow: 'hidden',
          background: `linear-gradient(${paint.blue},${paint.cream} 56%, ${paint.orange} 56% 59%, ${paint.dune} 59%)`,
          opacity: reveal(progress, 0.39),
        }}
      >
        <div
          style={{
            ...square(48, 31, '42%'),
            borderRadius: '50%',
            background: paint.light,
            boxShadow: `0 0 4cqmin 2cqmin ${paint.gold}`,
            transform: `translateY(${7 * sin(seconds)}%)`,
          }}
        />
      </div>
      <div
        style={{ ...full, background: `linear-gradient(45deg, ${base} 35%, transparent 62%)` }}
      />
    </>
  )
}

function Pulse({ base, ink, glow, accent, progress, seconds }: Geometry) {
  const kick = Math.exp(-6 * (((seconds * 128) / 60) % 1))
  const shine = `conic-gradient(${paint.dark},${glow},${paint.dark},${accent}b8,${paint.dark},${glow},${paint.dark})`
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse at 50% 27%, ${glow}, ${paint.dark} 76%)`,
        }}
      />
      <div
        style={{
          ...square(50, 31, 'min(123cqw, 93cqh)'),
          borderRadius: '50%',
          background: shine,
          transform: `scale(${0.81 + 0.17 * reveal(progress) + kick * 0.09})`,
        }}
      >
        <div
          style={{
            ...round,
            background: `repeating-radial-gradient(circle closest-side, ${base}a3 0 1.4%, ${paint.dark}d4 1.5% 1.95%,transparent 2.05% 2.5%)`,
          }}
        />
        {layers(7, (i) => ({
          ...round,
          inset: i * 3.7 + '%',
          border: '0.36cqmin solid ' + accent,
          boxShadow: `0 0 1.2cqmin ${accent}`,
          opacity: 0.37 + 0.41 * cos(i * 0.79 - seconds * 8.4) + 0.2 * kick,
          transform: `scale(${1 + 0.015 * sin(i * 0.92 - seconds * 7)})`,
        }))}
        <div
          style={{
            ...round,
            inset: '28%',
            background: `radial-gradient(circle at 42% 19%, ${ink}, ${accent} 15%, ${glow} 43%, ${paint.dark} 83%, ${accent})`,
            boxShadow: `0 1cqmin 1cqmin 1cqmin ${paint.dark},0 0 2cqmin ${accent}`,
            transform: `scale(${0.94 + kick * 0.13})`,
          }}
        />
      </div>
      <div
        style={{
          ...full,
          background: `linear-gradient(transparent 40%, ${base} 73%, ${paint.dark})`,
        }}
      />
    </>
  )
}

function Tiles({ base, accent, ink, glow, seconds, progress }: Geometry) {
  const colors = [paint.coral, ink, base, accent, paint.indigo, glow]
  return (
    <>
      {layers(20, (i) => {
        const tile = i % 5
        const dark = colors[i % colors.length]
        const bright = colors[(i + 2) % colors.length]
        const delay = ((i % 4) + (i % 3)) * 0.07
        const entry = reveal(progress, delay, delay + 0.58)
        const turn = PI * seconds * 0.58 + i
        const style = [
          `radial-gradient(circle farthest-side at 0 100%, ${bright} 99%, transparent)`,
          `linear-gradient(45deg, ${bright} 50%, transparent 50%)`,
          `radial-gradient(ellipse closest-side, ${bright} 83%, transparent 84%)`,
          `repeating-linear-gradient(135deg, ${bright} 0 9%, transparent 9% 18%)`,
          `radial-gradient(ellipse at 50% 100%, ${bright} 65%, transparent 66%)`,
        ]
        return {
          left: (i % 4) * 25 + '%',
          top: Math.floor(i / 4) * 20 + '%',
          width: '25.1%',
          height: '20.1%',
          background: `${style[tile]}, ${dark}`,
          transform: `rotateY(${(1 - entry) * 90 + 13 * sin(turn)}deg) rotate(${i % 2 ? 180 : 0}deg)`,
        }
      })}
      <div
        style={{
          ...full,
          inset: '20% 0 40% 25%',
          background: base,
          transformOrigin: 'left',
          transform: `scaleX(${reveal(progress, 0, 0.44)})`,
        }}
      />
    </>
  )
}

function Xray({ ink, base, accent, glow, progress, seconds }: Geometry) {
  const board = (turn: number) =>
    `linear-gradient(${turn}deg,${accent}1a 0.12cqmin, transparent 0.12cqmin) 0 0 / 5cqmin 5cqmin`
  const grid = `radial-gradient(${ink} 24%,transparent 29%) 0 0 / 2.5% 4.8%`
  const parts = [glow, ink, accent, paint.orange, paint.cream, ink, paint.marine]
  return (
    <>
      <div
        style={{
          ...full,
          background: `${board(0)},${board(90)},radial-gradient(circle at 70% 52%, ${glow}ca, ${base} 50%)`,
        }}
      />
      <div
        style={{
          ...square(74, 50, '88cqmin'),
          transform: `rotate(-12deg) translateY(${sin(seconds) * 2}%)`,
        }}
      >
        <div style={{ ...full, inset: '-18% 50%', borderLeft: '0.25cqmin dashed ' + accent }} />
        {layers(parts.length, (i) => {
          const color = parts[i]
          const open = reveal(progress, (6 - i) * 0.06, 0.64 + (6 - i) * 0.06)
          return {
            left: '17%',
            top: '36%',
            width: '66%',
            height: '28%',
            borderRadius: '50%',
            background:
              i === 6
                ? `${grid},linear-gradient(120deg, ${glow}, ${color})`
                : `radial-gradient(ellipse closest-side, ${ink},${glow} 38%,${color} 42% 89%,${ink} 93%,${color} 96%)`,
            border: '0.24cqmin solid ' + ink,
            boxShadow: `0 0.7cqmin 0 ${color}, 0 2.3cqmin 0 ${ink},0 3.5cqmin 1.8cqmin ${ink}40`,
            transform: `translateY(${(3 - i) * (11 + 30 * open) + 4 * cos(seconds * 1.7 + i)}%)`,
          }
        })}
      </div>
      <div
        style={{
          ...full,
          background: `linear-gradient(90deg, ${base} 17%, ${base}a9 38%, transparent 60%)`,
        }}
      />
    </>
  )
}

function Field({ base, accent, glow, seconds, progress }: Geometry) {
  const sweep = reveal(progress)
  const colors = [accent, paint.rose, paint.cyan, paint.violet]
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse, ${glow}, ${base} 54%, ${paint.dark})`,
        }}
      />
      <div
        style={{
          ...square(50, 50, '123cqmin'),
          transform: `rotate(${seconds * 12}deg) scale(${0.7 + 0.3 * sweep})`,
        }}
      >
        {layers(36, (i) => {
          const angle = i * 10
          const factor = 0.94 + sin((i * PI) / 9 + seconds * 1.48) * 0.14
          const color = colors[Math.floor(i / 9)]
          return {
            ...round,
            inset: '30% 49% 30% 8%',
            border: '0.22cqmin solid ' + color,
            boxShadow: `inset 0 0 1.3cqmin ${color}44`,
            transformOrigin: '98% 50%',
            transform: `rotate(${angle * sweep}deg) scale(${factor},${factor * 0.69})`,
            opacity: 0.73,
          }
        })}
        <div
          style={{
            ...round,
            inset: '23%',
            background: `radial-gradient(${base} 51%, transparent 71%)`,
          }}
        />
        {layers(7, (i) => ({
          ...square(50, 50, '1.2%'),
          borderRadius: '50%',
          background: paint.light,
          boxShadow: `0 0 2cqmin 0.7cqmin ${colors[i % 4]}`,
          transform: `rotate(${51 * i + seconds * 42}deg) translateX(${43 + 9 * sin(seconds * 1.2 + i)}cqmin)`,
        }))}
      </div>
    </>
  )
}

function Terrain({ base, ink, accent, glow, progress, seconds }: Geometry) {
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(135deg, ${glow}, ${base} 65%)` }} />
      <div
        style={{ ...square(26, 63, '114cqmin'), transform: `rotate(${-26 + seconds * 1.25}deg)` }}
      >
        {layers(18, (i) => {
          const inked = i % 4 === 0
          const delay = i * 0.024
          return {
            ...full,
            inset: i * 2.38 + '%',
            borderRadius: '49% 44% 32% 47% / 59% 33% 40% 51%',
            border: inked ? '0.42cqmin solid ' + accent : '0.18cqmin solid ' + ink + '95',
            background: inked ? base + '7e' : base + '36',
            boxShadow: '0 0.72cqmin 0.45cqmin ' + ink + '27',
            transform: `rotate(${i * 9 + 4 * sin(i / 4 + seconds * 0.9)}deg) translate(${3 * cos(i / 5)}%,${i * 0.41}%) scale(${reveal(progress, delay, delay + 0.56)})`,
          }
        })}
      </div>
      <div
        style={{ ...full, background: `linear-gradient(221deg, ${base} 26%, transparent 57%)` }}
      />
      {[
        [15, 45],
        [32, 63],
        [53, 79],
      ].map(([x, y], i) => (
        <div
          key={x}
          style={{
            ...square(x, y, '3cqmin'),
            borderRadius: '50%',
            background: paint.coral,
            boxShadow: `0 0 0 0.6cqmin ${base},0 0 0 1cqmin ${accent},0 0 0 2.4cqmin ${ink}25`,
            transform: `scale(${reveal(progress, i * 0.12, 0.72 + i * 0.12) * (1 + 0.13 * sin(seconds * 3 + i))})`,
          }}
        />
      ))}
    </>
  )
}

function Cradle({ base, ink, accent, glow, seconds, progress }: Geometry) {
  const phase = cos(seconds * PI)
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(158deg, ${glow}, ${base} 74%)` }} />
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: '50%',
          width: '61cqmin',
          height: '51%',
          transform: `translate(-50%, ${(reveal(progress) - 1) * 24}%)`,
        }}
      >
        {Array.from({ length: 5 }, (_, i) => {
          const angle = i === 0 ? Math.max(0, phase) : i === 4 ? Math.min(0, phase) : 0
          const material = i === 0 || i === 4 ? paint.coral : paint.cream
          return (
            <div
              key={i}
              style={{
                ...full,
                left: i * 20 + '%',
                width: '20%',
                transformOrigin: 'top',
                transform: `rotate(calc(${angle} * atan2(18cqmin, 51cqh)))`,
              }}
            >
              <div style={{ ...full, left: '48%', width: '3%', background: ink }} />
              <div
                style={{
                  ...square(50, 100, '100%'),
                  borderRadius: '50%',
                  background: `radial-gradient(circle at 28% 19%, ${paint.light}, ${material} 30%, ${accent} 65%, ${ink} 80%, ${base} 96%)`,
                  boxShadow: `0 3.4cqmin 2.8cqmin ${ink}24`,
                }}
              />
            </div>
          )
        })}
      </div>
    </>
  )
}

function Aurora({ base, ink, glow, accent, progress, seconds }: Geometry) {
  const sky = [paint.cyan, accent, paint.violet]
  return (
    <>
      <div
        style={{
          ...full,
          background: `linear-gradient(${paint.dark}, ${base} 39%, ${glow} 73%, ${accent} 97%)`,
        }}
      />
      <Stars ink={ink} />
      {layers(sky.length, (i) => {
        const color = sky[i]
        const haze = `linear-gradient(transparent, ${color}52 61%, ${color} 79%,transparent 83%)`
        const drape = `repeating-linear-gradient(88deg, ${color}19 0 0.8%, transparent 0.8% 1.4%)`
        return {
          top: i * 13 - 42 + '%',
          left: '-25%',
          width: '151%',
          height: '93%',
          background: `${drape},${haze}`,
          maskImage: `radial-gradient(ellipse farthest-side at 54% 0, transparent 36%, ${ink} 67%, ${ink} 82%, transparent 88%)`,
          transform: `translate(${13 * sin(i + seconds * 0.43)}%, ${(1 - reveal(progress, i * 0.08, 0.79 + i * 0.08)) * -46}%) skewY(${-13 + 10 * cos(i + seconds * 0.62)}deg)`,
          opacity: 0.67,
        }
      })}
      <div
        style={{
          ...full,
          clipPath:
            'polygon(0 68%,11% 78%,17% 71%,27% 76%,43% 64%,58% 76%,71% 70%,84% 75%,92% 65%,100% 69%,100% 100%,0 100%)',
          background: `linear-gradient(${glow} 60%, ${paint.dark} 78%)`,
        }}
      />
    </>
  )
}

function Radial({ base, ink, glow, accent, progress, seconds }: Geometry) {
  const colors = [accent, paint.gold, paint.rose, paint.cyan]
  return (
    <>
      <div
        style={{
          ...square(67, 35, '88cqmin'),
          borderRadius: '50%',
          transform: `rotate(${-6 + 4 * seconds}deg)`,
          background: `repeating-conic-gradient(${ink}a7 0 0.38deg,transparent 0.38deg 4deg),${glow}`,
        }}
      >
        <div style={{ ...round, inset: '4%', background: base }} />
        {layers(24, (i) => {
          const length = 0.4 + 0.26 * sin(i * 0.6 + seconds * 1.36) + 0.34 * cos((i * PI) / 6)
          return {
            left: '47%',
            width: '6%',
            height: '42%',
            top: '8%',
            transformOrigin: 'bottom',
            borderRadius: '50% 50% 0 0 / 14% 14% 0 0',
            background: colors[Math.floor(i / 6)],
            transform: `rotate(${i * 15}deg) scaleY(${(0.68 + length * 0.37) * reveal(progress, i * 0.019, 0.55 + i * 0.019)})`,
          }
        })}
        <div style={{ ...round, inset: '34%', background: ink }} />
        <div style={{ ...round, inset: '39%', background: base }} />
        <div style={{ ...round, inset: '45%', background: accent }} />
        <div
          style={{
            ...full,
            inset: '2% 45% 50%',
            background: ink,
            clipPath: 'polygon(50% 0,65% 19%,35% 19%)',
            transformOrigin: 'bottom',
            transform: `rotate(${102 + 38 * sin(seconds * 1.2)}deg)`,
          }}
        />
      </div>
      <div
        style={{ ...full, background: `linear-gradient(32deg, ${base} 23%, transparent 46%)` }}
      />
    </>
  )
}

function Hall({ ink, base, glow, accent, progress, seconds }: Geometry) {
  const step = (seconds * 0.28) % 1
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse at 50% 64%, ${glow}, ${paint.dark} 67%)`,
        }}
      />
      <div
        style={{
          ...full,
          top: '60%',
          clipPath: 'polygon(40% 0,60% 0,95% 100%,5% 100%)',
          background: `linear-gradient(90deg, ${glow}, ${accent} 48%, ${glow} 93%)`,
        }}
      />
      <div
        style={{
          ...full,
          inset: '29% 40% 40%',
          background: `linear-gradient(${accent}, ${ink} 86%)`,
          boxShadow: `0 0 13cqmin 3cqmin ${accent}`,
          transform: `scaleX(${0.22 + 0.78 * reveal(progress)})`,
        }}
      />
      {layers(14, (i) => {
        const edge = i % 2 ? -1 : 1
        const depth = ((Math.floor(i / 2) + step) / 7) ** 2
        const color = i % 4 < 2 ? ink : paint.rose
        return {
          left: '50%',
          top: '60%',
          width: '0.66cqmin',
          height: '95%',
          transformOrigin: 'top',
          background: `linear-gradient(${color}, ${color} 76%, transparent 76% 79%,${color}6b 79%,transparent)`,
          boxShadow: `0 0 2cqmin ${color}`,
          transform: `translate(${edge * (12 + 47 * depth)}cqw,${depth * 42}cqh) scale(${0.47 + 1.03 * depth}) translateY(-76%)`,
          opacity: reveal(progress) * sin(PI * Math.sqrt(depth)),
        }
      })}
      <div
        style={{
          ...full,
          background: `linear-gradient(${base} 5%, ${base}bd 27%, transparent 46%, transparent 67%, ${base}d5)`,
        }}
      />
    </>
  )
}

function Dunes({ base, ink, accent, glow, progress, seconds }: Geometry) {
  const ridges = [paint.dune, paint.clay, accent, ink]
  return (
    <>
      <div
        style={{ ...full, background: `linear-gradient(${base} 23%, ${glow} 58%, ${paint.gold})` }}
      />
      <div
        style={{
          ...square(68, 47, '44cqmin'),
          borderRadius: '50%',
          background: `linear-gradient(${paint.cream}, ${paint.orange})`,
          boxShadow: `0 0 14cqmin 6cqmin ${paint.gold}a9`,
          transform: `translateY(${18 * (1 - reveal(progress)) - sin(0.75 * seconds) * 5}%)`,
        }}
      />
      {layers(ridges.length, (i) => {
        const shape =
          i % 2
            ? 'polygon(0 69%, 65% 0, 100% 36%,100% 100%,0 100%)'
            : 'polygon(0 45%,30% 0,100% 82%,100% 100%,0 100%)'
        const move = (i % 2 ? 1 : -1) * (2 + i)
        return {
          top: 50 + i * 11 + '%',
          left: '-24%',
          width: '148%',
          height: '57%',
          clipPath: shape,
          background: `linear-gradient(${i % 2 ? 59 : 111}deg, ${ridges[i]} ${i % 2 ? 56 : 28}%, ${i === 3 ? accent : paint.dune} ${i % 2 ? 56 : 28}%, ${glow} 80%)`,
          transform: `translateX(${move * (sin(seconds * 0.49) + 2 * (1 - reveal(progress)))}%)`,
        }
      })}
    </>
  )
}

function Flare({ base, ink, glow, accent, seconds, progress }: Geometry) {
  const colors = [paint.rose, paint.cyan, accent, ink, paint.coral, glow]
  return (
    <>
      <div
        style={{
          ...full,
          background: `radial-gradient(circle closest-side, ${base} 69%, ${glow} 147%)`,
        }}
      />
      {layers(38, (i) => {
        const phase = i * 1.56 + seconds * 1.68
        const entry = reveal(progress, (i % 5) * 0.054, 0.56 + (i % 5) * 0.054)
        const angle = i * 137.5 + sin(phase) * 5
        const depth = 0.28 + (i % 4) * 0.065 + 0.05 * cos(phase)
        const x = depth * 100 * cos((angle * PI) / 180)
        const y = depth * 96 * sin((angle * PI) / 180)
        return {
          ...square(50, 50, 5 + (i % 7) + 'cqmin'),
          background: colors[i % 6],
          borderRadius: i % 3 === 0 ? '50%' : '3%',
          clipPath: i % 3 === 1 ? 'polygon(39% 0,100% 100%,0 64%)' : undefined,
          transform: `translate(${x * entry}cqw,${y * entry}cqh) rotate(${angle + seconds * 47}deg) scale(${entry},${0.5 + sin(phase) * 0.44})`,
        }
      })}
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse closest-side, ${base} 37%, transparent 84%)`,
        }}
      />
    </>
  )
}

function Cascade({ base, ink, accent, glow, seconds, progress }: Geometry) {
  const tops = [paint.cream, paint.cyan, glow, paint.mint, paint.gold]
  return (
    <>
      <div style={{ ...full, background: `linear-gradient(147deg, ${base} 28%, ${glow})` }} />
      <div style={{ ...square(63, 73, 'min(104cqw,131cqh)') }}>
        {Array.from({ length: 25 }, (_, i) => {
          const row = Math.floor(i / 5)
          const column = i % 5
          const height = 7 * sin(column * 1.25 + row * 0.78 + seconds * 1.7)
          const entry = reveal(progress, (row + column) * 0.05, 0.59 + (row + column) * 0.05)
          const top = tops[(row * 2 + column) % 5]
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: 40.5 + (column - row) * 9.54 + '%',
                top: 4 + (row + column) * 5.2 + '%',
                width: '19%',
                height: '47%',
                transform: `translateY(${height * 1.86 + (1 - entry) * 138}%)`,
                clipPath: 'polygon(0 11%, 50% 0, 100% 11%,100% 89%,50% 100%,0 89%)',
                background: `linear-gradient(90deg, ${ink}5c 50%, transparent 50%),linear-gradient(${accent}, ${glow})`,
              }}
            >
              <div
                style={{
                  ...full,
                  background: top,
                  clipPath: 'polygon(0 11%, 50% 0, 100% 11%,50% 22%)',
                }}
              />
            </div>
          )
        })}
      </div>
      <div
        style={{
          ...full,
          background: `radial-gradient(ellipse 64% 48% at 18% 19%, ${base} 37%, ${base}d9 57%, transparent 85%)`,
        }}
      />
    </>
  )
}

function Lens({ base, ink, glow, accent, seconds, progress }: Geometry) {
  const stop = 1 - reveal(progress)
  const glass = `conic-gradient(${base}, ${glow}, ${ink} 24%, ${paint.dark} 38%, ${base} 57%, ${accent} 72%, ${glow}, ${base})`
  return (
    <>
      <div
        style={{
          ...square(70, 37, '121cqmin'),
          borderRadius: '50%',
          background: glass,
          boxShadow: `0 0 0 3cqmin ${paint.dark}`,
        }}
      >
        <div
          style={{
            ...round,
            background: `repeating-conic-gradient(${paint.dark}cc 0 0.32deg, transparent 0.32deg 0.92deg)`,
          }}
        />
        <div
          style={{
            ...round,
            inset: '4%',
            background: `repeating-radial-gradient(circle closest-side, ${paint.dark}dd 0 0.9%, ${base} 1% 1.3%, transparent 1.35% 1.72%)`,
          }}
        />
        <div
          style={{
            ...round,
            inset: '15%',
            overflow: 'hidden',
            background: paint.dark,
            boxShadow: `0 0 0 0.7cqmin ${accent}, 0 0 0 2.5cqmin ${paint.dark}`,
            transform: `rotate(${seconds * 9}deg)`,
          }}
        >
          {layers(9, (i) => ({
            ...full,
            transform: `rotate(${i * 40}deg) translateY(${-14 * stop + 4 * sin(seconds * 1.75)}%)`,
            background: `linear-gradient(120deg, ${paint.dark} 15%, ${glow} 32%, ${accent} 64%, ${paint.dark})`,
            clipPath: 'polygon(0 0, 100% 0,100% 30%,49% 30%,26% 22%)',
          }))}
          <div
            style={{
              ...round,
              background: `radial-gradient(ellipse at 68% 17%, ${paint.cyan}af, transparent 14%),radial-gradient(ellipse at 31% 68%, ${paint.rose}8a, transparent 23%),radial-gradient(circle closest-side,transparent 52%, ${paint.dark} 98%)`,
            }}
          />
        </div>
      </div>
      <div
        style={{
          ...full,
          background: `linear-gradient(43deg, ${paint.dark} 15%, ${paint.dark}de 32%, transparent 60%)`,
        }}
      />
    </>
  )
}

type Design = {
  Motif: (props: Geometry) => ReactElement
  x: number
  y: number
  width: number
  size: number
  face: 'display' | 'book' | 'light' | 'slant' | 'mono'
  align?: 'left' | 'right'
  kicker?: boolean
}

const designs: Record<keyof typeof dimensionLayouts, Design> = {
  formPrism: {
    Motif: Prism,
    x: 34,
    y: 70,
    width: 54,
    size: 17,
    face: 'light',
    align: 'left',
    kicker: true,
  },
  formAtrium: { Motif: Atrium, x: 39, y: 19, width: 64, size: 12, face: 'display', align: 'left' },
  formTunnel: { Motif: Tunnel, x: 50, y: 50, width: 69, size: 15, face: 'mono' },
  formTide: { Motif: Tide, x: 50, y: 26, width: 79, size: 13, face: 'book' },
  formCorona: { Motif: Corona, x: 50, y: 50, width: 55, size: 12, face: 'book', kicker: true },
  formCoil: { Motif: Coil, x: 55, y: 19, width: 75, size: 16, face: 'slant', align: 'right' },
  formPleats: {
    Motif: Pleats,
    x: 65,
    y: 76,
    width: 56,
    size: 15,
    face: 'book',
    align: 'right',
    kicker: true,
  },
  formPearl: { Motif: Pearl, x: 50, y: 49, width: 77, size: 14, face: 'light' },
  formHelix: { Motif: Helix, x: 48, y: 74, width: 80, size: 14, face: 'display', align: 'left' },
  formLoom: { Motif: Loom, x: 50, y: 50, width: 70, size: 11, face: 'book' },
  formPortal: { Motif: Portal, x: 30, y: 69, width: 48, size: 14, face: 'book', align: 'left' },
  formPulse: { Motif: Pulse, x: 50, y: 78, width: 84, size: 18, face: 'display', kicker: true },
  formTiles: { Motif: Tiles, x: 62, y: 40, width: 62, size: 12, face: 'display', align: 'left' },
  formXray: {
    Motif: Xray,
    x: 27,
    y: 48,
    width: 42,
    size: 12,
    face: 'mono',
    align: 'left',
    kicker: true,
  },
  formField: { Motif: Field, x: 50, y: 50, width: 52, size: 11, face: 'light' },
  formTerrain: { Motif: Terrain, x: 66, y: 25, width: 54, size: 11, face: 'book', align: 'right' },
  formCradle: { Motif: Cradle, x: 50, y: 78, width: 77, size: 15, face: 'display' },
  formAurora: { Motif: Aurora, x: 58, y: 84, width: 70, size: 11, face: 'book', align: 'right' },
  formRadial: { Motif: Radial, x: 36, y: 76, width: 58, size: 14, face: 'slant', align: 'left' },
  formHall: { Motif: Hall, x: 50, y: 21, width: 82, size: 14, face: 'light', kicker: true },
  formDunes: { Motif: Dunes, x: 41, y: 22, width: 67, size: 14, face: 'book', align: 'left' },
  formFlare: { Motif: Flare, x: 50, y: 50, width: 70, size: 18, face: 'slant' },
  formCascade: {
    Motif: Cascade,
    x: 38,
    y: 22,
    width: 62,
    size: 12,
    face: 'display',
    align: 'left',
    kicker: true,
  },
  formLens: { Motif: Lens, x: 37, y: 76, width: 59, size: 16, face: 'display', align: 'left' },
}

export function DimensionArtwork({ scene, progress, seconds }: MotionArtworkProps) {
  const { layout, subtitle } = scene
  if (!layout || !Object.hasOwn(designs, layout)) return null
  const design = designs[layout as keyof typeof designs]
  const { Motif, size, face, align, kicker } = design
  const overlay = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  const colors = sceneColors(overlay ? { ...scene, backdrop: 'solid' } : scene)
  const title =
    face === 'slant' || scene.kind === 'wordStack' ? scene.title.toUpperCase() : scene.title
  // Leave room for the full editable text when a caption outgrows its original negative space.
  const expanded = title.length > 24 || subtitle.length > 54
  const width = overlay ? 58 : expanded ? Math.max(72, design.width) : design.width
  const x = overlay ? 34 : Math.max(width / 2 + 5, Math.min(95 - width / 2, design.x))
  const y = overlay ? 50 : expanded ? Math.max(32, Math.min(68, design.y)) : design.y
  const narrow = width < 56 && title.includes(' ')
  const lines = Math.max(1, Math.ceil(title.length / (narrow ? 10 : 14)))
  const bodyLines = expanded ? Math.max(2, Math.ceil(subtitle.length / 22)) : 2
  const main = reveal(progress, 0.055, 0.82)
  const support = reveal(progress, 0.24)
  const printed = face === 'book'
  const slant = face === 'slant'
  // The parent scene supplies the shade. Keep the footage visible around a compact lower third.
  const frame: CSSProperties = overlay
    ? {
        position: 'absolute',
        left: '6%',
        bottom: '7%',
        width: 'min(84cqw, 93cqh)',
        height: 'min(28cqh, 34cqw)',
        borderRadius: '1.3cqmin',
        boxShadow: '0 0.8cqmin 2.2cqmin ' + paint.dark + '38',
        transform: `translateY(${(1 - main) * 20}%)`,
        opacity: main,
      }
    : full
  const art: CSSProperties = overlay
    ? {
        ...full,
        left: '58%',
        containerType: 'size',
        maskImage: `linear-gradient(90deg, transparent, ${colors.base} 28%)`,
      }
    : full
  return (
    <div
      style={{
        ...frame,
        containerType: 'size',
        overflow: 'hidden',
        color: colors.ink,
        background: colors.base,
      }}
    >
      <div aria-hidden style={art}>
        <Motif {...colors} progress={progress} seconds={seconds} />
        {expanded && !overlay && (
          <div
            style={{
              ...full,
              background: `radial-gradient(ellipse 78% 55% at ${x}% ${y}%, ${colors.base} 19%, ${colors.base}e6 62%, transparent)`,
            }}
          />
        )}
      </div>
      <div
        style={{
          position: 'absolute',
          left: x + '%',
          top: y + '%',
          width: width + '%',
          translate: '-50% -50%',
          display: 'flex',
          flexDirection: kicker ? 'column-reverse' : 'column',
          gap: overlay ? '4cqmin' : '1.7cqmin',
          overflowWrap: 'anywhere',
          textWrap: 'balance',
          textAlign: overlay ? 'left' : (align ?? 'center'),
          transform: slant && !overlay ? 'rotate(-5deg)' : undefined,
        }}
      >
        <div
          style={{
            fontSize: typeSize(
              title,
              overlay ? Math.min(22, 33 / lines) : Math.min(size, 19 / lines),
              width * 0.9,
              lines,
            ),
            lineHeight: 1.1,
            fontWeight: printed ? 520 : face === 'light' ? 390 : face === 'mono' ? 680 : 900,
            fontFamily: printed ? 'serif' : face === 'mono' ? 'monospace' : undefined,
            fontStyle: slant ? 'italic' : undefined,
            letterSpacing: face === 'light' ? '0.05em' : undefined,
            transform: slant
              ? `translateX(${(main - 1) * 38}%)`
              : `translateY(${(1 - main) * 41}%)`,
            opacity: main,
          }}
        >
          {title}
        </div>
        {subtitle && (
          <div
            style={{
              fontSize: typeSize(
                subtitle,
                overlay ? Math.min(11, 32 / bodyLines) : Math.min(4.25, 19 / bodyLines),
                width * 0.89,
                bodyLines,
              ),
              lineHeight: 1.24,
              fontWeight: 530,
              opacity: support,
              transform: `translateY(${(1 - support) * 48}%)`,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </div>
  )
}
