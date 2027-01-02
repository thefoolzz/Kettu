import type { ReactElement } from 'react'
import {
  Airplane01Icon,
  AudioWave01Icon,
  Camera01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  CloudUploadIcon,
  CodeIcon,
  DocumentAttachmentIcon,
  File01Icon,
  Folder01Icon,
  FavouriteIcon,
  Image01Icon,
  Mail01Icon,
  Pen01Icon,
  Search01Icon,
  SentIcon,
  User02Icon,
  Settings01Icon,
} from '@hugeicons/core-free-icons'
import { VIDEO_PALETTE as paint } from '@shared/video'
import type { interactionLayouts } from '@shared/video/interaction-layouts'
import { sceneColors } from '@shared/video/scenes'
import { center, drag, fill, frame, shadow, square } from './artwork-frame'
import { Icon, Label, Pointer } from './interaction-art-parts'
import {
  Checkout,
  Mixer,
  Camera,
  Timer,
  Slides,
  Split,
  Bank,
  Files,
  Crop,
  Radio,
  Switch,
  Theme,
} from './interaction-art-media'
import { reveal, type MotionArtworkProps } from './scene-motion'

function Board({ scene, progress }: MotionArtworkProps) {
  const { ink, accent, glow } = sceneColors(scene)
  const move = drag(progress, 0.16, 0.79)
  const lift = Math.sin(Math.PI * move)
  const offset = `translate(${(move - 1) * 36}cqw,${(1 - move) * 20 - lift * 19}cqh)`
  const land = reveal(progress, 0.78)
  return (
    <div style={{ ...fill, transform: `rotate(${-5 + land * 3}deg) scale(${1 + 0.07 * move})` }}>
      {[paint.rose, paint.blue, paint.mint].map((color, i) => (
        <div
          key={color}
          style={{
            ...frame(i * 36 - 3, -5, 34, 110),
            background: paint.light + '77',
            borderRadius: '3cqmin',
          }}
        >
          {[0, 1, 2].map((j) => (
            <div
              key={j}
              style={{
                ...frame(6, j * 36 - 11, 88, 31),
                borderRadius: '3cqmin',
                background: paint.light,
                boxShadow: `0 0.6cqmin 1.4cqmin ${ink}13`,
                opacity: i === 0 && j === 1 ? 0.3 * move : 1,
                transform: i === 1 && j === 1 ? `translateY(${land * 54}cqh)` : undefined,
              }}
            >
              <div style={{ ...frame(9, 13, 30, 13), background: color, borderRadius: '4cqmin' }} />
              {[65, 44].map((width, row) => (
                <div
                  key={row}
                  style={{
                    ...frame(9, 36 + row * 13, width, 6),
                    background: ink + '27',
                    borderRadius: '2cqmin',
                  }}
                />
              ))}
              <div style={{ ...square(81, 78, 6), background: glow, borderRadius: '50%' }}>
                <Icon icon={User02Icon} size={4} />
              </div>
            </div>
          ))}
        </div>
      ))}
      <div
        style={{
          ...frame(27, 27, 46, 46),
          border: `0.5cqmin dashed ${accent}`,
          borderRadius: '4cqmin',
        }}
      />
      <div
        style={{
          ...frame(28, 28, 44, 44),
          background: accent,
          boxShadow: shadow,
          borderRadius: '3.5cqmin',
          transform: `${offset} rotate(${-7 * lift}deg)`,
          color: paint.light,
        }}
      >
        <div style={{ ...frame(8, 13, 32, 10), borderRadius: '4cqmin', background: paint.gold }} />
        <div style={{ ...square(85, 18, 6), opacity: land }}>
          <Icon icon={CheckmarkCircle02Icon} size={6} />
        </div>
      </div>
      <div style={{ ...fill, color: paint.light, transform: offset }}>
        <Label text={scene.title} x={31} y={46} width={38} size={9} style={{ textAlign: 'left' }} />
        <Label
          text={scene.subtitle}
          x={31}
          y={58}
          width={38}
          size={4.8}
          weight={530}
          style={{ textAlign: 'left' }}
        />
        <Pointer
          x={61}
          y={66}
          size={14}
          style={{ transform: `translate(${land * 6}cqw,${land * 3}cqh)` }}
        />
      </div>
    </div>
  )
}

function Peers({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent, ink, base } = sceneColors(scene)
  const overlay = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  const move = drag(progress, 0.14, 0.9)
  const scale = 0.54 + move * 0.46
  const breathe = Math.sin(seconds * 2)
  return (
    <div
      style={{
        ...fill,
        background: overlay
          ? undefined
          : `radial-gradient(${ink}4a 0.17cqmin,transparent 0.22cqmin) 0 0 / 4cqmin 4cqmin,${base}`,
      }}
    >
      <div
        style={{
          ...frame(12, 29, 76, 42),
          outline: `0.42cqmin solid ${ink}`,
          transform: `scale(${scale})`,
          background: overlay ? base + 'cc' : base,
        }}
      >
        {[0, 100].flatMap((x) =>
          [0, 100].map((y) => (
            <div
              key={x + '-' + y}
              style={{ ...square(x, y, 2.7), background: ink, outline: `0.4cqmin solid ${base}` }}
            />
          )),
        )}
      </div>
      <div style={{ ...fill, transform: `scale(${scale})` }}>
        <Label
          text={scene.title}
          size={17}
          width={69}
          x={15.5}
          y={46}
          weight={900}
          style={{ letterSpacing: '-0.04em' }}
        />
        <Label
          text={scene.subtitle}
          size={6}
          width={68}
          x={16}
          y={60}
          weight={620}
          style={{ color: accent }}
        />
      </div>
      {[-1, 1].map((direction) => {
        const color = direction < 0 ? paint.rose : paint.mint
        const travel = direction * (scale - 1)
        return (
          <div
            key={direction}
            style={{ ...fill, transform: `translate(${38 * travel}cqw,${21 * travel}cqh)` }}
          >
            <Pointer
              x={50 + direction * 38}
              y={50 + direction * 21}
              color={color}
              size={13}
              edge={paint.dark}
              style={{ transform: `rotate(${direction < 0 ? 180 : 0}deg)` }}
            />
            <div
              style={{
                ...square(50 + direction * 24, 50 + direction * 33, 12),
                borderRadius: '50%',
                boxShadow: shadow,
                background: color,
                color: paint.dark,
                transform: `translateY(${direction * breathe}cqmin)`,
              }}
            >
              <Icon icon={direction < 0 ? Pen01Icon : Image01Icon} size={6.6} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Search({ scene, progress }: MotionArtworkProps) {
  const { ink, glow, base } = sceneColors(scene)
  const pick = drag(progress, 0.55, 0.88)
  const click = reveal(progress, 0.86)
  return (
    <>
      {scene.backdrop !== 'clear' && scene.backdrop !== 'shade' && (
        <div
          style={{
            ...frame(-25, -25, 150, 150),
            transform: `rotate(-18deg) translateX(${2 * progress}%)`,
            background: `repeating-linear-gradient(90deg, transparent 0 18cqmin, ${ink}19 18cqmin 19cqmin), repeating-linear-gradient(transparent 0 18cqmin, ${ink}19 18cqmin 19cqmin), ${glow}`,
          }}
        />
      )}
      <div style={{ ...fill, transform: `translateY(${10 * (1 - reveal(progress, 0, 0.35))}%)` }}>
        <div
          style={{
            ...frame(10, 24, 80, 52),
            background: paint.dark,
            borderRadius: '5cqmin',
            boxShadow: shadow,
          }}
        />
        <div style={{ ...square(19, 41, 8), color: paint.light }}>
          <Icon icon={Search01Icon} size={8} />
        </div>
        <Label
          x={27}
          width={58}
          y={41}
          text={scene.title}
          typed={drag(progress, 0, 0.55)}
          size={11}
          style={{ color: paint.light, textAlign: 'left' }}
        />
        <div
          style={{
            ...frame(12, 55, 76, 17),
            background: paint.light + '19',
            borderRadius: '3cqmin',
          }}
        />
        <div
          style={{
            ...frame(12, 55, 76, 17),
            background: paint.light,
            borderRadius: '3cqmin',
            opacity: pick,
          }}
        />
        <div
          style={{
            ...fill,
            color: pick > 0.42 ? paint.dark : paint.light,
            opacity: reveal(progress, 0.25, 0.53),
          }}
        >
          <div style={square(19, 63.5, 6)}>
            <Icon icon={click > 0 ? CheckmarkCircle02Icon : DocumentAttachmentIcon} size={6} />
          </div>
          <Label
            text={scene.subtitle}
            x={26}
            width={49}
            y={63.5}
            size={6.8}
            weight={580}
            style={{ textAlign: 'left' }}
          />
          <div
            style={{
              ...square(81, 63.5, 8),
              background: base,
              color: ink,
              borderRadius: '2cqmin',
              transform: `scale(${1 - 0.2 * Math.sin(click * Math.PI)})`,
            }}
          >
            <Icon icon={SentIcon} size={4.6} />
          </div>
        </div>
      </div>
      <Pointer
        x={81}
        y={64}
        size={12}
        style={{
          transform: `translate(${(1 - pick) * 14}cqw,${(1 - pick) * 30}cqh) scale(${1 - 0.24 * Math.sin(click * Math.PI)})`,
        }}
      />
    </>
  )
}

function Nodes({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent, glow, ink, base } = sceneColors(scene)
  const connect = drag(progress, 0.08, 0.78)
  const linked = reveal(progress, 0.74)
  const signal = (seconds * 0.68) % 1
  return (
    <div
      style={{
        ...fill,
        background: `radial-gradient(${ink}44 0.19cqmin,transparent 0.21cqmin) 0 0 / 3cqmin 3cqmin`,
      }}
    >
      <Label x={7} y={14} width={86} size={10} text={scene.title} />
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={fill}
        width="100%"
        height="100%"
        fill="none"
      >
        <path
          d="M16 34 C40 34 28 53 47 53 M16 72 C40 72 28 53 47 53"
          stroke={accent}
          strokeWidth="0.65"
        />
        <path d="M47 53 H84" stroke={glow} strokeDasharray="2 2" />
        <path
          d="M47 53 H84"
          stroke={accent}
          strokeWidth="0.9"
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1 - connect}
        />
      </svg>
      <div
        style={{
          ...square(47, 53, 3),
          background: ink,
          boxShadow: `0 0 3cqmin ${accent}`,
          borderRadius: '50%',
          opacity: linked,
          transform: `translateX(${signal * 37}cqw)`,
        }}
      />
      {[
        { icon: Image01Icon, y: 34 },
        { icon: File01Icon, y: 72 },
      ].map(({ icon, y }) => (
        <div
          key={y}
          style={{
            ...square(16, y, 18),
            background: glow,
            color: ink,
            borderRadius: '5cqmin',
            boxShadow: shadow,
          }}
        >
          <Icon icon={icon} size={9} />
        </div>
      ))}
      <div
        style={{
          ...square(47, 53, 23),
          background: base,
          border: `0.6cqmin solid ${accent}`,
          color: accent,
          borderRadius: '50%',
          boxShadow: shadow,
        }}
      >
        <Icon icon={Settings01Icon} size={13} style={{ transform: `rotate(${seconds * 42}deg)` }} />
      </div>
      <div
        style={{
          ...square(84, 53, 20),
          background: glow,
          borderRadius: '5cqmin',
          boxShadow: shadow,
        }}
      >
        <Icon icon={CloudUploadIcon} size={10} />
        <div
          style={{
            ...fill,
            ...center,
            background: accent,
            color: base,
            borderRadius: 'inherit',
            opacity: linked,
            transform: `scale(${0.78 + linked * 0.22})`,
          }}
        >
          <Icon icon={CheckmarkCircle02Icon} size={12} />
        </div>
      </div>
      <Label
        x={8}
        y={91}
        width={84}
        size={5}
        weight={540}
        text={scene.subtitle}
        style={{ color: accent }}
      />
      <Pointer
        x={47}
        y={53}
        color={ink}
        edge={base}
        size={10}
        style={{ transform: `translate(${connect * 37 + linked * 3}cqw,${linked * 8}cqh)` }}
      />
    </div>
  )
}

function Calendar({ scene, progress }: MotionArtworkProps) {
  const { ink, accent, base, glow } = sceneColors(scene)
  const reach = drag(progress, 0, 0.41)
  const book = drag(progress, 0.4, 0.86)
  return (
    <div style={{ ...fill, background: base }}>
      <div
        style={{
          ...frame(8, 10, 84, 80),
          display: 'grid',
          gridTemplate: 'repeat(5,1fr) / repeat(7,1fr)',
          transform: `scale(${0.88 + 0.25 * book})`,
          background: paint.light,
          borderRadius: '5cqmin',
          boxShadow: shadow,
        }}
      >
        {Array.from({ length: 31 }, (_, i) => (
          <div
            key={i}
            style={{
              ...center,
              color: (i + 1) % 7 < 2 ? accent : ink,
              opacity: 0.87 - book * 0.57,
              fontSize: '5cqmin',
              fontWeight: 550,
            }}
          >
            {i + 1}
          </div>
        ))}
        <div
          style={{
            ...square(50, 50, 12),
            color: paint.light,
            background: accent,
            fontSize: '6cqmin',
            fontWeight: 750,
            borderRadius: '50%',
            transform: `scale(${reach})`,
          }}
        >
          {18}
        </div>
        {[14, 61, 100].map((x) => (
          <div
            key={x}
            style={{ ...frame(x - 13, 94, 11, 1), background: glow, borderRadius: '2cqmin' }}
          />
        ))}
      </div>
      <div
        style={{
          ...fill,
          opacity: book,
          transform: `scale(${0.28 + book * 0.72})`,
          color: paint.light,
        }}
      >
        <div
          style={{
            ...frame(14, 32, 72, 36),
            borderRadius: '4cqmin',
            background: accent,
            boxShadow: shadow,
          }}
        />
        <div
          style={{
            ...frame(18, 36, 14, 28),
            background: paint.light + '23',
            borderRadius: '3cqmin',
          }}
        />
        <div
          style={{
            ...square(25, 50, 13),
            fontWeight: 850,
            fontSize: '8.5cqmin',
            whiteSpace: 'nowrap',
          }}
        >
          {18}
        </div>
        <Label
          text={scene.title}
          x={36}
          y={45}
          width={45}
          size={8.5}
          style={{ textAlign: 'left' }}
        />
        <Label
          text={scene.subtitle}
          x={36}
          y={57}
          width={45}
          size={4.6}
          weight={550}
          style={{ textAlign: 'left' }}
        />
      </div>
      <Pointer
        x={50}
        y={50}
        size={12}
        style={{
          transform: `translate(${(1 - reach) * 38 + book * 27}cqw,${(1 - reach) * 36 + book * 15}cqh)`,
        }}
      />
    </div>
  )
}

function Chat({ scene, progress, seconds }: MotionArtworkProps) {
  const { base, accent, ink, glow } = sceneColors(scene)
  const overlay = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  const ask = reveal(progress, 0, 0.42)
  const answer = reveal(progress, 0.55, 0.95)
  const react = reveal(progress, 0.8)
  return (
    <div style={{ ...fill, background: overlay ? undefined : base, color: paint.dark }}>
      <div
        style={{ ...fill, opacity: ask, transform: `translateY(${(1 - ask) * 12 - answer * 7}%)` }}
      >
        <div
          style={{
            ...frame(10, 30, 65, 23),
            borderRadius: '7cqmin 7cqmin 7cqmin 0',
            boxShadow: shadow,
            background: paint.light,
          }}
        />
        <Label text={scene.title} x={14} y={41.5} width={57} size={10.8} weight={720} />
        <div
          style={{
            ...square(67, 31, 12),
            background: paint.rose,
            color: paint.dark,
            borderRadius: '50%',
            transform: `rotate(12deg) scale(${react})`,
          }}
        >
          <Icon icon={FavouriteIcon} size={6} style={{ fill: paint.dark }} />
        </div>
      </div>
      <div style={{ ...fill, opacity: reveal(progress, 0.2, 0.43) * (1 - answer) }}>
        <div style={{ ...frame(64, 55, 26, 12), borderRadius: '6cqmin', background: glow }} />
        {[71, 77, 83].map((x, i) => (
          <div
            key={x}
            style={{
              ...square(x, 61, 3),
              borderRadius: '50%',
              background: ink,
              transform: `translateY(${Math.sin(seconds * 15 - i) * 1.6}cqmin)`,
            }}
          />
        ))}
      </div>
      <div style={{ ...fill, opacity: answer, transform: `translateY(${(1 - answer) * 23}%)` }}>
        <div
          style={{
            ...frame(26, 53, 64, 20),
            borderRadius: '7cqmin 7cqmin 0 7cqmin',
            boxShadow: shadow,
            background: accent,
          }}
        />
        <Label
          text={scene.subtitle}
          x={30}
          y={63}
          width={56}
          size={8.6}
          weight={580}
          style={{ color: overlay ? base : paint.light }}
        />
        <div style={{ ...square(86, 79, 6), color: accent, opacity: react }}>
          <Icon icon={CheckmarkCircle02Icon} size={5} />
        </div>
      </div>
    </div>
  )
}

function Code({ scene, progress }: MotionArtworkProps) {
  const { base, glow, accent } = sceneColors(scene)
  const run = reveal(progress, 0.48, 0.96)
  const syntax = [paint.mint, paint.orange, paint.blue, paint.rose, accent]
  return (
    <div style={{ ...fill, background: paint.dark }}>
      <div style={{ ...fill, background: `linear-gradient(110deg,${base},transparent)` }} />
      <div
        style={{
          ...frame(7, 9, 86, 82),
          border: `0.28cqmin solid ${glow}`,
          borderRadius: '3cqmin',
        }}
      />
      {syntax.slice(0, 3).map((color, i) => (
        <div
          key={i}
          style={{ ...square(13 + i * 4, 16, 2.6), background: color, borderRadius: '50%' }}
        />
      ))}
      <div style={{ ...square(16, 35, 10), color: paint.mint }}>
        <Icon icon={CodeIcon} size={9} />
      </div>
      <Label
        text={scene.title}
        typed={drag(progress, 0, 0.48)}
        x={24}
        y={35}
        width={61}
        size={13.5}
        style={{ textAlign: 'left', fontFamily: 'monospace', color: accent }}
      />
      {syntax.map((_, i) => (
        <div
          key={i}
          style={{
            ...frame(13 + (i % 3) * 3, 49 + i * 4.5, 24 + ((i * 7) % 18), 2.2),
            display: 'flex',
            gap: '1cqmin',
            transformOrigin: 'left',
            transform: `scaleX(${reveal(progress, 0.46 + i * 0.07, 0.69 + i * 0.07)})`,
          }}
        >
          {[2, 1, 3, 1].map((span, j) => (
            <div
              key={j}
              style={{
                flex: span,
                background: syntax[(i + j) % 5],
                opacity: j % 2 ? 0.5 : 1,
                borderRadius: '2cqmin',
              }}
            />
          ))}
        </div>
      ))}
      <div style={{ ...square(73, 59, 19), color: paint.mint, transform: `scale(${run})` }}>
        <Icon icon={CheckmarkCircle02Icon} size={18} />
      </div>
      <Label
        text={scene.subtitle}
        x={13}
        y={80}
        width={74}
        size={7.4}
        weight={550}
        style={{ textAlign: 'left', fontFamily: 'monospace', color: paint.mint, opacity: run }}
      />
    </div>
  )
}

// Quadratic strokes share the same moving endpoint as the pen nib.
const strokes = [
  [26, 51, 27, 51],
  [28, 50, 24, 65],
  [22, 72, 29, 62],
  [36, 56, 31, 65],
  [29, 69, 38, 62],
  [42, 59, 40, 65],
  [39, 69, 46, 57],
  [54, 43, 49, 58],
  [42, 74, 52, 63],
  [50, 68, 55, 65],
  [60, 63, 64, 61],
]

function Sign({ scene, progress }: MotionArtworkProps) {
  const { ink, accent, glow } = sceneColors(scene)
  const sign = drag(progress, 0.12, 0.83)
  const seal = reveal(progress, 0.8)
  let x = 16
  let y = 68
  let stroke = `M${x} ${y}`
  for (const [index, [cx, cy, ex, ey]] of strokes.entries()) {
    const t = Math.min(1, sign * strokes.length - index)
    if (t <= 0) break
    const pivotX = x + t * (cx - x)
    const pivotY = y + t * (cy - y)
    x = pivotX * (1 - t) + t * (cx + t * (ex - cx))
    y = pivotY * (1 - t) + t * (cy + t * (ey - cy))
    stroke += ` Q${pivotX} ${pivotY} ${x} ${y}`
  }
  return (
    <div style={{ ...fill, transform: 'rotate(-3deg)' }}>
      <div
        style={{
          ...frame(7, 10, 86, 80),
          background: paint.light,
          boxShadow: shadow,
          borderRadius: '0.7cqmin',
        }}
      />
      <Label
        text={scene.title}
        x={15}
        y={25}
        width={70}
        size={10}
        weight={680}
        style={{ fontFamily: 'serif', textAlign: 'left' }}
      />
      {[68, 49, 58].map((width, i) => (
        <div key={width} style={{ ...frame(15, 37 + i * 4, width, 1.4), background: ink + '20' }} />
      ))}
      <div style={{ ...frame(15, 71, 54, 0.3), background: ink }} />
      <svg
        width="100%"
        height="100%"
        style={fill}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        fill="none"
      >
        <path d={stroke} strokeWidth="0.66" strokeLinecap="round" stroke={accent} />
      </svg>
      <div
        style={{
          ...square(75, 65, 17),
          borderRadius: '50%',
          background: glow,
          color: accent,
          opacity: seal,
          transform: `scale(${2 - seal}) rotate(${20 * seal}deg)`,
        }}
      >
        <Icon icon={CheckmarkCircle02Icon} size={14} />
      </div>
      <Label
        text={scene.subtitle}
        x={15}
        y={79.5}
        width={69}
        size={5}
        weight={540}
        style={{ textAlign: 'left', color: accent }}
      />
      <div
        style={{
          ...square(0, 0, 11),
          translate: '-14% -86%',
          color: ink,
          opacity: 1 - seal,
          transform: `translate(${x}cqw,${y}cqh)`,
        }}
      >
        <Icon icon={Pen01Icon} size={11} style={{ fill: paint.light }} />
      </div>
    </div>
  )
}

function Dock({ scene, progress }: MotionArtworkProps) {
  const { base, ink, accent } = sceneColors(scene)
  const overlay = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  const sweep = drag(progress, 0.08, 0.84)
  const launch = reveal(progress, 0.81)
  const icons = [
    Mail01Icon,
    Folder01Icon,
    Clock01Icon,
    Camera01Icon,
    AudioWave01Icon,
    Settings01Icon,
  ]
  const colors = [paint.blue, paint.mint, paint.light, paint.rose, paint.dark, paint.violet]
  return (
    <div
      style={{
        ...fill,
        background: overlay
          ? `linear-gradient(transparent,${base}df 21%,${base}ea 39%,transparent 84%)`
          : base,
      }}
    >
      <div
        style={{
          ...frame(-20, 54, 140, 80),
          background: ink + '0f',
          borderRadius: '50%',
          transform: `rotate(${25 - 30 * sweep}deg)`,
        }}
      />
      <Label text={scene.title} x={8} y={20} width={84} size={14} weight={840} />
      <Label
        text={scene.subtitle}
        x={10}
        y={34}
        width={80}
        size={5.5}
        weight={580}
        style={{ color: accent }}
      />
      <div
        style={{
          ...frame(5, 52, 90, 25),
          background: paint.light + '4f',
          border: `0.35cqmin solid ${paint.light}99`,
          borderRadius: '7cqmin',
          boxShadow: shadow,
        }}
      />
      {icons.map((icon, i) => {
        const distance = i - 4 * sweep
        const focus = Math.exp(-distance * distance * 2)
        const nudge = 4 * distance * Math.exp(-distance * distance * 0.65)
        const bounce = i === 4 ? Math.sin(launch * Math.PI) : 0
        return (
          <div
            key={i}
            style={{
              ...square(15 + i * 14, 64, 12),
              color: i === 4 ? paint.mint : paint.dark,
              background: colors[i],
              borderRadius: '29%',
              boxShadow: `0 1cqmin 2cqmin ${paint.dark}2e`,
              transform: `translate(${nudge}cqw,${-6 * focus - 5 * bounce}cqmin) scale(${1 + 0.65 * focus})`,
            }}
          >
            <Icon icon={icon} size={7.5} />
          </div>
        )
      })}
      <Pointer
        x={15}
        y={65}
        size={13}
        edge={paint.light}
        style={{ transform: `translate(${56 * sweep}cqw,${launch * 7}cqh)` }}
      />
    </div>
  )
}

function Mail({ scene, progress }: MotionArtworkProps) {
  const { base, ink } = sceneColors(scene)
  const open = drag(progress, 0, 0.46)
  const rise = drag(progress, 0.27, 0.95)
  return (
    <div style={{ ...fill, background: base }}>
      <div
        style={{
          ...frame(14, 41, 72, 44),
          background: paint.dark,
          borderRadius: '2cqmin',
          boxShadow: shadow,
        }}
      />
      <div
        style={{
          ...frame(14, 41, 72, 28),
          background: paint.dark,
          transformOrigin: 'top',
          transform: `scaleY(${1 - open * 2})`,
          clipPath: 'polygon(0 0,100% 0,50% 100%)',
        }}
      />
      <div style={{ ...fill, opacity: open, transform: `translateY(${(1 - rise) * 21}cqh)` }}>
        <div
          style={{ ...frame(19, 17, 62, 47), background: paint.light, borderRadius: '1.3cqmin' }}
        />
        <div style={{ ...frame(26, 24, 48, 0.4), background: paint.dark }} />
        <Label
          text={scene.title}
          x={23}
          y={34}
          width={54}
          size={10.5}
          style={{ color: paint.dark, fontFamily: 'serif' }}
        />
        <Label
          text={scene.subtitle}
          x={23}
          y={46}
          width={54}
          size={4.7}
          weight={550}
          style={{ color: paint.dark }}
        />
      </div>
      <div
        style={{
          ...frame(14, 41, 72, 44),
          background: `linear-gradient(130deg,${paint.orange} 50%,${paint.gold} 50%)`,
          clipPath: 'polygon(0 0,50% 48%,100% 0,100% 100%,0 100%)',
          borderRadius: '2cqmin',
        }}
      />
      <div
        style={{
          ...frame(14, 59, 72, 26),
          background: paint.orange,
          clipPath: 'polygon(50% 0,100% 100%,0 100%)',
        }}
      />
      <div
        style={{
          ...square(50, 68, 13),
          background: paint.dark,
          color: paint.light,
          borderRadius: '50%',
          boxShadow: shadow,
          transform: `rotate(${rise * 10}deg)`,
        }}
      >
        <Icon icon={SentIcon} size={6.8} />
      </div>
      {[-1, 1].map((side) => (
        <div
          key={side}
          style={{
            ...square(50 + side * 39, 30, 9),
            color: ink,
            transform: `translateY(${(1 - rise) * 20}cqh) rotate(${side * 18}deg)`,
            opacity: rise,
          }}
        >
          <Icon icon={Mail01Icon} size={9} />
        </div>
      ))}
    </div>
  )
}

function Ticket({ scene, progress }: MotionArtworkProps) {
  const { ink, accent, base } = sceneColors(scene)
  const scan = drag(progress, 0.2, 0.89)
  const done = reveal(progress, 0.86)
  return (
    <div style={{ ...fill, background: accent }}>
      <div
        style={{
          ...fill,
          transform: `rotate(${-9 + scan * 6}deg) translateY(${(1 - reveal(progress, 0, 0.4)) * 17}cqh)`,
        }}
      >
        <div
          style={{
            ...frame(17, 10, 66, 80),
            background: base,
            borderRadius: '4cqmin',
            boxShadow: shadow,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              ...frame(0, 0, 100, 10),
              background: `repeating-linear-gradient(-45deg,${ink} 0 1cqmin,transparent 1cqmin 2.3cqmin)`,
            }}
          />
          <div style={{ ...frame(0, 53, 100, 1), borderTop: `0.44cqmin dashed ${ink}55` }} />
          {[0, 100].map((x) => (
            <div key={x} style={{ ...square(x, 53, 7), borderRadius: '50%', background: accent }} />
          ))}
        </div>
        <Label text={scene.title} x={23} y={27.5} width={54} size={10} weight={920} />
        <Label text={scene.subtitle} x={23} y={44} width={54} size={6} weight={570} />
        <div
          style={{
            ...frame(25, 59, 50, 22),
            background: `repeating-linear-gradient(90deg,${ink} 0 0.65cqmin,transparent 0.65cqmin 1cqmin,${ink} 1cqmin 2.1cqmin,transparent 2.1cqmin 2.7cqmin,${ink} 2.7cqmin 3cqmin,transparent 3cqmin 3.8cqmin)`,
          }}
        />
        <div
          style={{
            ...frame(22, 57, 56, 0.7),
            transform: `translateY(${25 * scan}cqh)`,
            background: paint.orange,
            boxShadow: `0 0 2cqmin ${paint.orange}`,
            opacity: 1 - done,
          }}
        />
        <div
          style={{
            ...square(76, 76, 18),
            background: paint.mint,
            color: paint.dark,
            borderRadius: '50%',
            boxShadow: shadow,
            transform: `rotate(12deg) scale(${done})`,
          }}
        >
          <Icon icon={CheckmarkCircle02Icon} size={13} />
        </div>
      </div>
    </div>
  )
}

function Flight({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent, ink, base, glow } = sceneColors(scene)
  const fly = drag(progress, 0.04, 0.96)
  const x = 64 * fly
  const y = -98 * fly + 64 * fly * fly
  return (
    <div
      style={{
        ...fill,
        background: `linear-gradient(90deg,${ink}14 0.19cqmin,transparent 0.19cqmin) 0 0 / 8cqmin 8cqmin,linear-gradient(${ink}14 0.19cqmin,transparent 0.19cqmin) 0 0 / 8cqmin 8cqmin`,
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={fill}
        fill={glow}
      >
        <path d="M-5 33 l13 4 5 12 7 1 9 7 -3 8 5 1 3 7 -11 10 -8 6 -17 -4 Z M 65 29 l4 -5 8 3 4 -7 16 8 10 3 -2 20 -16 5 -9 -9 -10 -2 -5 -9 Z" />
        <path d="M35 65 l6 2 1 3 -7 2 -4 -2 Z M52 54 l10 -4 4 7 -7 4 -6 -2 Z M70 57 l5 3 -2 3 -5 -3 Z" />
        <path
          d="M18 70 Q50 21 82 36"
          stroke={ink}
          strokeDasharray="1 2"
          fill="none"
          opacity="0.5"
          strokeWidth="0.45"
        />
        <path
          d="M18 70 Q50 21 82 36"
          stroke={accent}
          strokeDasharray={1}
          strokeDashoffset={1 - fly}
          pathLength={1}
          fill="none"
          strokeWidth="0.7"
        />
      </svg>
      <Label text={scene.title} x={8} y={14} width={84} size={12} style={{ textAlign: 'left' }} />
      <Label
        text={scene.subtitle}
        x={8}
        y={90}
        width={84}
        size={6}
        weight={560}
        style={{ color: accent, textAlign: 'left' }}
      />
      <div
        style={{
          ...square(18, 70, 4),
          borderRadius: '50%',
          background: base,
          border: `0.8cqmin solid ${accent}`,
        }}
      />
      <div
        style={{
          ...square(82, 36, 15),
          borderRadius: '50%',
          border: `0.6cqmin solid ${accent}`,
          transform: `scale(${0.7 + (seconds % 1)})`,
          opacity: 1 - (seconds % 1),
        }}
      />
      <div
        style={{
          ...square(18, 70, 12),
          color: ink,
          filter: `drop-shadow(0 2cqmin 2cqmin ${base})`,
          transform: `translate(${x}cqw,${y}cqh) rotate(${-18 + fly * 82}deg)`,
        }}
      >
        <Icon icon={Airplane01Icon} size={12} style={{ fill: ink }} />
      </div>
    </div>
  )
}

const layouts: Record<
  keyof typeof interactionLayouts,
  (props: MotionArtworkProps) => ReactElement
> = {
  uiBoard: Board,
  uiFlight: Flight,
  uiPeers: Peers,
  uiTicket: Ticket,
  uiSearch: Search,
  uiMail: Mail,
  uiNodes: Nodes,
  uiCalendar: Calendar,
  uiChat: Chat,
  uiCode: Code,
  uiSign: Sign,
  uiDock: Dock,
  uiCheckout: Checkout,
  uiMixer: Mixer,
  uiCamera: Camera,
  uiTimer: Timer,
  uiSlides: Slides,
  uiSplit: Split,
  uiBank: Bank,
  uiFiles: Files,
  uiCrop: Crop,
  uiRadio: Radio,
  uiSwitch: Switch,
  uiTheme: Theme,
}

function TaskOverlay({ scene, progress }: MotionArtworkProps) {
  const { base, accent } = sceneColors(scene)
  const move = drag(progress, 0.05, 0.83)
  const cursor = reveal(progress, 0.83)
  const lift = Math.sin(Math.PI * move)
  return (
    <>
      <div
        style={{
          ...frame(16, 62, 68, 31),
          border: `0.5cqmin dashed ${paint.light}`,
          borderRadius: '3cqmin',
        }}
      />
      <div
        style={{
          ...fill,
          transformOrigin: '50% 73%',
          transform: `translate(${(move - 1) * 29}cqw,${-lift * 17}cqh) rotate(${lift * -8}deg)`,
        }}
      >
        <div
          style={{
            ...frame(17, 63, 66, 29),
            borderRadius: '2.5cqmin',
            background: base + 'f7',
            boxShadow: shadow,
          }}
        />
        <div
          style={{ ...frame(21, 67, 12, 2.2), background: paint.gold, borderRadius: '3cqmin' }}
        />
        <div style={{ ...square(77, 71, 7), color: accent, opacity: cursor }}>
          <Icon icon={CheckmarkCircle02Icon} size={7} />
        </div>
        <Label
          text={scene.title}
          x={21}
          y={75}
          size={8.2}
          width={51}
          style={{ textAlign: 'left' }}
        />
        <Label
          text={scene.subtitle}
          x={21}
          y={85}
          size={5.3}
          width={58}
          weight={550}
          style={{ textAlign: 'left', color: accent }}
        />
        <Pointer
          x={77}
          y={86}
          size={13}
          style={{ transform: `translate(${cursor * 4}cqw,${cursor * 2}cqh)` }}
        />
      </div>
    </>
  )
}

// Shrink the control to a live inset while keeping the copy at the scale of the user's footage.
function FootageCaption({ scene, progress, seconds }: MotionArtworkProps) {
  const { layout } = scene
  const Artwork = layouts[layout as keyof typeof layouts]
  const { accent, base, ink } = sceneColors(scene)
  const intro = reveal(progress, 0, 0.43)
  const rising = `translateY(${(1 - intro) * 7}cqh)`
  const miniature = { ...scene, backdrop: 'solid' as const, title: '', subtitle: '' }
  const content = sceneColors(miniature)
  const panel =
    layout === 'uiCalendar' || layout === 'uiTicket' || layout === 'uiSign' || layout === 'uiMail'
  const player = layout === 'uiRadio' || layout === 'uiTimer' || layout === 'uiMixer'
  const right =
    layout === 'uiBank' || layout === 'uiCheckout' || layout === 'uiSwitch' || layout === 'uiFiles'
  const left = right ? 9 : 36
  return (
    <div
      style={{
        ...fill,
        transform: rising,
        opacity: intro,
        color: panel ? base : ink,
      }}
    >
      {player ? (
        <div
          style={{
            ...fill,
            background: `linear-gradient(transparent 50%,${paint.dark}cc 70%,${paint.dark}f0)`,
          }}
        />
      ) : (
        <div
          style={{
            ...frame(5, 64, 88, 30),
            background: panel ? paint.light + 'f7' : base + 'ed',
            borderRadius: '4cqmin',
            boxShadow: shadow,
          }}
        />
      )}
      <div
        style={{
          ...square(right ? 79 : 19, 79, player ? 25 : 23),
          borderRadius: player ? '50%' : '4cqmin',
          overflow: 'hidden',
          boxShadow: shadow,
          background: content.base,
          color: content.ink,
          containerType: 'size',
        }}
      >
        <div style={{ ...fill, transform: compactView[layout as keyof typeof layouts] }}>
          <Artwork scene={miniature} progress={progress} seconds={seconds} />
        </div>
      </div>
      <Label
        text={scene.title}
        x={left}
        y={73.5}
        width={53}
        size={8.8}
        weight={800}
        style={{ textAlign: 'left', fontFamily: panel ? 'serif' : undefined }}
      />
      <Label
        text={scene.subtitle}
        x={left}
        y={85}
        width={53}
        size={5.2}
        weight={540}
        style={{
          textAlign: 'left',
          color: panel ? base : accent,
          opacity: reveal(progress, 0.16, 0.65),
        }}
      />
      {player && (
        <div style={{ ...frame(36, 93, 53, 0.6), background: ink + '55' }}>
          <div
            style={{
              ...fill,
              background: accent,
              transformOrigin: 'left',
              transform: `scaleX(${1 - Math.exp(-seconds / 2)})`,
            }}
          />
        </div>
      )}
      {panel && (
        <div style={{ ...frame(33, 67, 0.2, 24), borderLeft: `0.24cqmin dashed ${base}55` }} />
      )}
    </div>
  )
}

// Frame the active part of each control in its square inset.
const compactView: Partial<Record<keyof typeof layouts, string>> = {
  uiRadio: 'translate(0,19%) scale(1.24)',
  uiSign: 'translate(0,-12%) scale(1.3)',
  uiBank: 'scale(1.2)',
  uiCalendar: 'scale(1.17)',
  uiSwitch: 'scale(1.14)',
  uiFiles: 'scale(1.1)',
}

export function InteractionArtwork({ scene, progress, seconds }: MotionArtworkProps) {
  const { layout, backdrop } = scene
  const Artwork = layouts[layout as keyof typeof layouts]
  if (backdrop !== 'shade' && backdrop !== 'clear')
    return <Artwork scene={scene} progress={progress} seconds={seconds} />
  const overlay = { ...scene, photo: undefined }
  if (layout === 'uiBoard')
    return <TaskOverlay scene={overlay} progress={progress} seconds={seconds} />
  if (
    layout === 'uiCamera' ||
    layout === 'uiCrop' ||
    layout === 'uiSplit' ||
    layout === 'uiSlides' ||
    layout === 'uiTheme'
  ) {
    return <Artwork scene={overlay} progress={progress} seconds={seconds} />
  }
  if (layout === 'uiCode') {
    return (
      <div
        style={{
          ...frame(8, 50, 84, 44),
          containerType: 'size',
          overflow: 'hidden',
          borderRadius: '4cqmin',
          opacity: reveal(progress, 0, 0.3),
        }}
      >
        <Code scene={overlay} progress={progress} seconds={seconds} />
      </div>
    )
  }
  if (layout === 'uiChat' || layout === 'uiPeers' || layout === 'uiDock' || layout === 'uiSearch') {
    return (
      <div
        style={{
          ...frame(3, 41, 94, 59),
          containerType: 'size',
          overflow: 'hidden',
          color: paint.light,
        }}
      >
        <Artwork scene={overlay} progress={progress} seconds={seconds} />
      </div>
    )
  }
  return <FootageCaption scene={overlay} progress={progress} seconds={seconds} />
}
