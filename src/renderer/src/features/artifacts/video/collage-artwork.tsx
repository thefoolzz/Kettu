import type { CSSProperties, ReactElement } from 'react'
import { VIDEO_PALETTE as paint } from '@shared/video'
import { printInk as color, type collageLayouts } from '@shared/video/collage-layouts'
import { sceneColors } from '@shared/video/scenes'
import { Still } from './film-still'
import { drag, fill, frame, shadow, square } from './artwork-frame'
import { reveal, typeSize, type MotionArtworkProps } from './scene-motion'

type Print = MotionArtworkProps & ReturnType<typeof sceneColors> & { overlay: boolean }
const { light, dark } = paint
const { paper, red, yellow, stamp, blue } = color
const vignette = `radial-gradient(ellipse, transparent 32%, ${dark}9c)`
const grid = (ink: string, step: number) =>
  `repeating-linear-gradient(90deg, ${ink} 0 0.13cqmin, transparent 0 ${step}cqmin), repeating-linear-gradient(0deg, ${ink} 0 0.13cqmin, transparent 0 ${step}cqmin)`
const paperShadow = `0 0.6cqmin 0.6cqmin ${dark}42, ${shadow}`
const circle: CSSProperties = { borderRadius: '50%', overflow: 'hidden' }
const mat = '1.5cqmin solid ' + paper
const stripHoles = `radial-gradient(ellipse 1.25cqmin 1.6cqmin, ${paper} 85%, transparent 95%) 0 center / 5cqmin 100%`
const perforations = `radial-gradient(circle 1cqmin, ${dark} 95%, transparent) 50% 0 / 100% 3cqmin`

function Photo({
  p,
  at = 0,
  style,
  position,
}: {
  p: Print
  at?: number
  style?: CSSProperties
  position?: string
}) {
  const { scene, seconds, progress } = p
  const photo = at ? (scene.extraPhotos?.[at - 1] ?? scene.photo) : scene.photo
  if (p.overlay || !photo) return null
  return (
    <div style={{ position: 'absolute', overflow: 'hidden', ...style }}>
      <Still photo={photo} seconds={seconds} progress={progress} position={position} />
    </div>
  )
}

function Line({
  p,
  x,
  y,
  width,
  size,
  wrapWidth = width,
  sub = false,
  style,
}: {
  p: Print
  x: number
  y: number
  width: number
  size: number
  wrapWidth?: number
  sub?: boolean
  style?: CSSProperties
}) {
  const text = sub ? p.scene.subtitle : p.scene.title
  if (!text) return null
  const show = reveal(p.progress, sub ? 0.48 : 0.22, sub ? 1 : 0.84)
  const narrow = wrapWidth < 40 || (sub && p.scene.layout === 'photoReel')
  const lines = Math.max(1, Math.ceil(text.length / (narrow ? 15 : sub ? 40 : 26)))
  const tight = p.scene.layout === 'photoPins' || p.scene.layout === 'photoWindow'
  const height = tight && lines > 1 ? 7 : sub ? 9 : 14
  const label = style?.color === light || style?.color === paper ? dark : p.base
  return (
    <div
      style={{
        position: 'absolute',
        left: x + '%',
        top: y + '%',
        width: width + '%',
        translate: '-50% -50%',
        opacity: show,
        textAlign: 'center',
        fontSize: typeSize(text, Math.min(size, height / lines), wrapWidth * 0.92, lines),
        lineHeight: 1.12,
        fontWeight: sub ? 500 : 880,
        color: p.ink,
        ...(p.overlay &&
          !style?.background && {
            background: label,
            boxShadow: '0 0 0 .6cqmin ' + label,
          }),
        transform: `translateY(${(1 - show) * 40}%)`,
        ...style,
      }}
    >
      {text}
    </div>
  )
}

function Tear(p: Print) {
  const { progress, accent, glow } = p
  const strip =
    'polygon(0 0, 91% 0, 94% 5%, 91% 9%, 98% 17%, 94% 23%, 97% 27%, 91% 30%, 94% 37%, 88% 44%, 96% 49%, 96% 56%, 93% 59%, 99% 68%, 94% 71%, 91% 78%, 95% 82%, 92% 90%, 98% 96%, 96% 100%, 0 100%)'
  return (
    <>
      <Photo p={p} at={2} style={{ ...fill, filter: 'saturate(1.35)' }} />
      <div
        style={{
          ...frame(-10, -14, 84, 130),
          background: p.overlay ? paper + '2c' : paper,
          clipPath: strip,
          transform: `translateX(${(reveal(progress) - 1) * 76}%) rotate(-9deg)`,
        }}
      >
        <Photo
          p={p}
          style={{ ...fill, right: '1.5%', clipPath: strip, filter: 'grayscale(1) contrast(1.32)' }}
        />
        <div
          style={{
            ...fill,
            background: `radial-gradient(${dark}8c 16%, transparent 17%) 0 0 / 1cqmin 1cqmin`,
          }}
        />
      </div>
      <div
        style={{
          ...square(79, 64, 58),
          transform: `rotate(${25 - 63 * reveal(progress, 0.12, 0.75)}deg) scale(${reveal(progress, 0.12, 0.75)})`,
          ...circle,
          background: p.overlay ? 'transparent' : yellow,
          border: `1cqmin solid ${paper}`,
          boxShadow: shadow,
        }}
      >
        <Photo p={p} at={1} style={{ ...fill, inset: '8%', ...circle }} />
      </div>
      <div
        style={{
          ...frame(6, 25, 61, 27),
          background: accent,
          boxShadow: paperShadow,
          clipPath: 'polygon(0 0,98% 3%,100% 97%, 59% 95%, 5% 100%)',
          transform: `rotate(-7deg) translateX(${(reveal(progress, 0.2, 0.75) - 1) * 120}%)`,
        }}
      />
      <Line p={p} x={37} y={38} width={53} size={18} style={{ color: paper, rotate: '-7deg' }} />
      <Line
        p={p}
        sub
        x={39}
        y={58}
        width={46}
        size={5.3}
        style={{
          color: dark,
          rotate: '3deg',
          background: yellow,
          paddingBlock: '1.4cqmin',
          boxShadow: shadow,
          fontWeight: 750,
        }}
      />
      <div style={{ ...frame(11, 18, 14, 6), background: glow, opacity: 0.82, rotate: '-22deg' }} />
    </>
  )
}

function Vinyl(p: Print) {
  const { progress, seconds, base, ink } = p
  const spin = reveal(progress, 0.08, 1)
  return (
    <>
      <div
        style={{
          ...fill,
          background: `repeating-linear-gradient(115deg,${ink}18 0 .3cqmin,transparent .3cqmin 2cqmin)`,
        }}
      />
      <div
        style={{
          ...square(50, 44, p.overlay ? 48 : 68),
          ...circle,
          boxShadow: paperShadow,
          background: `conic-gradient(from 30deg, transparent, ${light}55,transparent 20% 47%,${light}4a 66%,transparent 74%),repeating-radial-gradient(${dark} 0 .54cqmin,${paper}44 .6cqmin .74cqmin),${dark}`,
          transform: `translateX(${38 * spin - 17}cqw) rotate(${spin * 130 + seconds * 55}deg)`,
        }}
      >
        <Photo p={p} at={1} style={{ ...fill, inset: '31%', ...circle }} />
        <div
          style={{
            ...square(50, 50, 3),
            ...circle,
            background: base,
            border: `.4cqmin solid ${dark}`,
          }}
        />
      </div>
      <div
        style={{
          ...square(34, 44, 68),
          boxShadow: paperShadow,
          overflow: 'hidden',
          transform: `rotate(${(1 - spin) * -16}deg)`,
        }}
      >
        <Photo p={p} style={fill} />
        <div style={{ ...fill, border: `.8cqmin solid ${paper}cc`, inset: '4%' }} />
        <div
          style={{
            ...frame(0, 81, 100, 12),
            background: `repeating-linear-gradient(90deg,${paper} 0 .62cqmin, transparent .65cqmin 1.3cqmin)`,
            opacity: 0.67,
          }}
        />
      </div>
      <Line
        p={p}
        x={28}
        y={88}
        width={48}
        size={12}
        style={{ textAlign: 'left', fontStyle: 'italic' }}
      />
      <Line
        p={p}
        sub
        x={74}
        y={89}
        width={42}
        size={4.8}
        style={{ textAlign: 'right', fontWeight: 710 }}
      />
    </>
  )
}

function Contact(p: Print) {
  const { progress, accent } = p
  const pick = reveal(progress, 0.58, 1)
  return (
    <>
      <div style={{ ...fill, background: p.overlay ? 'transparent' : dark }} />
      <Line
        p={p}
        x={34}
        y={10}
        width={58}
        size={9}
        style={{ color: paper, textAlign: 'left', fontFamily: 'monospace' }}
      />
      {[0, 1, 2, 3, 4, 5].map((index) => {
        const arrival = reveal(progress, index * 0.075, 0.45 + index * 0.075)
        const main = index === 1
        return (
          <div
            key={index}
            style={{
              ...frame(4 + 31 * (index % 3), 20 + 32 * Math.floor(index / 3), 30, 30),
              transform: `translateY(${(1 - arrival) * 86}%)`,
              opacity: arrival,
              background: p.overlay && !main ? dark + '4a' : undefined,
              border: `.3cqmin solid ${paper}c0`,
              filter: main ? 'none' : `saturate(${1 - pick * 0.8}) brightness(${1 - pick * 0.18})`,
            }}
          >
            <Photo
              p={p}
              at={[1, 0, 2, 2, 1, 0][index]}
              style={fill}
              position={index > 2 ? '70% 35%' : '24% 64%'}
            />
            <div style={{ ...frame(2, 3, 5, 6), border: `.4cqmin solid ${accent}` }} />
          </div>
        )
      })}
      <div
        style={{
          ...frame(33, 16, 34, 37),
          ...circle,
          border: `1cqmin solid ${red}`,
          transform: `rotate(-8deg) scale(${1.3 - pick * 0.3})`,
          opacity: pick,
        }}
      />
      <div
        style={{
          ...frame(34, 17, 34, 36),
          ...circle,
          border: `.44cqmin solid ${red}`,
          rotate: '-3deg',
          opacity: pick,
        }}
      />
      <div style={{ ...frame(5, 89, 19, 4), background: stripHoles }} />
      <Line
        p={p}
        sub
        x={63}
        y={91}
        width={62}
        size={5.3}
        style={{ color: accent, textAlign: 'right', fontFamily: 'monospace' }}
      />
    </>
  )
}

function Fold(p: Print) {
  const { progress, accent } = p
  const fold = reveal(progress, 0, 0.95)
  return (
    <>
      {!p.overlay && <div style={{ ...fill, background: color.kraft }} />}
      <div
        style={{
          ...frame(7, 8, 86, 84),
          boxShadow: paperShadow,
          background: p.overlay ? 'transparent' : paper,
          border: p.overlay ? mat : undefined,
          rotate: '-2deg',
        }}
      >
        <Photo p={p} style={{ ...frame(3, 6, 47, 88) }} />
        <div
          style={{
            ...frame(50, 0, 50, 100),
            background: p.overlay ? paper + '22' : paper,
            boxShadow: shadow,
            transformOrigin: '0% 50%',
            transform: `perspective(170cqmin) rotateY(${(fold - 1) * 170}deg)`,
          }}
        >
          <Photo p={p} at={1} style={frame(9, 39, 82, 44)} />
          <div style={{ ...frame(9, 33, 82, 1), background: accent }} />
          <div
            style={{
              ...fill,
              background: `linear-gradient(90deg,${dark}35,transparent 10%,${light}73 60%,transparent)`,
            }}
          />
        </div>
        <div
          style={{
            ...frame(42, 0, 8, 100),
            background: `linear-gradient(90deg,transparent,${dark}33)`,
          }}
        />
      </div>
      <div style={{ ...fill, opacity: drag(progress, 0.42, 0.76) }}>
        <Line
          p={p}
          x={71}
          y={23}
          width={36}
          size={11.5}
          style={{ fontWeight: 600, fontFamily: 'serif', rotate: '-2deg' }}
        />
        <Line
          p={p}
          sub
          x={73}
          y={82}
          width={35}
          size={4.3}
          style={{ color: accent, fontFamily: 'serif', rotate: '-2deg' }}
        />
      </div>
    </>
  )
}

function Loupe(p: Print) {
  const { progress, seconds, accent } = p
  const glass = drag(progress, 0.04, 0.79)
  return (
    <>
      <Photo p={p} style={{ ...fill, filter: 'grayscale(.85) brightness(.65)' }} />
      <div style={{ ...fill, background: vignette }} />
      <div
        style={{
          ...square(60, 42, 63),
          transform: `translate(${(glass - 1) * 37}cqw,${9 * (1 - glass) + Math.sin(seconds) * 1.2}cqh)`,
        }}
      >
        <div
          style={{
            ...frame(87, 84, 49, 9),
            background: `linear-gradient(${dark},${color.silver},${dark})`,
            rotate: '44deg',
            transformOrigin: '0% 50%',
            borderRadius: '8cqmin',
            boxShadow: shadow,
          }}
        />
        <div
          style={{
            ...fill,
            ...circle,
            boxShadow: `0 0 0 .8cqmin ${dark},0 0 0 1.1cqmin ${light},${paperShadow}`,
            border: `1.6cqmin solid ${paper}`,
          }}
        >
          <Photo
            p={p}
            style={{
              ...fill,
              transform: `scale(${1.1 + glass * 0.46}) translateX(${(1 - glass) * 21}%)`,
            }}
          />
          <div
            style={{
              ...fill,
              background: `linear-gradient(130deg, ${light}8f, transparent 41%),${vignette}`,
            }}
          />
          <div style={{ ...fill, inset: '6%', ...circle, border: `.35cqmin dashed ${light}7a` }} />
        </div>
      </div>
      <Line
        p={p}
        x={34}
        y={79}
        width={57}
        size={10.5}
        style={{ textAlign: 'left', color: light, textShadow: `0 0 2cqmin ${dark}` }}
      />
      <Line
        p={p}
        sub
        x={32}
        y={91}
        width={54}
        size={4.8}
        style={{ background: paper, color: accent, paddingBlock: '.8cqmin', fontWeight: 750 }}
      />
    </>
  )
}

function Reel(p: Print) {
  const { progress, seconds, accent } = p
  const rolled = reveal(progress)
  return (
    <>
      <div
        style={{
          ...frame(-30, 18, 160, 65),
          background: p.overlay
            ? `linear-gradient(${dark} 15%, transparent 15% 85%, ${dark} 85%)`
            : dark,
          rotate: '-8deg',
          boxShadow: shadow,
          transform: `translateX(${(1 - rolled) * 64 - 2 * Math.sin(seconds * 0.53)}%)`,
        }}
      >
        {[4, 89].map((y) => (
          <div key={y} style={{ ...frame(0, y, 100, 7), background: stripHoles }} />
        ))}
        {[0, 1, 2].map((at) => (
          <Photo
            key={at}
            p={p}
            at={at}
            style={{ ...frame([34, 1, 67][at], 15, 32, 70), filter: 'sepia(.16) contrast(1.12)' }}
          />
        ))}
        <div
          style={{
            ...fill,
            background: `linear-gradient(105deg, transparent 46%,${red}99 62%,${yellow}61 65%,transparent 74%)`,
            opacity: 1 - 0.75 * rolled,
          }}
        />
      </div>
      <Line
        p={p}
        x={31}
        y={13}
        width={54}
        size={13}
        style={{
          color: paper,
          textAlign: 'left',
          fontFamily: 'serif',
          fontWeight: 650,
          rotate: '-6deg',
        }}
      />
      <Line
        p={p}
        sub
        x={69}
        y={87}
        width={54}
        size={5.1}
        style={{ color: accent, textAlign: 'right', fontWeight: 650, rotate: '-6deg' }}
      />
    </>
  )
}

function Slats(p: Print) {
  const { progress, accent, ink } = p
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => {
        const slide = reveal(progress, i * 0.065, 0.54 + i * 0.065)
        return (
          <div
            key={i}
            style={{
              ...frame(i * 12.5, 0, 12.54, 100),
              overflow: 'hidden',
              transform: `translateY(${(i % 2 ? 1 : -1) * (1 - slide) * 103}%)`,
            }}
          >
            <Photo
              p={p}
              style={{ ...frame(-100 * i, 0, 800, 100), filter: `saturate(${i % 2 ? 0.25 : 1.6})` }}
            />
            <div
              style={{
                ...fill,
                background: `linear-gradient(to right,transparent,${dark}64)`,
                borderRight: `.35cqmin solid ${ink}`,
              }}
            />
          </div>
        )
      })}
      <Line
        p={p}
        x={50}
        y={50}
        width={88}
        size={19}
        style={{
          fontStyle: 'italic',
          color: light,
          textShadow: `.75cqmin .85cqmin ${dark},0 0 4cqmin ${dark}`,
        }}
      />
      <Line
        p={p}
        sub
        x={50}
        y={70}
        width={58}
        size={6}
        style={{ color: p.base, background: accent, paddingBlock: '.85cqmin', fontWeight: 780 }}
      />
    </>
  )
}

function Transit(p: Print) {
  const { progress, glow, accent } = p
  const blind = drag(progress, 0.07, 0.88)
  return (
    <>
      {!p.overlay && (
        <div
          style={{ ...fill, background: `radial-gradient(ellipse at 70% 20%, ${glow},${dark})` }}
        />
      )}
      <div
        style={{
          ...frame(52, 7, 40, 86),
          borderRadius: '38% / 25%',
          border: `2cqmin solid ${dark}`,
          overflow: 'hidden',
          boxShadow: `0 0 0 .6cqmin ${light}50, 0 2cqmin 0 3cqmin ${dark}bf, 0 0 8cqmin 1.8cqmin ${glow}`,
        }}
      >
        <Photo p={p} style={fill} />
        <div
          style={{
            ...fill,
            background: `linear-gradient(140deg,${light}77,transparent 52%),${vignette}`,
            boxShadow: `inset 0 0 3cqmin ${dark}`,
          }}
        />
        <div
          style={{
            ...fill,
            background: `linear-gradient(${p.base},${glow})`,
            boxShadow: paperShadow,
            transform: `translateY(${-92 * blind}%)`,
            borderBottom: `.4cqmin solid ${light}80`,
          }}
        >
          <div style={{ ...frame(33, 96, 34, 1.5), borderRadius: '1cqmin', background: dark }} />
        </div>
      </div>
      <Line
        p={p}
        x={27}
        y={45}
        width={36}
        size={12}
        style={{ color: light, textAlign: 'left', fontWeight: 570 }}
      />
      <div
        style={{
          ...frame(9, 55, 16, 0.6),
          background: accent,
          transformOrigin: 'left',
          transform: `scaleX(${blind})`,
        }}
      />
      <Line
        p={p}
        sub
        x={27}
        y={62}
        width={36}
        size={4.7}
        style={{ color: accent, textAlign: 'left' }}
      />
    </>
  )
}

function Pins(p: Print) {
  const { progress, seconds, glow } = p
  return (
    <>
      <div style={{ ...fill, background: grid(glow, 5) }} />
      <div
        style={{
          ...frame(-1, -1, 102, 19),
          borderBottom: `.53cqmin solid ${dark}`,
          borderRadius: '50%',
        }}
      />
      {[1, 2, 0].map((at, i) => {
        const arrive = reveal(progress, 0.14 * i, 0.63 + 0.16 * i)
        return (
          <div
            key={at}
            style={{
              ...frame([4, 66, 33][i], i === 2 ? 18 : 16, 32, 50),
              background: p.overlay ? 'transparent' : light,
              border: p.overlay ? mat : undefined,
              boxShadow: paperShadow,
              transformOrigin: '50% 0%',
              transform: `translateY(${(arrive - 1) * 170}%) rotate(${[9, -8, -3][i] + 33 * (1 - arrive) + Math.sin(seconds * 3 + i) * 2}deg)`,
            }}
          >
            <Photo p={p} at={at} style={frame(4, 6, 92, 78)} />
            <div
              style={{
                ...frame(46, -12, 8, 22),
                background: i === 1 ? stamp : color.ochre,
                boxShadow: paperShadow,
                rotate: '-4deg',
              }}
            />
          </div>
        )
      })}
      <Line
        p={p}
        x={50}
        y={80}
        width={84}
        size={10.5}
        style={{ fontFamily: 'serif', fontWeight: 670 }}
      />
      <Line p={p} sub x={50} y={91} width={83} size={4.7} style={{ color: p.accent }} />
    </>
  )
}

function Label(p: Print) {
  const { progress, seconds, base, accent } = p
  const angle = (1 - reveal(progress)) * 76 + Math.sin(seconds * 3.4) * 6 + 9
  return (
    <>
      <Photo p={p} style={fill} />
      <div style={{ ...fill, background: `linear-gradient(85deg,${dark}90,transparent 65%)` }} />
      <div
        style={{
          ...frame(11, 0, 53, 88),
          transformOrigin: '50% 0%',
          transform: `rotate(${angle}deg)`,
        }}
      >
        <div
          style={{
            ...frame(49.55, -30, 0.9, 63),
            background: dark,
            boxShadow: `.18cqmin 0 0 ${paper}`,
          }}
        />
        <div
          style={{
            ...frame(0, 21, 100, 79),
            background: base,
            clipPath: 'polygon(25% 0,75% 0,100% 21%,100% 100%,0 100%,0 21%)',
          }}
        />
        <div
          style={{
            ...square(50, 29, 5),
            ...circle,
            background: dark,
            border: `.7cqmin solid ${paper}`,
          }}
        />
        <Line p={p} x={50} y={51} width={89} wrapWidth={46} size={13} style={{ fontWeight: 960 }} />
        <Line
          p={p}
          sub
          x={50}
          y={69}
          width={86}
          wrapWidth={44}
          size={5.4}
          style={{ color: accent, fontWeight: 680 }}
        />
        <div
          style={{
            ...frame(17, 83, 66, 11),
            background: `repeating-linear-gradient(90deg, ${p.ink} 0 .55cqmin, transparent .55cqmin 1cqmin, ${p.ink} 1cqmin 2cqmin, transparent 2cqmin 2.35cqmin, ${p.ink} 2.35cqmin 2.55cqmin, transparent 2.55cqmin 3.4cqmin)`,
          }}
        />
      </div>
    </>
  )
}

function Triptych(p: Print) {
  const { progress, ink } = p
  return (
    <>
      {!p.overlay && <div style={{ ...fill, background: paper }} />}
      {[1, 0, 2].map((at, i) => {
        const rise = reveal(progress, 0.12 * i, 0.72 + 0.13 * i)
        return (
          <div
            key={at}
            style={{
              ...frame(6 + 30 * i, i === 1 ? 8 : 14, 28, i === 1 ? 61 : 49),
              boxShadow: paperShadow,
              border: p.overlay ? mat : `.5cqmin solid ${dark}`,
              background: p.overlay ? 'transparent' : light,
              transform: `translateY(${(1 - rise) * 187}%)`,
            }}
          >
            <Photo
              p={p}
              at={at}
              style={{ ...frame(5, 6, 90, 88), filter: at ? 'grayscale(.74)' : 'none' }}
            />
          </div>
        )
      })}
      <div
        style={{
          ...frame(6, 78, 88, 0.35),
          background: ink,
          transform: `scaleX(${reveal(progress, 0.48)})`,
        }}
      />
      <Line
        p={p}
        x={29}
        y={88}
        width={46}
        size={10}
        style={{ fontFamily: 'serif', textAlign: 'left', fontWeight: 570 }}
      />
      <Line
        p={p}
        sub
        x={74}
        y={89}
        width={39}
        size={4.4}
        style={{ fontFamily: 'serif', textAlign: 'right' }}
      />
    </>
  )
}

function Scan(p: Print) {
  const { progress, seconds, accent } = p
  const sweep = drag(progress, 0.03, 0.95)
  return (
    <>
      <Photo p={p} style={{ ...fill, filter: 'grayscale(1) invert(1) contrast(1.4)' }} />
      <div
        style={{
          ...fill,
          overflow: 'hidden',
          transform: `translateX(${(sweep * 0.78 - 1) * 100}%)`,
        }}
      >
        <Photo p={p} style={{ ...fill, transform: `translateX(${(1 - sweep * 0.78) * 100}%)` }} />
      </div>
      <div style={{ ...fill, background: grid(accent + '52', 9) }} />
      <div
        style={{
          ...frame(0, 0, 0.52, 100),
          background: light,
          boxShadow: `0 0 5cqmin 2cqmin ${accent}`,
          transform: `translateX(${78 * sweep + Math.sin(seconds) * 0.14}cqw)`,
        }}
      />
      {[0, 1].map((i) => (
        <div
          key={i}
          style={{
            ...square(58, 36, 29 - i * 10),
            border: `.28cqmin ${i ? 'dashed' : 'solid'} ${accent}`,
            ...circle,
            transform: `scale(${sweep}) rotate(${seconds * 30}deg)`,
          }}
        />
      ))}
      <Line
        p={p}
        x={29}
        y={69}
        width={51}
        size={11.5}
        style={{
          background: dark,
          color: accent,
          textAlign: 'left',
          fontFamily: 'monospace',
          padding: '1.7cqmin',
        }}
      />
      <Line
        p={p}
        sub
        x={24}
        y={85}
        width={41}
        size={4.8}
        style={{ background: accent, color: dark, fontWeight: 700, paddingBlock: '1cqmin' }}
      />
    </>
  )
}

function WindowLight(p: Print) {
  const { progress, ink } = p
  const opened = reveal(progress, 0, 0.85)
  return (
    <>
      {!p.overlay && (
        <div
          style={{
            ...fill,
            background: `linear-gradient(72deg,${color.kraft},${paper} 56%,${p.glow})`,
          }}
        />
      )}
      <div
        style={{
          ...frame(21, 8, 58, 65),
          background: p.overlay ? 'transparent' : paper,
          border: p.overlay ? mat : undefined,
          boxShadow: paperShadow,
          borderRadius: '50% 50% 0 0 / 40% 40% 0 0',
          overflow: 'hidden',
        }}
      >
        <Photo p={p} style={fill} />
        <div style={{ ...frame(0, 31, 100, 1.6), background: paper }} />
        <div style={{ ...frame(49, 0, 2, 100), background: paper }} />
        {[-1, 1].map((i) => (
          <div
            key={i}
            style={{
              ...frame(i < 0 ? 0 : 50, 0, 50, 100),
              background: `repeating-linear-gradient(${p.glow}, ${p.base} 4cqmin, ${ink}44 5cqmin)`,
              border: `1.7cqmin solid ${p.base}`,
              boxShadow: shadow,
              transformOrigin: i < 0 ? 'left' : 'right',
              transform: `perspective(70cqw) rotateY(${i * 79 * opened}deg)`,
            }}
          />
        ))}
      </div>
      <div style={{ ...frame(16, 72, 68, 2.4), background: light, boxShadow: shadow }} />
      <Line
        p={p}
        x={50}
        y={84}
        width={81}
        size={10.2}
        style={{ fontFamily: 'serif', fontWeight: 660 }}
      />
      <Line p={p} sub x={50} y={94} width={81} size={4.3} style={{ fontFamily: 'serif' }} />
    </>
  )
}

function Deck(p: Print) {
  const { progress, accent, seconds } = p
  const fan = reveal(progress, 0.08, 0.89)
  return (
    <>
      <div style={{ ...fill, background: grid(accent + '2c', 6) }} />
      {[1, 2, 0].map((at, i) => {
        const side = [-1, 1, 0][i]
        return (
          <div
            key={at}
            style={{
              ...frame(32, 11, 36, 55),
              background: p.overlay ? 'transparent' : light,
              border: p.overlay ? mat : undefined,
              borderRadius: '2.5cqmin',
              boxShadow: paperShadow,
              transformOrigin: 'center bottom',
              transform: `translate(${side * 18 * fan}cqw,${6 * Math.abs(side) - 77 * (1 - fan)}cqh) rotate(${side * 18 * fan + Math.sin(seconds * 1.6 + i) * 2}deg)`,
            }}
          >
            <Photo p={p} at={at} style={{ ...frame(4, 3, 92, 94), borderRadius: '1.6cqmin' }} />
            <div
              style={{
                ...square(14, 12, 4.5),
                background: i === 0 ? red : i === 1 ? yellow : blue,
                ...circle,
                border: `.45cqmin solid ${light}`,
              }}
            />
          </div>
        )
      })}
      <Line p={p} x={50} y={79} width={85} size={11.5} style={{ color: accent, fontWeight: 920 }} />
      <Line p={p} sub x={50} y={91} width={80} size={4.9} />
    </>
  )
}

function Menu(p: Print) {
  const { progress, ink, accent } = p
  const plate = reveal(progress)
  return (
    <>
      <div
        style={{
          ...fill,
          background: `repeating-linear-gradient(90deg,${red}28 0 4cqmin,transparent 4cqmin 8cqmin), repeating-linear-gradient(0deg,${red}28 0 4cqmin,transparent 4cqmin 8cqmin),${p.overlay ? 'transparent' : paper}`,
        }}
      />
      {[2, 1, 0].map((at) => {
        const [x, y, size] = [
          [66, 47, 77],
          [16, 10, 44],
          [19, 97, 48],
        ][at]
        return (
          <div
            key={at}
            style={{
              ...square(x, y, size),
              ...circle,
              background: p.overlay ? 'transparent' : light,
              border: p.overlay ? mat : `.5cqmin double ${ink}`,
              boxShadow: paperShadow,
              transform: `translateX(${(at ? -1 : 1) * (1 - plate) * 70}cqw) rotate(${(1 - plate) * 180}deg)`,
            }}
          >
            <Photo
              p={p}
              at={at}
              position={at === 1 ? '38% center' : 'center'}
              style={{ ...fill, inset: '6%', ...circle, boxShadow: `0 0 2cqmin ${dark}4f` }}
            />
          </div>
        )
      })}
      <div
        style={{
          ...frame(4, 34, 52, 34),
          background: paper,
          border: `.68cqmin double ${stamp}`,
          boxShadow: shadow,
          rotate: '-5deg',
        }}
      />
      <Line
        p={p}
        x={30}
        y={46}
        width={46}
        size={11.5}
        style={{ fontFamily: 'serif', rotate: '-5deg', color: stamp }}
      />
      <Line
        p={p}
        sub
        x={30}
        y={59}
        width={45}
        size={5.2}
        style={{ color: accent, rotate: '-5deg', fontWeight: 670 }}
      />
    </>
  )
}

function MapRoute(p: Print) {
  const { progress, ink } = p
  const points = [
    [12, 70],
    [29, 49],
    [42, 65],
    [62, 34],
    [80, 54],
  ]
  return (
    <>
      <div
        style={{
          ...fill,
          background: `${grid(ink + '33', 5)}, ${p.overlay ? 'transparent' : paper}`,
        }}
      />
      <Photo
        p={p}
        style={{
          ...fill,
          filter: 'grayscale(1) contrast(1.3)',
          mixBlendMode: 'multiply',
          opacity: 0.27,
        }}
      />
      {points.map(([x, y], i) => {
        const next = points[i + 1]
        const appear = drag(progress, 0.15 * i, 0.15 * i + 0.23)
        return (
          <div key={i} style={{ ...fill }}>
            {next && (
              <div
                style={{
                  ...frame(x, y, 0, 0),
                  height: '1.1cqmin',
                  width: `hypot(${next[0] - x}cqw,${next[1] - y}cqh)`,
                  background: `repeating-linear-gradient(90deg,${stamp} 0 2cqmin,transparent 2cqmin 3cqmin)`,
                  transformOrigin: 'left',
                  transform: `rotate(atan2(${next[1] - y}cqh,${next[0] - x}cqw)) scaleX(${appear})`,
                }}
              />
            )}
            <div
              style={{
                ...square(x, y, 4),
                ...circle,
                background: stamp,
                border: `.58cqmin solid ${paper}`,
                transform: `scale(${appear})`,
              }}
            />
          </div>
        )
      })}
      {[1, 2].map((at) => (
        <div
          key={at}
          style={{
            ...frame(at === 1 ? 19 : 67, at === 1 ? 21 : 53, 27, 35),
            background: p.overlay ? 'transparent' : paper,
            border: p.overlay ? mat : undefined,
            rotate: at === 1 ? '-8deg' : '7deg',
            boxShadow: paperShadow,
            opacity: reveal(progress, at === 1 ? 0.12 : 0.54),
          }}
        >
          <Photo p={p} at={at} style={frame(4, 6, 92, 88)} />
          <div style={{ ...square(50, 4, 3.2), ...circle, background: red, boxShadow: shadow }} />
        </div>
      ))}
      <Line
        p={p}
        x={69}
        y={15}
        width={49}
        size={10.6}
        style={{ fontFamily: 'serif', color: color.pine, fontWeight: 800 }}
      />
      <Line
        p={p}
        sub
        x={31}
        y={85}
        width={48}
        size={5}
        style={{ background: stamp, color: light, paddingBlock: '1cqmin', rotate: '-3deg' }}
      />
    </>
  )
}

function Rush(p: Print) {
  const { progress, seconds, accent } = p
  return (
    <>
      <div style={{ ...frame(-20, -27, 149, 151), rotate: '17deg' }}>
        {[1, 0, 2].map((at, i) => {
          const slide = reveal(progress, i * 0.08, 0.72 + i * 0.11)
          return (
            <div
              key={i}
              style={{
                ...frame([0, 30, 68][i], 0, i === 1 ? 36 : 30, 100),
                overflow: 'hidden',
                transform: `translateY(${(i === 1 ? 1 : -1) * (1 - slide) * 84}%)`,
              }}
            >
              <Photo
                p={p}
                at={at}
                style={{
                  ...frame(-47, -8, 195, 116),
                  rotate: '-17deg',
                  filter: at ? 'grayscale(1) contrast(1.3)' : 'saturate(1.2)',
                }}
              />
              {at !== 0 && (
                <div
                  style={{
                    ...fill,
                    background: i === 0 ? p.glow : accent,
                    mixBlendMode: 'color',
                    opacity: p.overlay ? 0.27 : 1,
                  }}
                />
              )}
            </div>
          )
        })}
      </div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            ...frame(0, 57 + 4 * i, 55 - i * 9, 2),
            background: light,
            rotate: '-9deg',
            transform: `translateX(${(reveal(progress, 0.12) - 1) * 110 + 5 * Math.sin(i + seconds * 3)}%)`,
          }}
        />
      ))}
      <Line
        p={p}
        x={39}
        y={43}
        width={67}
        size={21}
        style={{
          color: light,
          fontWeight: 950,
          rotate: '-9deg',
          fontStyle: 'italic',
          textShadow: `1cqmin 1cqmin ${dark},.2cqmin .2cqmin 4cqmin ${dark}`,
        }}
      />
      <Line
        p={p}
        sub
        x={70}
        y={70}
        width={39}
        size={6}
        style={{
          background: yellow,
          color: dark,
          rotate: '-9deg',
          paddingBlock: '1.3cqmin',
          fontWeight: 770,
        }}
      />
    </>
  )
}

function Pool(p: Print) {
  const { progress, seconds, base } = p
  const reflected = reveal(progress, 0.12)
  return (
    <>
      <Photo p={p} style={frame(0, 0, 100, 58)} />
      <div style={{ ...frame(0, 58, 100, 43), overflow: 'hidden', opacity: reflected }}>
        <Photo
          p={p}
          style={{
            ...fill,
            transform: `scale(1.16,-1) translateX(${Math.sin(seconds) * 2}%)`,
            filter: 'blur(.32cqmin)',
          }}
        />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            style={{
              ...frame(-10, i * 17, 120, 0.42 + i * 0.1),
              background: `repeating-linear-gradient(86deg,transparent 0 3cqmin,${light}61 5cqmin,transparent 9cqmin 12cqmin)`,
              transform: `translateX(${Math.sin(seconds * 1.8 - i) * 8}%)`,
            }}
          />
        ))}
        <div style={{ ...fill, background: `linear-gradient(transparent, ${base}eb)` }} />
      </div>
      <div
        style={{
          ...square(74, 31, 27),
          background: `linear-gradient(${paper}, ${yellow}70)`,
          ...circle,
          mixBlendMode: 'screen',
          transform: `translateY(${(1 - reflected) * 82}%)`,
        }}
      />
      <div style={{ ...fill, background: `linear-gradient(90deg,${dark}88, transparent 74%)` }} />
      <Line
        p={p}
        x={35}
        y={42}
        width={57}
        size={12}
        style={{ textAlign: 'left', fontFamily: 'serif', fontWeight: 560, color: light }}
      />
      <Line
        p={p}
        sub
        x={41}
        y={68}
        width={69}
        size={5}
        style={{ textAlign: 'left', color: paper, fontFamily: 'serif' }}
      />
    </>
  )
}

function Shutter(p: Print) {
  const { progress, seconds, accent } = p
  const open = reveal(progress, 0.09, 0.94)
  return (
    <>
      <Photo p={p} style={fill} />
      <div style={{ ...fill, background: vignette }} />
      <div
        style={{
          ...square(50, 50, 104),
          transform: `scale(${0.23 + 0.77 * open}) rotate(${(1 - open) * 70 + seconds * 3}deg)`,
        }}
      >
        <div style={{ ...fill, ...circle, boxShadow: `0 0 0 130cqmin ${dark}` }} />
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} style={{ ...fill, rotate: i * 36 + 'deg' }}>
            <div
              style={{
                ...frame(-10, -12, 69, 31),
                clipPath: 'polygon(0 0,100% 0,100% 100%,40% 100%)',
                background: `linear-gradient(170deg,${dark} 57%, ${p.glow} 126%)`,
                borderBottom: `.32cqmin solid ${paper}80`,
              }}
            />
          </div>
        ))}
        <div style={{ ...fill, inset: '7%', ...circle, border: `.68cqmin dashed ${accent}8a` }} />
        <div style={{ ...fill, inset: '4%', ...circle, border: `.5cqmin solid ${paper}39` }} />
      </div>
      <div
        style={{
          ...frame(0, 57, 100, 43),
          background: `linear-gradient(transparent,${dark}dc 80%)`,
        }}
      />
      <Line p={p} x={50} y={78} width={80} size={11.4} style={{ color: light }} />
      <Line
        p={p}
        sub
        x={50}
        y={90}
        width={78}
        size={4.6}
        style={{ color: accent, fontFamily: 'monospace' }}
      />
    </>
  )
}

function Swatches(p: Print) {
  const { progress, ink } = p
  const swatches = [paper, color.kraft, color.clay, color.fern, color.denim]
  return (
    <>
      <Photo p={p} style={frame(0, 0, 100, 68)} />
      <div
        style={{
          ...frame(50, 7, 43, 55),
          background: `linear-gradient(95deg,${dark}5c,transparent)`,
          filter: 'blur(1cqmin)',
        }}
      />
      {swatches.map((background, i) => {
        const turn = reveal(progress, i * 0.09, 0.56 + i * 0.1)
        return (
          <div
            key={i}
            style={{
              ...frame(58, 6, 16, 54),
              background: light,
              boxShadow: paperShadow,
              transformOrigin: '50% 88%',
              transform: `rotate(${(i - 2) * 27 * turn}deg) translateY(${(1 - turn) * -145}%)`,
            }}
          >
            <div style={{ ...frame(9, 4, 82, 69), background }} />
            <div style={{ ...square(50, 88, 2.5), ...circle, background: ink }} />
          </div>
        )
      })}
      <div style={{ ...frame(5, 78, 14, 12), border: `.5cqmin solid ${ink}` }}>
        <Photo p={p} at={1} style={fill} />
      </div>
      <Line
        p={p}
        x={58}
        y={79}
        width={68}
        size={10.3}
        style={{ textAlign: 'left', fontFamily: 'serif', fontWeight: 690 }}
      />
      <Line
        p={p}
        sub
        x={58}
        y={91}
        width={68}
        size={4.6}
        style={{ textAlign: 'left', color: p.accent }}
      />
    </>
  )
}

function Mosaic(p: Print) {
  const { progress, ink, accent, base } = p
  const order = [7, 3, 0, 4, 8, 2, 1, 6, 5]
  return (
    <>
      {order.map((i, n) => {
        const x = i % 3,
          y = Math.floor(i / 3)
        const arrive = reveal(progress, n * 0.058, 0.5 + n * 0.058)
        return (
          <div
            key={i}
            style={{
              ...frame(1.5 + x * 32.5, 2 + y * 32.5, 32, 31.5),
              overflow: 'hidden',
              background: p.overlay ? 'transparent' : accent,
              border: p.overlay ? '0.6cqmin solid ' + base : undefined,
              transform: `translate(${(y - 1) * (1 - arrive) * 240}%,${(x - 1) * (1 - arrive) * 242}%) rotate(${(1 - arrive) * -79}deg)`,
            }}
          >
            <Photo
              p={p}
              style={{
                ...frame(-x * 100, -y * 100, 300, 300),
                filter: i % 4 === 0 ? 'grayscale(1)' : 'none',
              }}
            />
            {i % 2 === 0 && (
              <div
                style={{
                  ...fill,
                  background: i === 4 ? ink : base,
                  opacity: 0.46,
                  mixBlendMode: 'multiply',
                }}
              />
            )}
          </div>
        )
      })}
      <Line
        p={p}
        x={50}
        y={48}
        width={71}
        size={12.4}
        style={{ fontWeight: 930, color: ink, background: base, paddingBlock: '1.6cqmin' }}
      />
      <Line
        p={p}
        sub
        x={50}
        y={62}
        width={57}
        size={5}
        style={{ color: base, background: accent, fontWeight: 650, paddingBlock: '.8cqmin' }}
      />
    </>
  )
}

function Projector(p: Print) {
  const { progress, seconds, accent } = p
  const leader = drag(progress, 0.05, 0.72)
  return (
    <>
      {!p.overlay && <div style={{ ...fill, background: dark }} />}
      <div
        style={{
          ...frame(6, 6, 88, 88),
          boxShadow: p.overlay ? `0 0 0 90cqmin ${dark}` : undefined,
          overflow: 'hidden',
          borderRadius: '7cqmin',
          filter: `brightness(${0.91 + 0.05 * Math.sin(seconds * 18)})`,
        }}
      >
        <Photo p={p} style={{ ...fill, filter: 'sepia(.58) contrast(1.35)' }} />
        <div style={{ ...fill, background: vignette }} />
        {Array.from({ length: 8 }, (_, i) => (
          <div
            key={i}
            style={{
              ...frame(i * 13, 0, i % 2 ? 0.17 : 0.04, 100),
              background: paper,
              opacity: 0.16 + 0.12 * Math.cos(i * 3 + seconds * 31),
              transform: `translateX(${Math.sin(seconds * 17 + i) * 0.5}cqw)`,
            }}
          />
        ))}
        <div
          style={{
            ...fill,
            opacity: 1 - leader,
            background: `conic-gradient(from ${leader * 359}deg,${dark}aa 15%,${paper}90 16% 100%)`,
          }}
        />
      </div>
      {[-1, 1].map((i) => (
        <div
          key={i}
          style={{
            ...square(50, 45, 56 + 3 * i),
            border: `.36cqmin solid ${paper}8c`,
            ...circle,
            opacity: 1 - 0.65 * leader,
          }}
        />
      ))}
      <div
        style={{
          ...square(50, 45, 50),
          fontFamily: 'serif',
          fontWeight: 500,
          color: dark,
          fontSize: '43cqmin',
          opacity: 1 - leader,
        }}
      >
        {3 - Math.floor(leader * 2.99)}
      </div>
      <div
        style={{
          ...fill,
          opacity: reveal(progress, 0.48),
          textShadow: `0 .6cqmin 2.4cqmin ${dark}`,
        }}
      >
        <Line
          p={p}
          x={50}
          y={43}
          width={75}
          size={15}
          style={{ color: paper, fontFamily: 'serif', fontWeight: 700 }}
        />
        <Line
          p={p}
          sub
          x={50}
          y={61}
          width={71}
          size={5.6}
          style={{ color: accent, fontWeight: 700 }}
        />
      </div>
      {[1, 96].map((x) => (
        <div
          key={x}
          style={{
            ...frame(x, 0, 3, 100),
            background: `radial-gradient(ellipse 65% 39%, ${paper} 62%,transparent 68%) 0 0 / 100% 9cqmin`,
            transform: `translateY(${(leader - 1) * 9}cqmin)`,
          }}
        />
      ))}
    </>
  )
}

function Ticket(p: Print) {
  const { progress, base, ink, accent } = p
  const pull = reveal(progress, 0.37, 0.98)
  return (
    <>
      <Photo
        p={p}
        at={1}
        style={{ ...fill, filter: 'grayscale(1) contrast(1.3) brightness(.45)' }}
      />
      <div
        style={{
          ...frame(5, 16, 90, 68),
          rotate: '-6deg',
          transform: `translateX(${(1 - reveal(progress, 0, 0.54)) * -140}%)`,
        }}
      >
        <div
          style={{
            ...frame(0, 0, 74, 100),
            background: p.overlay ? `linear-gradient(transparent 50%,${base} 50%)` : base,
            border: p.overlay ? '1cqmin solid ' + base : undefined,
            boxShadow: paperShadow,
            overflow: 'hidden',
          }}
        >
          <Photo p={p} style={frame(0, 0, 100, 51)} />
          <div
            style={{
              ...frame(0, 48, 100, 4),
              background: `repeating-linear-gradient(-40deg,${accent} 0 1cqmin,${base} 1cqmin 2cqmin)`,
            }}
          />
          <div style={{ ...frame(98, 0, 4, 100), background: perforations }} />
        </div>
        <Line p={p} x={37} y={66} width={65} wrapWidth={56} size={11} style={{ fontWeight: 940 }} />
        <Line
          p={p}
          sub
          x={37}
          y={87}
          width={65}
          wrapWidth={56}
          size={5}
          style={{ color: accent, fontWeight: 640 }}
        />
        <div
          style={{
            ...frame(74, 0, 21, 100),
            background: base,
            overflow: 'hidden',
            boxShadow: shadow,
            transform: `translate(${pull * 29}%,${pull * 9}%) rotate(${pull * 13}deg)`,
          }}
        >
          <div style={{ ...frame(-7, 0, 14, 100), background: perforations }} />
          <div
            style={{
              ...frame(19, 8, 71, 59),
              background: `repeating-linear-gradient(${ink} 0 .6cqmin, transparent .6cqmin 1.36cqmin,${ink} 1.36cqmin 2.8cqmin,transparent 2.8cqmin 3.1cqmin)`,
            }}
          />
          <div
            style={{
              ...square(54, 83, 12),
              ...circle,
              border: `1cqmin double ${accent}`,
              opacity: pull,
            }}
          />
        </div>
      </div>
    </>
  )
}

function Post(p: Print) {
  const { progress, ink } = p
  const mail = reveal(progress, 0, 0.74)
  const seal = reveal(progress, 0.56, 1)
  return (
    <>
      {!p.overlay && <div style={{ ...fill, background: color.kraft }} />}
      <div
        style={{
          ...frame(6, 10, 88, 80),
          background: p.overlay
            ? 'transparent'
            : `repeating-linear-gradient(125deg,${stamp} 0 3cqmin, ${paper} 3cqmin 5cqmin,${blue} 5cqmin 8cqmin,${paper} 8cqmin 10cqmin)`,
          boxShadow: paperShadow,
          transform: `translateY(${(1 - mail) * 140}%) rotate(${10 - 14 * mail}deg)`,
        }}
      >
        <div
          style={{
            ...fill,
            inset: '1.6cqmin',
            background: p.overlay ? `linear-gradient(90deg,transparent 53%,${paper} 53%)` : paper,
            border: p.overlay ? mat : undefined,
          }}
        />
        <Photo p={p} style={{ ...frame(4, 7, 48, 86), filter: 'sepia(.23)' }} />
        <div style={{ ...frame(55, 10, 0.2, 80), background: ink + '80' }} />
        {[74, 85].map((y) => (
          <div key={y} style={{ ...frame(59, y, 34, 0.38), background: ink + '72' }} />
        ))}
        <div style={{ ...frame(77, 9, 16, 25), border: `.65cqmin dashed ${color.kraft}` }}>
          <Photo p={p} at={1} style={{ ...fill, inset: '1cqmin' }} />
        </div>
        <div
          style={{
            ...square(76, 26, 21),
            ...circle,
            border: `1cqmin double ${stamp}`,
            opacity: 0.85 * seal,
            transform: `scale(${3 - 2 * seal})`,
          }}
        >
          <div style={{ ...fill, inset: '18%', ...circle, border: `.4cqmin dotted ${stamp}` }} />
        </div>
        <div
          style={{
            ...frame(61, 24, 26, 7),
            borderBlock: `.35cqmin solid ${stamp}`,
            rotate: '-11deg',
            opacity: seal,
          }}
        />
      </div>
      <Line
        p={p}
        x={73}
        y={46}
        width={32}
        size={9.6}
        style={{ color: blue, rotate: '-4deg', fontFamily: 'serif', fontStyle: 'italic' }}
      />
      <Line
        p={p}
        sub
        x={74}
        y={60}
        width={31}
        size={4.4}
        style={{ fontFamily: 'serif', rotate: '-4deg' }}
      />
    </>
  )
}

const layouts: Record<keyof typeof collageLayouts, (p: Print) => ReactElement> = {
  photoTear: Tear,
  photoVinyl: Vinyl,
  photoContact: Contact,
  photoFold: Fold,
  photoLoupe: Loupe,
  photoReel: Reel,
  photoSlats: Slats,
  photoTransit: Transit,
  photoPins: Pins,
  photoLabel: Label,
  photoTriptych: Triptych,
  photoScan: Scan,
  photoWindow: WindowLight,
  photoDeck: Deck,
  photoMenu: Menu,
  photoMap: MapRoute,
  photoRush: Rush,
  photoPool: Pool,
  photoShutter: Shutter,
  photoSwatches: Swatches,
  photoMosaic: Mosaic,
  photoProjector: Projector,
  photoTicket: Ticket,
  photoPost: Post,
}

// Cut holes in the artwork for footage on the main track. Only the sample renders stills.
export function CollageArtwork(props: MotionArtworkProps) {
  const { scene } = props
  const Layout = layouts[scene.layout as keyof typeof layouts]
  const overlay = !scene.photo || scene.backdrop === 'shade' || scene.backdrop === 'clear'
  const colors = sceneColors({ ...scene, backdrop: 'solid' })
  return (
    <div
      style={{ ...fill, isolation: 'isolate', background: overlay ? 'transparent' : colors.base }}
    >
      <Layout {...props} {...colors} overlay={overlay} />
    </div>
  )
}
