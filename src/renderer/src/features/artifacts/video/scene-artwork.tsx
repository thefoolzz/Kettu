import type { CSSProperties } from 'react'
import { Easing, interpolate } from 'remotion'
import { ORBIT_COLORS, ORBIT_PHASES, SCENE_COLORS, type VideoScene } from '@shared/video/scenes'

const center: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  alignItems: 'center',
  position: 'absolute',
  inset: 0,
  textAlign: 'center',
}

function reveal(t: number, from = 0, to = 1) {
  return interpolate(t, [from, to], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: Easing.out(Easing.cubic),
  })
}

// Keep the same type scale in a portrait composition and in a small storyboard preview.
function typeSize(text: string, size: number, width: number, lines = 1) {
  const units = Array.from(text).reduce(
    (length, char) => length + (/[0-9.,: -]/.test(char) ? 0.69 : /[a-z]/.test(char) ? 0.7 : 1.04),
    0,
  )
  return 'min(' + size + 'cqmin,' + (width * lines) / Math.max(1, units) + 'cqw)'
}

function number(value: number, progress: number) {
  const digits = Math.min(4, String(value).split('.')[1]?.length ?? 0)
  return (value * progress).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

type SceneProps<K extends VideoScene['kind']> = {
  scene: Extract<VideoScene, { kind: K }>
  progress: number
}

function AnimatedBarChart({ scene, progress }: SceneProps<'bars'>) {
  const colors = SCENE_COLORS[scene.palette]
  const peak = Math.max(...scene.rows.map((r) => r.value)) || 1
  const longest = scene.rows.reduce((a, b) => (a.label.length >= b.label.length ? a : b)).label
  const label = typeSize(longest, 4.2, 21, 2)
  const longestValue = scene.rows
    .map((row) => number(row.value, 1))
    .reduce((a, b) => (a.length >= b.length ? a : b))
  const valueSize = typeSize(longestValue, 4.6, 20)
  return (
    <div
      style={{
        position: 'absolute',
        inset: '10% 8% 12%',
        display: 'flex',
        flexDirection: 'column',
        gap: '5cqh',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '2.2cqmin', flexShrink: 0 }}>
        <div
          style={{
            width: '0.8cqmin',
            height: '5.8cqmin',
            borderRadius: '1cqmin',
            background: colors.accent,
          }}
        />
        <div
          style={{ fontSize: typeSize(scene.title, 6.4, 76, 2), fontWeight: 750, lineHeight: 1.2 }}
        >
          {scene.title}
        </div>
      </div>
      <div
        style={{
          flex: 1,
          display: 'grid',
          gridTemplateRows: 'repeat(' + scene.rows.length + ', minmax(0,1fr))',
          maxHeight: scene.rows.length * 16 + 'cqh',
          marginBlock: 'auto',
        }}
      >
        {scene.rows.map((row, i) => {
          const amount = reveal(
            progress,
            (i / scene.rows.length) * 0.36,
            0.64 + (i / scene.rows.length) * 0.36,
          )
          return (
            <div
              key={i}
              style={{
                display: 'grid',
                gridTemplateColumns: '25% 47% 24%',
                alignItems: 'center',
                gap: '2%',
                borderBottom: '0.12cqmin solid ' + colors.ink + '24',
              }}
            >
              <div style={{ fontSize: label, lineHeight: 1.15, fontWeight: 550 }}>{row.label}</div>
              <div
                style={{
                  height: '42%',
                  maxHeight: '5.5cqmin',
                  borderRadius: '0.7cqmin',
                  background: colors.ink + '0d',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    transformOrigin: 'left',
                    transform: 'scaleX(' + (row.value / peak) * amount + ')',
                    background:
                      'linear-gradient(to right,' + colors.accent + '88,' + colors.accent + ')',
                    borderRadius: 'inherit',
                  }}
                />
              </div>
              <div style={{ fontSize: valueSize, textAlign: 'right', fontWeight: 700 }}>
                {number(row.value, amount)}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function AnimatedCounter({ scene, progress }: SceneProps<'counter'>) {
  const colors = SCENE_COLORS[scene.palette]
  const amount = reveal(progress)
  return (
    <div style={center}>
      {[81, 90, 103].map((size, index) => (
        <div
          key={size}
          style={{
            position: 'absolute',
            width: size + 'cqmin',
            aspectRatio: 1,
            borderRadius: '50%',
            border: '0.15cqmin solid ' + colors.accent + '33',
            transform:
              'rotate(' +
              (amount * 210 + index * 60) +
              'deg) scale(' +
              (0.84 + amount * 0.16) +
              ')',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: '-0.52cqmin',
              width: '1cqmin',
              aspectRatio: 1,
              borderRadius: '50%',
              background: colors.accent,
              boxShadow: '0 0 2cqmin ' + colors.accent,
            }}
          />
        </div>
      ))}
      <div style={{ ...center, gap: '3cqmin', inset: '8%' }}>
        <div
          style={{ fontSize: typeSize(scene.title, 5.6, 75, 2), lineHeight: 1.25, fontWeight: 550 }}
        >
          {scene.title}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: '1.6cqmin',
            lineHeight: 1.08,
            fontSize: typeSize(number(scene.value, 1) + scene.unit, 19, 80),
            fontWeight: 750,
            color: colors.accent,
          }}
        >
          {number(scene.value, amount)}
          <div style={{ fontSize: '0.48em' }}>{scene.unit}</div>
        </div>
      </div>
    </div>
  )
}

function KineticTitle({ scene, progress }: SceneProps<'kinetic'>) {
  const colors = SCENE_COLORS[scene.palette]
  const enter = reveal(progress, 0, 0.76)
  const sub = reveal(progress, 0.24)
  return (
    <div style={{ ...center, inset: '12% 9%', gap: '4cqmin' }}>
      <div style={{ overflow: 'hidden', paddingBlock: '1cqmin' }}>
        <div
          style={{
            fontSize: typeSize(scene.title, 13.2, 76, 2),
            fontWeight: 800,
            lineHeight: 1.18,
            transform: 'translateY(' + 82 * (1 - enter) + '%)',
            opacity: 0.28 + 0.72 * enter,
          }}
        >
          {scene.title}
        </div>
      </div>
      <div
        style={{
          width: '17cqmin',
          height: '0.75cqmin',
          borderRadius: '1cqmin',
          background: colors.accent,
          transform: 'scaleX(' + enter + ')',
        }}
      />
      <div
        style={{
          fontSize: typeSize(scene.subtitle, 5.3, 72, 2),
          fontWeight: 500,
          lineHeight: 1.35,
          color: colors.accent,
          opacity: sub,
          transform: 'translateY(' + 44 * (1 - sub) + '%)',
        }}
      >
        {scene.subtitle}
      </div>
    </div>
  )
}

// Adapted for variable frame sizes and scene timing from https://github.com/RenderComp/free-remotion-templates (MIT, see LICENSES.txt).
function LineChart({ scene, progress }: SceneProps<'line'>) {
  const colors = SCENE_COLORS[scene.palette]
  const peak = Math.max(...scene.rows.map((r) => r.value)) || 1
  const points = scene.rows.map((row, i) => ({
    x: scene.rows.length === 1 ? 50 : (100 * i) / (scene.rows.length - 1),
    y: 100 - (100 * row.value) / peak,
    ...row,
  }))
  const amount = reveal(progress, 0.05, 0.96)
  const path = points.map(({ x, y }, i) => (i === 0 ? 'M' : 'L') + x + ',' + y).join(' ')
  const column = 72 / points.length
  return (
    <div style={{ position: 'absolute', inset: '9% 8%' }}>
      <div style={{ fontSize: typeSize(scene.title, 7, 80, 2), fontWeight: 700, lineHeight: 1.1 }}>
        {scene.title}
      </div>
      <div style={{ position: 'absolute', inset: '35% 7% 16%' }}>
        {[0, 25, 50, 75, 100].map((top) => (
          <div
            key={top}
            style={{
              position: 'absolute',
              top: top + '%',
              width: '100%',
              height: '0.18cqmin',
              background: colors.ink + '26',
            }}
          />
        ))}
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{
            overflow: 'visible',
            clipPath: 'inset(-5% ' + (100 - amount * 102) + '% -5% -2%)',
          }}
        >
          <path
            d={path}
            fill="none"
            stroke={colors.accent}
            strokeWidth="0.9cqmin"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {points.map((point, i) => {
          const show = reveal(amount, (0.92 * point.x) / 100, (0.92 * point.x) / 100 + 0.08)
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: point.x + '%',
                top: 0,
                height: '100%',
                width: column + 'cqw',
                transform: 'translateX(-50%)',
                textAlign: 'center',
                lineHeight: 1.15,
              }}
            >
              <div
                style={{ position: 'absolute', width: '100%', top: point.y + '%', opacity: show }}
              >
                <div
                  style={{
                    position: 'absolute',
                    width: '100%',
                    bottom: '2.4cqmin',
                    fontSize: typeSize(number(point.value, 1), 3.6, column),
                    fontWeight: 650,
                  }}
                >
                  {number(point.value, 1)}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    width: '2.4cqmin',
                    aspectRatio: 1,
                    transform: 'translate(-50%,-50%) scale(' + show + ')',
                    borderRadius: '50%',
                    background: colors.base,
                    border: '0.55cqmin solid ' + colors.accent,
                  }}
                />
              </div>
              <div
                style={{
                  position: 'absolute',
                  top: '112%',
                  width: '100%',
                  fontSize: typeSize(point.label, 3.4, column, 2),
                  color: colors.accent,
                }}
              >
                {point.label}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// Remotion adaptation of https://github.com/nexu-io/openmotion/tree/main/library/templates/catalog/motion-orbit-launch (Apache-2.0, see LICENSES.txt).
function OrbitLaunch({ scene, progress }: SceneProps<'orbit'>) {
  const colors = scene.palette === 'ocean' ? ORBIT_COLORS : SCENE_COLORS[scene.palette]
  const time = progress * ORBIT_PHASES.support[1]
  const rings = reveal(time, ...ORBIT_PHASES.rings)
  const signal = reveal(time, ...ORBIT_PHASES.signal)
  const support = reveal(time, ...ORBIT_PHASES.support)
  const grid = colors.ink + '0c'
  const words = scene.title.trim().split(/\s+/)
  const lines =
    words.length > 1
      ? [
          words.slice(0, Math.ceil(words.length / 2)).join(' '),
          words.slice(Math.ceil(words.length / 2)).join(' '),
        ]
      : [scene.title]
  const longest = lines.reduce((a, b) => (a.length >= b.length ? a : b))
  return (
    <div
      style={{
        ...center,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignContent: 'center',
        gap: '5cqmin',
        padding: '6cqmin',
        backgroundImage:
          'linear-gradient(' +
          grid +
          ' 0.15cqmin,transparent 0.15cqmin),linear-gradient(90deg,' +
          grid +
          ' 0.15cqmin,transparent 0.15cqmin)',
        backgroundSize: '9cqmin 9cqmin',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: 'min(57cqmin,34cqw + 3cqmin)',
          aspectRatio: 1,
          opacity: rings,
          transform: 'scale(' + (0.94 + 0.06 * rings) + ')',
        }}
      >
        {[0, 14, 30].map((inset, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              inset: inset + '%',
              borderRadius: '50%',
              border: '0.22cqmin solid ' + colors.ink,
              opacity: 0.52 - i * 0.11,
            }}
          />
        ))}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            transform: 'rotate(' + (-270 + signal * 270) + 'deg)',
            opacity: reveal(time, 0.18, 0.32),
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              borderRadius: '50%',
              border: '0.45cqmin solid ' + colors.accent,
              clipPath: 'inset(0% 0% 50% 50%)',
              opacity: 1 - signal,
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: '50%',
              right: 0,
              transform: 'translate(50%,-50%)',
              borderRadius: '50%',
              width: '3.6cqmin',
              aspectRatio: 1,
              background: colors.accent,
              boxShadow: '0 0 4cqmin ' + colors.accent + '80',
            }}
          />
        </div>
        <div
          style={{
            position: 'absolute',
            inset: '48%',
            borderRadius: '50%',
            background: colors.ink,
          }}
        />
      </div>
      <div
        style={{
          flex: '1 0 50cqmin',
          textAlign: 'start',
          maxWidth: '83cqw',
          paddingInline: '3cqmin',
        }}
      >
        {lines.map((line, i) => {
          const [from, to] = i === 0 ? ORBIT_PHASES.headline : ORBIT_PHASES.secondLine
          const enter = reveal(time, from, to)
          return (
            <div
              key={i}
              style={{
                fontSize: typeSize(longest.toUpperCase(), 11, 41),
                fontWeight: 720,
                lineHeight: 1.13,
                textTransform: 'uppercase',
                opacity: enter,
                transform: 'translateY(' + (1 - enter) * 4.45 + 'cqmin)',
              }}
            >
              {line}
            </div>
          )
        })}
        <div
          style={{
            marginTop: '3cqmin',
            color: colors.accent,
            fontSize: typeSize(scene.subtitle, 4.5, 40, 2),
            lineHeight: 1.3,
            opacity: support,
            transform: 'translateY(' + (1 - support) * 2 + 'cqmin)',
          }}
        >
          {scene.subtitle}
        </div>
      </div>
    </div>
  )
}

type TextScene = Extract<VideoScene, { subtitle: string }>
function TextArtwork({ scene, progress }: { scene: TextScene; progress: number }) {
  const colors = SCENE_COLORS[scene.palette]
  const intro = reveal(progress, 0, 0.75)
  const second = reveal(progress, 0.28, 1)
  const heading: CSSProperties = {
    fontSize: typeSize(scene.title, 11, 75, 2),
    fontWeight: 760,
    lineHeight: 1.16,
  }
  const sub: CSSProperties = {
    fontSize: typeSize(scene.subtitle, 4.6, 74, 2),
    color: colors.accent,
    lineHeight: 1.28,
    opacity: second,
  }
  const lift: CSSProperties = {
    opacity: intro,
    transform: 'translateY(' + (1 - intro) * 6 + 'cqmin)',
  }
  if (scene.kind === 'comparison')
    return (
      <div style={{ ...center, flexDirection: 'row' }}>
        {[scene.title, scene.subtitle].map((value, i) => (
          <div
            key={i}
            style={{
              ...center,
              inset: i ? '0 0 0 50%' : '0 50% 0 0',
              padding: '4cqw',
              fontSize: typeSize(value, 8.5, 39, 3),
              fontWeight: 750,
              lineHeight: 1.18,
              background: i ? colors.accent : undefined,
              color: i ? colors.base : colors.ink,
              transform: 'translateX(' + (i ? 1 : -1) * (1 - (i ? second : intro)) * 100 + '%)',
            }}
          >
            {value}
          </div>
        ))}
      </div>
    )
  if (scene.kind === 'lowerThird')
    return (
      <div
        style={{
          position: 'absolute',
          bottom: '23%',
          left: '6%',
          maxWidth: '88%',
          background: colors.base + 'eb',
          borderLeft: '0.9cqmin solid ' + colors.accent,
          padding: '2.2cqmin 4cqmin',
          clipPath: 'inset(0 ' + (1 - intro) * 100 + '% 0 0)',
        }}
      >
        <div style={{ ...heading, fontSize: typeSize(scene.title, 6, 68, 2) }}>{scene.title}</div>
        <div
          style={{ ...sub, fontSize: typeSize(scene.subtitle, 3.6, 68, 2), marginTop: '0.6cqmin' }}
        >
          {scene.subtitle}
        </div>
      </div>
    )
  if (scene.kind === 'chapter')
    return (
      <div
        style={{ ...center, alignItems: 'start', textAlign: 'start', inset: '10%', gap: '3cqmin' }}
      >
        <div style={{ ...sub, ...lift }}>{scene.subtitle}</div>
        <div
          style={{
            width: '100%',
            height: '0.27cqmin',
            background: colors.accent,
            transformOrigin: 'left',
            transform: 'scaleX(' + intro + ')',
          }}
        />
        <div
          style={{
            ...heading,
            opacity: second,
            transform: 'translateX(' + (second - 1) * 6 + 'cqmin)',
          }}
        >
          {scene.title}
        </div>
      </div>
    )
  if (scene.kind === 'typewriter') {
    const chars = Array.from(scene.title)
    return (
      <div
        style={{ ...center, inset: '10%', alignItems: 'start', textAlign: 'start', gap: '4cqmin' }}
      >
        <div style={{ ...sub, opacity: intro }}>{scene.subtitle}</div>
        <div style={{ ...heading, fontFamily: 'monospace' }}>
          {chars.slice(0, Math.ceil(chars.length * progress)).join('')}
          <span style={{ color: colors.accent, opacity: progress < 1 ? 1 : 0 }}>▏</span>
        </div>
      </div>
    )
  }
  if (scene.kind === 'wordStack')
    return (
      <div style={{ ...center, inset: '8%', gap: '1cqmin', textTransform: 'uppercase' }}>
        <div
          style={{
            ...heading,
            ...lift,
            fontSize: typeSize(scene.title.toUpperCase(), 16, 78, 2),
            fontWeight: 900,
          }}
        >
          {scene.title}
        </div>
        <div
          style={{
            ...sub,
            fontSize: typeSize(scene.subtitle.toUpperCase(), 12, 78, 2),
            fontWeight: 850,
            transform: 'translateY(' + (1 - second) * 10 + 'cqmin)',
          }}
        >
          {scene.subtitle}
        </div>
      </div>
    )
  if (scene.kind === 'quoteCard')
    return (
      <div style={{ ...center, inset: '10%', gap: '3cqmin' }}>
        <div
          style={{
            fontFamily: 'serif',
            fontSize: '24cqmin',
            height: '11cqmin',
            lineHeight: 1,
            color: colors.accent,
            ...lift,
          }}
        >
          “
        </div>
        <div
          style={{
            ...heading,
            ...lift,
            fontFamily: 'serif',
            fontWeight: 500,
            fontSize: typeSize(scene.title, 8, 73, 3),
          }}
        >
          {scene.title}
        </div>
        <div style={sub}>{scene.subtitle}</div>
      </div>
    )
  return (
    <div style={{ ...center, inset: '8%', gap: '5cqmin' }}>
      <div style={{ ...heading, ...lift }}>{scene.title}</div>
      {scene.subtitle && (
        <div
          style={{
            ...sub,
            background: colors.accent,
            color: colors.base,
            padding: '1.4cqmin 4cqmin',
            borderRadius: '1.5cqmin',
            fontWeight: 600,
            transform: 'scale(' + (0.92 + second * 0.08) + ')',
          }}
        >
          {scene.subtitle}
        </div>
      )}
    </div>
  )
}

function Artwork({ scene, progress }: { scene: VideoScene; progress: number }) {
  switch (scene.kind) {
    case 'orbit':
      return <OrbitLaunch scene={scene} progress={progress} />
    case 'line':
      return <LineChart scene={scene} progress={progress} />
    case 'bars':
      return <AnimatedBarChart scene={scene} progress={progress} />
    case 'counter':
      return <AnimatedCounter scene={scene} progress={progress} />
    case 'kinetic':
      return <KineticTitle scene={scene} progress={progress} />
    default:
      return <TextArtwork scene={scene} progress={progress} />
  }
}

export function SceneArtwork({ scene, progress = 1 }: { scene: VideoScene; progress?: number }) {
  const colors =
    scene.kind === 'orbit' && scene.palette === 'ocean' ? ORBIT_COLORS : SCENE_COLORS[scene.palette]
  const light = scene.kind === 'counter' ? 'center' : 'top right'
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        containerType: 'size',
        pointerEvents: 'none',
        overflow: 'hidden',
        background:
          scene.backdrop === 'clear'
            ? 'transparent'
            : scene.backdrop === 'shade'
              ? colors.base + '99'
              : 'radial-gradient(ellipse at ' +
                light +
                ',' +
                colors.glow +
                ',' +
                colors.base +
                ' 82%)',
        color: colors.ink,
        fontFamily: 'system-ui',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'normal',
        overflowWrap: 'anywhere',
        textWrap: 'balance',
        textAlign: 'left',
      }}
    >
      <Artwork scene={scene} progress={progress} />
    </div>
  )
}
