import { VIDEO_PALETTE as paint } from '@shared/video'
import { sceneColors, type SceneLayout, type VideoScene } from '@shared/video/scenes'
import { reveal } from './scene-motion'

type GraphicProps = {
  colors: ReturnType<typeof sceneColors>
  progress: number
  seconds: number
}

const fill = { position: 'absolute', inset: 0 } as const
const circle = { ...fill, borderRadius: '50%' }

function Scope({ colors: { accent, ink }, progress, seconds }: GraphicProps) {
  const angle = seconds * 110
  const crosshair = `transparent 49.6%, ${accent}55 49.6% 50.4%, transparent 50.4%`
  return (
    <div
      style={{
        ...circle,
        background: `repeating-radial-gradient(circle closest-side, transparent 0 21%, ${accent}72 21% 22%), linear-gradient(${crosshair}), linear-gradient(90deg, ${crosshair})`,
        transform: `scale(${0.7 + reveal(progress) * 0.3})`,
      }}
    >
      <div
        style={{
          ...circle,
          background: `repeating-conic-gradient(${accent} 0 1deg, transparent 1deg 5deg)`,
          maskImage: `radial-gradient(circle closest-side, transparent 93%, ${ink} 93%)`,
        }}
      />
      <div
        style={{
          ...circle,
          inset: '6%',
          background: `conic-gradient(transparent 74%, ${accent}73 99%, ${accent} 99%)`,
          transform: `rotate(${angle}deg)`,
        }}
      />
      {[
        [38, 31],
        [105, 20],
        [216, 37],
        [285, 14],
      ].map(([bearing, distance]) => {
        const lag = ((angle - bearing + 360) % 360) / 360
        return (
          <div
            key={bearing}
            style={{
              ...circle,
              inset: '47%',
              background: ink,
              boxShadow: `0 0 0 1cqmin ${accent}, 0 0 7cqmin 2cqmin ${accent}`,
              transform: `rotate(${bearing}deg) translateY(-${distance}cqmin)`,
              opacity: 0.3 + 0.7 * Math.exp(-lag * 6),
            }}
          />
        )
      })}
    </div>
  )
}

const peaks = [9, 15, 24, 40, 73, 43, 21, 31, 55, 84, 98, 62, 29, 19, 36, 54, 77, 48, 24, 14, 7]

function Waveform({ colors: { accent, ink }, progress, seconds }: GraphicProps) {
  return (
    <div
      style={{
        ...fill,
        display: 'flex',
        justifyContent: 'space-between',
        background: `radial-gradient(ellipse closest-side, ${accent}20, transparent)`,
      }}
    >
      {peaks.map((height, i) => {
        const pulse = 0.81 + 0.19 * Math.sin(i * 1.2 + seconds * 8)
        const amount = reveal(progress, i * 0.025, i * 0.025 + 0.5)
        return (
          <div
            key={i}
            style={{
              width: '3.2%',
              borderRadius: '2cqmin',
              background: i < 12 ? accent : ink,
              transform: `scaleY(${(height * pulse * amount) / 100})`,
            }}
          />
        )
      })}
    </div>
  )
}

function Timeline({ colors: { accent, ink }, progress, seconds }: GraphicProps) {
  const tracks = [
    [12, 0, 38, paint.rose],
    [52, 0, 43, paint.violet],
    [0, 1, 26, accent],
    [28, 1, 51, paint.blue],
    [81, 1, 19, accent],
    [0, 2, 59, paint.mint],
    [61, 2, 36, paint.mint],
  ] as const
  return (
    <div style={{ ...fill, inset: '13% 0' }}>
      <div
        style={{
          ...fill,
          bottom: '94%',
          background: `repeating-linear-gradient(90deg,${ink}88 0 1%,transparent 1% 4%)`,
        }}
      />
      {tracks.map(([left, row, width, color], i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: left + '%',
            top: 14 + row * 27 + '%',
            width: width + '%',
            height: '23%',
            background: color,
            borderRadius: '2cqmin',
            transformOrigin: 'left',
            transform: `scaleX(${reveal(progress, i * 0.07, i * 0.07 + 0.56)})`,
          }}
        >
          {row === 2 && (
            <div
              style={{
                ...fill,
                inset: '20% 3%',
                background: `repeating-linear-gradient(90deg, ${paint.dark}70 0 1cqmin, transparent 1cqmin 2cqmin)`,
              }}
            />
          )}
        </div>
      ))}
      <div
        style={{
          ...fill,
          width: '10%',
          background: ink,
          clipPath: 'polygon(0 0,100% 0,100% 10%,61% 15%,61% 100%,39% 100%,39% 15%,0 10%)',
          transform: `translateX(${(42 + 19 * Math.sin(seconds * 1.4)) * reveal(progress)}cqmin)`,
        }}
      />
    </div>
  )
}

function Windows({ colors: { accent, glow, ink }, progress }: GraphicProps) {
  const slide = reveal(progress, 0.12)
  const panel = { ...fill, borderRadius: '5cqmin', overflow: 'hidden' }
  return (
    <>
      <div
        style={{
          ...panel,
          inset: '6% 17% 33% 2%',
          background: glow,
          border: `1cqmin solid ${accent}80`,
          transform: `rotate(${-7 * reveal(progress)}deg)`,
        }}
      />
      <div
        style={{
          ...panel,
          inset: '20% 5% 16% 7%',
          background: ink,
          boxShadow: `0 4cqmin 8cqmin ${paint.dark}40`,
          transform: `translateY(${(1 - slide) * 28}%)`,
        }}
      >
        <div style={{ ...fill, bottom: '80%', background: accent }} />
        <div
          style={{
            ...circle,
            inset: '7% auto auto 5%',
            width: '4cqmin',
            height: '4cqmin',
            background: glow,
            boxShadow: `6cqmin 0 ${glow},12cqmin 0 ${glow}`,
          }}
        />
        <div style={{ ...fill, inset: '20% 70% 0 0', background: glow + '33' }} />
        {[52, 33, 24].map((width, i) => (
          <div
            key={i}
            style={{
              ...fill,
              inset: `${33 + 16 * i}% auto auto 37%`,
              width: width + '%',
              height: '8%',
              background: i === 0 ? glow : glow + '66',
              borderRadius: '1cqmin',
              transformOrigin: 'left',
              transform: `scaleX(${reveal(progress, 0.2 + i * 0.15)})`,
            }}
          />
        ))}
      </div>
      <div
        style={{
          ...fill,
          inset: '60% 6% 8% 67%',
          background: paint.orange,
          clipPath: 'polygon(0 0,100% 44%,58% 54%,40% 100%)',
          transform: `translate(${(1 - slide) * 60}%, ${(1 - slide) * 70}%)`,
        }}
      />
    </>
  )
}

function Notes({ colors: { accent, glow, ink }, progress }: GraphicProps) {
  const sheet = {
    ...fill,
    inset: '11% 19%',
    borderRadius: '3cqmin',
    boxShadow: `0 3cqmin 7cqmin ${paint.dark}20`,
  }
  const fan = reveal(progress)
  return (
    <>
      <div style={{ ...sheet, background: accent, transform: `rotate(${-22 * fan}deg)` }} />
      <div style={{ ...sheet, background: glow, transform: `rotate(${-8 * fan}deg)` }} />
      <div style={{ ...sheet, background: paint.light, transform: `rotate(${8 * fan}deg)` }}>
        <div style={{ ...fill, inset: '12% 26% 75% 11%', background: accent }} />
        <div
          style={{
            ...fill,
            inset: '35% 11% 20%',
            background: `repeating-linear-gradient(${paint.dark}55 0 10%, transparent 10% 25%)`,
            transformOrigin: 'top',
            transform: `scaleY(${reveal(progress, 0.15)})`,
          }}
        />
        <div
          style={{
            ...fill,
            inset: '60% -8% -2% 53%',
            background: paint.gold,
            transform: `rotate(${-10 * fan}deg)`,
          }}
        >
          <div style={{ ...fill, inset: '0 0 73%', background: ink + '28' }} />
        </div>
      </div>
    </>
  )
}

function Keys({ colors: { accent }, progress, seconds }: GraphicProps) {
  const press = Math.pow((1 - Math.cos(seconds * 5)) / 2, 5)
  return (
    <div
      style={{
        ...fill,
        inset: '19% 4%',
        display: 'grid',
        gridTemplateColumns: 'repeat(3,1fr)',
        gap: '3cqmin',
        transform: 'rotate(-13deg) skewX(6deg)',
      }}
    >
      {[paint.light, paint.light, paint.light, paint.light, accent].map((color, i) => {
        const space = i === 4
        return (
          <div
            key={i}
            style={{
              gridColumn: space ? 'span 2' : undefined,
              borderRadius: '5cqmin',
              background: paint.dark,
              position: 'relative',
              transform: `scale(${reveal(progress, i * 0.1)})`,
            }}
          >
            <div
              style={{
                ...fill,
                bottom: '14%',
                borderRadius: 'inherit',
                background: color,
                boxShadow: `inset 0 -3cqmin 0 ${paint.dark}38`,
                transform: `translateY(${space ? press * 3 : 0}cqmin)`,
              }}
            >
              {space && <div style={{ ...fill, inset: '55% 26% 37%', background: paint.dark }} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Columns({ colors: { accent, ink, glow }, progress }: GraphicProps) {
  return (
    <div
      style={{
        ...fill,
        inset: '5%',
        display: 'flex',
        alignItems: 'end',
        gap: '4%',
        background: `repeating-linear-gradient(0deg, ${ink}30 0 0.8%, transparent 0.8% 20%)`,
      }}
    >
      {[25, 49, 40, 65, 94].map((height, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: height + '%',
            backgroundColor: i === 4 ? accent : glow,
            backgroundImage:
              i < 4
                ? `repeating-linear-gradient(135deg, ${accent}80 0 1cqmin, transparent 1cqmin 3cqmin)`
                : undefined,
            borderTop: `2cqmin solid ${ink}`,
            transformOrigin: 'bottom',
            transform: `scaleY(${reveal(progress, i * 0.11, i * 0.11 + 0.55)})`,
          }}
        />
      ))}
    </div>
  )
}

function Funnel({ colors: { accent }, progress }: GraphicProps) {
  return (
    <>
      {[accent, paint.blue, paint.violet].map((color, i) => {
        const side = `linear-gradient(90deg, ${color}70, ${color} 30%, ${color}99 74%, ${color})`
        const appear = reveal(progress, i * 0.19, i * 0.19 + 0.62)
        return (
          <div
            key={i}
            style={{
              ...fill,
              inset: `${i * 34}% ${[3, 18, 30][i]}% auto`,
              height: '31%',
              opacity: appear,
              transform: `translateY(${(appear - 1) * 60}%)`,
            }}
          >
            <div style={{ ...circle, inset: '60% 15% 0', background: side }} />
            <div
              style={{
                ...fill,
                inset: '22% 0 19%',
                background: side,
                clipPath: 'polygon(0 0, 100% 0, 85% 100%, 15% 100%)',
              }}
            />
            <div
              style={{
                ...circle,
                bottom: '54%',
                background: color,
                boxShadow: `inset 0 -1.3cqmin ${paint.light}90`,
              }}
            />
          </div>
        )
      })}
    </>
  )
}

function Dial({ colors: { accent, ink, glow }, progress }: GraphicProps) {
  const settle = reveal(progress)
  return (
    <>
      <div
        style={{
          ...circle,
          inset: '5%',
          background: `conic-gradient(${accent} 0 54%, transparent 54% 55%, ${ink} 55% 73%, transparent 73% 74%, ${glow} 74% 99%, transparent 99%)`,
          maskImage: `radial-gradient(circle closest-side, transparent 55%, ${ink} 55.5%)`,
          transform: `rotate(${(settle - 1) * 130}deg) scale(${settle})`,
        }}
      />
      <div
        style={{
          ...circle,
          inset: '30%',
          background: `repeating-conic-gradient(${ink} 0 3deg,transparent 3deg 15deg)`,
          maskImage: `radial-gradient(circle closest-side,transparent 75%,${ink} 75%)`,
          transform: `rotate(${-200 * settle}deg)`,
        }}
      />
      <div style={{ ...circle, inset: '45%', background: accent }} />
    </>
  )
}

const illustrations: Partial<Record<SceneLayout, React.ComponentType<GraphicProps>>> = {
  scope: Scope,
  waveform: Waveform,
  timeline: Timeline,
  windows: Windows,
  notes: Notes,
  keys: Keys,
  columns: Columns,
  funnel: Funnel,
  dial: Dial,
}

export function FilmGraphic({
  scene,
  progress,
  seconds,
}: {
  scene: VideoScene
  progress: number
  seconds: number
}) {
  const Graphic = scene.layout && illustrations[scene.layout]
  if (!Graphic) return null
  return (
    <div aria-hidden style={{ ...fill, opacity: reveal(progress, 0, 0.36) }}>
      <Graphic colors={sceneColors(scene)} progress={progress} seconds={seconds} />
    </div>
  )
}
