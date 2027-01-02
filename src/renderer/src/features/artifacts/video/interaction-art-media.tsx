import {
  Add01Icon,
  ArrowLeftRightIcon,
  Camera01Icon,
  CheckmarkCircle02Icon,
  ColorPickerIcon,
  CropIcon,
  FavouriteIcon,
  Image01Icon,
  MinusSignIcon,
  PauseIcon,
  PlayIcon,
  ShoppingBag01Icon,
  Wifi01Icon,
} from '@hugeicons/core-free-icons'
import { VIDEO_PALETTE as paint } from '@shared/video'
import { stillSwatches } from '@shared/video/interaction-layouts'
import { sceneColors, type ScenePhoto } from '@shared/video/scenes'
import { Still } from './film-still'
import { drag, fill, frame, shadow, square } from './artwork-frame'
import { Icon, Label, Pointer } from './interaction-art-parts'
import { reveal, type MotionArtworkProps } from './scene-motion'

export function Checkout({ scene, progress, seconds }: MotionArtworkProps) {
  const { base, accent, ink } = sceneColors(scene)
  const approach = drag(progress, 0.05, 0.53)
  const add = reveal(progress, 0.54, 0.94)
  const pop = Math.sin(add * Math.PI)
  return (
    <div style={{ ...fill, background: base }}>
      <div style={{ ...frame(6, 5, 88, 51), overflow: 'hidden', borderRadius: '5cqmin' }}>
        {scene.photo ? (
          <Still photo={scene.photo} progress={progress} seconds={seconds} />
        ) : (
          <div
            style={{ ...square(50, 50, 35), color: accent, transform: `scale(${1 + 0.1 * pop})` }}
          >
            <Icon icon={ShoppingBag01Icon} size={30} />
          </div>
        )}
      </div>
      <div
        style={{
          ...square(82, 17, 12),
          background: paint.light,
          borderRadius: '50%',
          boxShadow: shadow,
          transform: `scale(${1 + 0.18 * pop})`,
        }}
      >
        <Icon icon={ShoppingBag01Icon} size={6.5} />
        <div
          style={{
            ...square(90, 6, 5.5),
            borderRadius: '50%',
            background: accent,
            color: paint.light,
            fontSize: '3.5cqmin',
            fontWeight: 750,
          }}
        >
          {add > 0 ? 2 : 1}
        </div>
      </div>
      <Label
        x={8}
        y={65}
        width={84}
        size={9.5}
        text={scene.title}
        weight={650}
        style={{ textAlign: 'left', fontFamily: 'serif' }}
      />
      <Label
        x={8}
        y={76}
        width={84}
        size={4.7}
        weight={500}
        text={scene.subtitle}
        style={{ textAlign: 'left' }}
      />
      <div
        style={{
          ...frame(8, 82, 50, 14),
          borderRadius: '10cqmin',
          background: paint.light,
          border: `0.24cqmin solid ${ink}4f`,
        }}
      />
      <div style={square(17, 89, 7)}>
        <Icon icon={MinusSignIcon} size={6} />
      </div>
      <div
        style={{
          ...square(33, 89, 7),
          fontSize: '6.5cqmin',
          fontWeight: 740,
          transform: `scale(${1 + pop * 0.4})`,
        }}
      >
        {add > 0 ? 2 : 1}
      </div>
      <div
        style={{
          ...square(49, 89, 11),
          background: accent,
          color: paint.light,
          borderRadius: '50%',
          transform: `scale(${1 - pop * 0.18})`,
        }}
      >
        <Icon icon={Add01Icon} size={7} />
      </div>
      <Pointer
        x={50}
        y={90}
        size={9}
        style={{
          transform: `translate(${(1 - approach) * 31}cqw,${(approach - 1) * 27}cqh) scale(${1 - pop * 0.25})`,
        }}
      />
    </div>
  )
}

export function Mixer({ scene, progress, seconds }: MotionArtworkProps) {
  const { base, accent, ink, glow } = sceneColors(scene)
  const adjust = drag(progress, 0.16, 0.95)
  return (
    <div style={{ ...fill, background: base }}>
      <div
        style={{ ...frame(5, 9, 48, 29), display: 'flex', alignItems: 'center', gap: '0.44cqmin' }}
      >
        {Array.from({ length: 35 }, (_, i) => {
          const wave = 0.53 + 0.42 * Math.sin(i * 4 + seconds * 4) * Math.cos(i + seconds * 2)
          return (
            <div
              key={i}
              style={{
                flex: 1,
                height: '100%',
                borderRadius: '1cqmin',
                background: i < 35 * adjust ? accent : glow,
                transform: `scaleY(${wave})`,
              }}
            />
          )
        })}
      </div>
      <Label
        text={scene.title}
        x={5}
        width={48}
        y={54}
        size={13}
        weight={910}
        style={{ textAlign: 'left', fontStyle: 'italic' }}
      />
      <Label
        text={scene.subtitle}
        x={5}
        width={48}
        y={69}
        size={5.2}
        weight={530}
        style={{ color: accent, textAlign: 'left' }}
      />
      <div
        style={{
          ...frame(5, 80, 48, 9),
          borderRadius: '1.5cqmin',
          background: glow,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            ...fill,
            background: `linear-gradient(90deg,${paint.mint},${paint.gold},${paint.orange})`,
            transformOrigin: 'left',
            transform: `scaleX(${0.31 + adjust * 0.52 + Math.sin(seconds * 12) * 0.09})`,
          }}
        />
        <div
          style={{
            ...fill,
            background: `repeating-linear-gradient(90deg,transparent 0 2cqmin,${base} 2cqmin 2.6cqmin)`,
          }}
        />
      </div>
      {[68, 85].map((x, i) => (
        <div
          key={i}
          style={{
            ...frame(x - 6, 9, 12, 80),
            borderRadius: '3cqmin',
            background: paint.dark,
            boxShadow: shadow,
          }}
        >
          <div
            style={{
              ...frame(14, 7, 72, 86),
              background: `repeating-linear-gradient(transparent 0 4cqmin,${ink}77 4cqmin 4.3cqmin)`,
            }}
          />
          <div style={{ ...frame(41, 7, 18, 86), background: paint.dark }} />
          <div
            style={{
              ...frame(-5, 74, 110, 13),
              background: i === 0 ? accent : ink,
              borderRadius: '1.4cqmin',
              boxShadow: shadow,
              transform: `translateY(${i === 0 ? -48 * adjust : -21 * reveal(progress)}cqh)`,
            }}
          >
            <div style={{ ...frame(6, 47, 88, 6), background: base }} />
          </div>
        </div>
      ))}
      <Pointer x={69} y={74} size={11} style={{ transform: `translateY(${-48 * adjust}cqh)` }} />
    </div>
  )
}

export function Camera({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent } = sceneColors(scene)
  const aim = drag(progress, 0.04, 0.53)
  const lock = reveal(progress, 0.45, 0.71)
  const shutter = drag(progress, 0.75, 0.96)
  return (
    <div style={{ ...fill, color: paint.light }}>
      {scene.photo && <Still photo={scene.photo} progress={progress} seconds={seconds} />}
      <div
        style={{
          ...fill,
          background: `linear-gradient(${paint.dark}c7,${paint.dark}8a 27%,transparent 44%,transparent 60%,${paint.dark}a6)`,
        }}
      />
      <Label
        text={scene.title}
        x={6}
        y={12}
        width={88}
        size={11}
        style={{ textShadow: `0 0.5cqmin 2cqmin ${paint.dark}` }}
      />
      <Label
        text={scene.subtitle}
        x={8}
        y={24}
        width={84}
        size={5.7}
        weight={550}
        style={{ textShadow: `0 0.5cqmin 1cqmin ${paint.dark}` }}
      />
      <div
        style={{
          ...square(50, 53, 29),
          border: `0.52cqmin solid ${lock > 0.5 ? accent : paint.light}`,
          transform: `translateX(${(1 - aim) * 25}cqw) scale(${1.3 - lock * 0.42})`,
          boxShadow: `0 0 1cqmin ${paint.dark}55`,
        }}
      >
        <div style={{ ...frame(38, 49, 24, 2), background: accent }} />
        <div style={{ ...frame(49, 38, 2, 24), background: accent }} />
      </div>
      <div
        style={{
          ...square(50, 86, 16),
          border: `0.6cqmin solid ${paint.light}`,
          borderRadius: '50%',
        }}
      >
        <div
          style={{
            ...square(50, 50, 13.5),
            borderRadius: '50%',
            background: paint.light,
            transform: `scale(${1 - 0.23 * Math.sin(shutter * Math.PI)})`,
          }}
        />
      </div>
      <div style={{ ...square(80, 86, 11), background: paint.shade, borderRadius: '50%' }}>
        <Icon icon={Camera01Icon} size={6.1} />
      </div>
      <div
        style={{
          ...square(20, 86, 11),
          border: `0.3cqmin solid ${paint.light}`,
          borderRadius: '2cqmin',
          overflow: 'hidden',
          transform: `scale(${shutter})`,
        }}
      >
        {scene.photo ? (
          <Still photo={scene.photo} progress={progress} seconds={seconds} />
        ) : (
          <Icon icon={CheckmarkCircle02Icon} size={7} />
        )}
      </div>
      <div
        style={{ ...fill, background: paint.light, opacity: Math.sin(shutter * Math.PI) * 0.8 }}
      />
    </div>
  )
}

export function Timer({ scene, progress, seconds }: MotionArtworkProps) {
  const { base, accent, ink, glow } = sceneColors(scene)
  const start = drag(progress, 0.06, 0.34)
  const elapsed = Math.max(0, seconds - 0.4)
  const sweep = (0.84 * drag(progress, 0.21, 0.94) + elapsed * 0.03) % 1
  const hundredths = Math.floor(elapsed * 100)
  return (
    <div style={{ ...fill, background: paint.dark }}>
      <div
        style={{
          ...square(50, 50, 94),
          borderRadius: '50%',
          background: `radial-gradient(${base} 45%,transparent),repeating-conic-gradient(${glow} 0 1deg,transparent 1deg 6deg)`,
        }}
      >
        <div style={{ ...square(50, 50, 87), background: base, borderRadius: '50%' }} />
        <svg width="100%" height="100%" style={fill} viewBox="0 0 100 100" fill="none">
          <circle cx="50" cy="50" r="43" stroke={glow} strokeWidth="4" />
          <circle
            cx="50"
            cy="50"
            r="43"
            stroke={accent}
            strokeWidth="4"
            pathLength={1}
            strokeDasharray={1}
            strokeDashoffset={1 - sweep}
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
          />
        </svg>
        <div style={{ ...fill, transform: `rotate(${sweep * 360}deg)` }}>
          <div
            style={{
              ...square(50, 7, 3.5),
              background: ink,
              borderRadius: '50%',
              boxShadow: `0 0 3cqmin ${accent}`,
            }}
          />
        </div>
        <div
          style={{
            position: 'relative',
            fontSize: '14cqmin',
            whiteSpace: 'nowrap',
            fontWeight: 850,
            fontStyle: 'italic',
            letterSpacing: '-0.045em',
          }}
        >
          {String(Math.floor(hundredths / 100)).padStart(2, '0')}
          <span style={{ fontSize: '7cqmin', color: accent }}>
            .{String(hundredths % 100).padStart(2, '0')}
          </span>
        </div>
        <div
          style={{
            ...square(50, 25, 10),
            background: accent,
            color: base,
            borderRadius: '50%',
            transform: `scale(${1 - 0.25 * Math.sin(start * Math.PI)})`,
          }}
        >
          <Icon icon={start > 0.5 ? PauseIcon : PlayIcon} size={5.2} />
        </div>
      </div>
      <div style={{ ...square(50, 50, 94), containerType: 'size' }}>
        <Label
          text={scene.title}
          x={18}
          width={64}
          y={37}
          size={7}
          weight={800}
          style={{ color: accent, fontStyle: 'italic' }}
        />
        <Label text={scene.subtitle} x={18} width={64} y={66} size={5.1} weight={550} />
      </div>
    </div>
  )
}

const adjacent: Partial<Record<ScenePhoto, [ScenePhoto, ScenePhoto]>> = {
  brunch: ['coffee', 'dishes'],
  books: ['lamp', 'window'],
  linen: ['shirts', 'sketch'],
  river: ['canal', 'avenue'],
  avenue: ['towers', 'river'],
}

export function Slides({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent, ink } = sceneColors(scene)
  const { photo } = scene
  const overlay = scene.backdrop === 'shade' || scene.backdrop === 'clear'
  const pair = photo && adjacent[photo]
  const photos = pair ? [pair[0], photo, pair[1]] : [undefined, photo, undefined]
  const swipe = drag(progress, 0.05, 0.67)
  const like = reveal(progress, 0.68)
  return (
    <>
      {overlay && (
        <div
          style={{
            ...fill,
            background: `linear-gradient(${paint.dark}c9,transparent 30%, transparent 68%, ${paint.dark}e5)`,
          }}
        />
      )}
      <Label
        text={scene.title}
        x={6}
        y={11}
        width={88}
        size={11.5}
        weight={670}
        style={{ fontFamily: 'serif' }}
      />
      {!overlay &&
        photos.map((image, i) => {
          const offset = i - swipe
          return (
            <div
              key={i}
              style={{
                ...frame(17, 23, 66, 52),
                boxShadow: shadow,
                borderRadius: '4cqmin',
                overflow: 'hidden',
                transform: `translateX(${offset * 67}cqw) rotate(${offset * 7}deg) scale(${1 - 0.13 * Math.abs(offset)})`,
              }}
            >
              {image ? (
                <Still photo={image} seconds={seconds} progress={progress} />
              ) : (
                <div style={{ ...fill, background: accent, color: paint.light }}>
                  <div style={square(50, 50, 20)}>
                    <Icon icon={Image01Icon} size={17} />
                  </div>
                </div>
              )}
            </div>
          )
        })}
      <div
        style={{
          ...square(overlay ? 84 : 71, 68, 12),
          boxShadow: shadow,
          borderRadius: '50%',
          background: paint.light,
          color: overlay ? paint.dark : like > 0.01 ? accent : ink,
          transform: `scale(${1 + 0.22 * Math.sin(like * Math.PI)})`,
        }}
      >
        <Icon icon={FavouriteIcon} size={6.5} style={{ fill: like > 0.01 ? accent : undefined }} />
      </div>
      {[44, 50, 56].map((x, i) => (
        <div
          key={i}
          style={{
            ...square(x, 81, 1.6),
            borderRadius: '50%',
            background: i === Math.round(swipe) ? accent : ink + '68',
            boxShadow: overlay ? shadow : undefined,
          }}
        />
      ))}
      <Label
        text={scene.subtitle}
        x={8}
        y={90}
        width={84}
        size={5.5}
        weight={540}
        style={{ color: accent }}
      />
    </>
  )
}

export function Split({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent } = sceneColors(scene)
  const sweep = drag(progress, 0.06, 0.89)
  const x = 43 * sweep
  const { photo } = scene
  return (
    <>
      {photo ? (
        <>
          <div style={{ ...fill, filter: 'grayscale(100%)' }}>
            <Still photo={photo} progress={progress} seconds={seconds} />
          </div>
          <div style={{ ...fill, overflow: 'hidden', transform: `translateX(${x - 71}%)` }}>
            <div style={{ ...fill, transform: `translateX(${71 - x}%)` }}>
              <Still photo={photo} progress={progress} seconds={seconds} />
            </div>
          </div>
        </>
      ) : (
        <div
          style={{
            ...fill,
            transform: `translateX(${29 + x}%)`,
            background: paint.dark + '33',
            backdropFilter: 'grayscale(100%)',
          }}
        />
      )}
      <div
        style={{ ...fill, background: `linear-gradient(0deg,${paint.dark}ef,transparent 49%)` }}
      />
      <div style={{ ...fill, transform: `translateX(${x}cqw)` }}>
        <div
          style={{
            ...frame(29, 0, 0.28, 100),
            background: `linear-gradient(${paint.light} 56%,transparent 74%)`,
          }}
        />
        <div
          style={{
            ...square(29, 47, 12),
            borderRadius: '50%',
            background: accent,
            color: paint.dark,
            boxShadow: shadow,
          }}
        >
          <Icon icon={ArrowLeftRightIcon} size={7} />
        </div>
        <Pointer x={30} y={49} size={10} />
      </div>
      <Label
        text={scene.title}
        x={6}
        y={76}
        width={61}
        size={10}
        weight={740}
        style={{ textAlign: 'left', fontFamily: 'serif', color: paint.light }}
      />
      <Label
        text={scene.subtitle}
        x={6}
        y={89}
        width={61}
        size={5.6}
        weight={530}
        style={{ textAlign: 'left', color: paint.light }}
      />
    </>
  )
}

export function Bank({ scene, progress }: MotionArtworkProps) {
  const { glow, accent, ink } = sceneColors(scene)
  const fan = drag(progress, 0.07, 0.77)
  const choose = reveal(progress, 0.75)
  return (
    <div
      style={{
        ...fill,
        background: `radial-gradient(ellipse at 50% 15%,${glow},${paint.dark} 90%)`,
      }}
    >
      {[paint.gold, accent, ink].map((color, i) => (
        <div
          key={color}
          style={{
            ...frame(12, 31, 76, 43),
            boxShadow: shadow,
            overflow: 'hidden',
            borderRadius: '4.4cqmin',
            background: `linear-gradient(120deg,${color},${paint.light} 160%)`,
            transform: `translateY(${fan * (i - 1) * 12}cqh) rotate(${(i - 2) * fan * 8}deg)`,
          }}
        >
          <div
            style={{
              ...square(92, 13, 70),
              background: `repeating-radial-gradient(circle, transparent 0 2.2cqmin,${glow}38 2.2cqmin 2.52cqmin)`,
              borderRadius: '50%',
            }}
          />
          <div
            style={{
              ...frame(9, 13, 14, 18),
              borderRadius: '1.5cqmin',
              background: `linear-gradient(120deg,${paint.gold} 35%,${paint.light},${paint.gold})`,
              border: `0.2cqmin solid ${paint.dark}55`,
            }}
          >
            <div
              style={{ ...frame(28, 0, 44, 100), borderInline: `0.2cqmin solid ${paint.dark}55` }}
            />
            <div style={{ ...frame(0, 50, 100, 1), background: paint.dark + '55' }} />
          </div>
          <div style={{ ...square(88, 22, 7), color: paint.dark, transform: 'rotate(90deg)' }}>
            <Icon icon={Wifi01Icon} size={7} />
          </div>
        </div>
      ))}
      <div style={{ ...fill, color: paint.dark, transform: `translateY(${fan * 12}cqh)` }}>
        <Label
          text={scene.title}
          x={19}
          y={55}
          width={60}
          size={8.7}
          style={{ textAlign: 'left' }}
        />
        <Label
          text={scene.subtitle}
          x={19}
          y={65}
          width={60}
          size={4.6}
          weight={580}
          style={{ textAlign: 'left' }}
        />
      </div>
      <div
        style={{
          ...square(82, 81, 13),
          color: paint.dark,
          background: paint.mint,
          boxShadow: shadow,
          borderRadius: '50%',
          transform: `scale(${choose})`,
        }}
      >
        <Icon icon={CheckmarkCircle02Icon} size={9} />
      </div>
    </div>
  )
}

export function Files({ scene, progress, seconds }: MotionArtworkProps) {
  const { ink, glow } = sceneColors(scene)
  const open = drag(progress, 0.12, 0.7)
  const show = drag(progress, 0.29, 0.95)
  return (
    <>
      <div
        style={{
          ...frame(17, 35, 66, 52),
          borderRadius: '5cqmin',
          background: paint.gold,
          boxShadow: shadow,
          clipPath: 'polygon(0 0,33% 0,40% 14%,100% 14%,100% 100%,0 100%)',
        }}
      />
      <div
        style={{
          ...frame(22, 39, 57, 42),
          borderRadius: '2cqmin',
          background: glow,
          boxShadow: shadow,
          transform: `translate(${-6 * open}cqw,${-18 * open}cqh) rotate(${-13 * open}deg)`,
        }}
      />
      <div
        style={{
          ...frame(26, 39, 54, 44),
          borderRadius: '2cqmin',
          boxShadow: shadow,
          border: '1.8cqmin solid ' + paint.light,
          overflow: 'hidden',
          transform: `translateY(${-29 * show}cqh) rotate(${7 * show}deg)`,
        }}
      >
        {scene.photo ? (
          <Still photo={scene.photo} progress={progress} seconds={seconds} />
        ) : (
          <div style={{ ...fill, background: paint.light, color: paint.dark }}>
            <div style={square(50, 46, 24)}>
              <Icon icon={Image01Icon} size={20} />
            </div>
          </div>
        )}
      </div>
      <div
        style={{
          ...frame(15, 42, 70, 45),
          background: `linear-gradient(155deg,${paint.gold},${paint.orange})`,
          boxShadow: shadow,
          borderRadius: '4cqmin',
          transformOrigin: 'bottom',
          transform: `scaleY(${1 - 0.24 * open}) skewX(${-8 * open}deg)`,
        }}
      />
      <div style={{ ...fill, color: paint.dark, transform: `translateY(${(open - 1) * 8}cqh)` }}>
        <Label text={scene.title} x={22} y={65} width={57} size={9} />
        <Label text={scene.subtitle} x={22} y={76} width={57} size={5} weight={530} />
      </div>
      <Pointer
        x={76}
        y={78}
        edge={ink}
        size={11.5}
        style={{ transform: `translate(${(1 - open) * 17}cqw,${(1 - open) * 16}cqh)` }}
      />
    </>
  )
}

export function Crop({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent } = sceneColors(scene)
  const trim = drag(progress, 0.11, 0.85)
  const line = paint.light + 'a8'
  return (
    <>
      <div style={{ ...frame(0, 0, 100, 75), overflow: 'hidden' }}>
        {scene.photo && <Still photo={scene.photo} progress={progress} seconds={seconds} />}
      </div>
      <div
        style={{ ...fill, background: `linear-gradient(transparent 69%,${paint.dark}ba 90%)` }}
      />
      <div
        style={{
          ...frame(11, 8, 82, 62),
          outline: `0.4cqmin solid ${paint.light}`,
          boxShadow: `0 0 0 120cqmin ${scene.photo ? paint.shade : paint.dark + '40'}`,
          transformOrigin: 'top left',
          transform: `scale(${1 - 0.16 * trim},${1 - 0.12 * trim})`,
        }}
      >
        {[33, 67].map((t) => (
          <div key={t} style={{ ...frame(0, t, 100, 0.3), background: line }} />
        ))}
        {[33, 67].map((t) => (
          <div key={t} style={{ ...frame(t, 0, 0.3, 100), background: line }} />
        ))}
        {[0, 100].flatMap((x) =>
          [0, 100].map((y) => (
            <div key={x + '-' + y} style={{ ...square(x, y, 3), background: paint.light }} />
          )),
        )}
      </div>
      <Pointer
        x={93}
        y={70}
        size={11}
        style={{ transform: `translate(${-13.12 * trim}cqw,${-7.44 * trim}cqh)` }}
      />
      <div
        style={{
          ...square(13, 87, 12),
          borderRadius: '50%',
          background: accent,
          color: paint.dark,
        }}
      >
        <Icon icon={CropIcon} size={7} />
      </div>
      <Label text={scene.title} x={23} y={83} width={70} size={8} style={{ textAlign: 'left' }} />
      <Label
        text={scene.subtitle}
        x={23}
        y={93}
        width={70}
        size={4.7}
        weight={510}
        style={{ textAlign: 'left', color: accent }}
      />
    </>
  )
}

export function Radio({ scene, progress, seconds }: MotionArtworkProps) {
  const { accent, ink, base } = sceneColors(scene)
  const play = drag(progress, 0.09, 0.81)
  const track = 1 - Math.exp(-seconds / 3)
  return (
    <div style={{ ...fill, background: base }}>
      <div
        style={{
          ...square(50, 32, 48),
          background: `repeating-radial-gradient(circle,${paint.dark} 0 1.14cqmin,${paint.light}44 1.15cqmin 1.35cqmin),${paint.dark}`,
          borderRadius: '50%',
          boxShadow: shadow,
          transform: `translateX(${18 * play}cqmin) rotate(${seconds * 83}deg)`,
        }}
      >
        <div style={{ ...square(50, 50, 19), background: paint.orange, borderRadius: '50%' }}>
          <div style={{ ...square(50, 50, 3), background: paint.dark, borderRadius: '50%' }} />
          <div style={{ ...square(50, 26, 4), background: paint.dark, borderRadius: '50%' }} />
        </div>
      </div>
      <div
        style={{
          ...square(50, 32, 50),
          overflow: 'hidden',
          borderRadius: '1cqmin',
          boxShadow: shadow,
          transform: `translateX(${-17 * play}cqmin) rotate(${-4 * play}deg)`,
        }}
      >
        {scene.photo ? (
          <Still photo={scene.photo} progress={progress} seconds={seconds} />
        ) : (
          <div
            style={{
              ...fill,
              background: `repeating-linear-gradient(54deg,${accent} 0 6cqmin, ${base} 6cqmin 12cqmin)`,
            }}
          />
        )}
      </div>
      <Label text={scene.title} x={8} y={67} width={84} size={10.8} weight={900} />
      <Label text={scene.subtitle} x={9} y={78} width={82} size={5} weight={580} />
      <div style={{ ...square(14, 90, 11), background: accent, color: base, borderRadius: '50%' }}>
        <Icon icon={play > 0.3 ? PauseIcon : PlayIcon} size={6} />
      </div>
      <div style={{ ...frame(24, 89, 62, 1), background: ink + '50' }}>
        <div
          style={{
            ...fill,
            background: ink,
            transformOrigin: 'left',
            transform: `scaleX(${track})`,
          }}
        />
        <div
          style={{
            ...square(0, 50, 4.5),
            borderRadius: '50%',
            background: ink,
            transform: `translateX(${62 * track}cqw)`,
          }}
        />
      </div>
    </div>
  )
}

export function Switch({ scene, progress }: MotionArtworkProps) {
  const { base, accent, ink } = sceneColors(scene)
  const toggle = drag(progress, 0.32, 0.78)
  const settle = reveal(progress, 0.74)
  return (
    <div style={{ ...fill, background: base }}>
      <div
        style={{
          ...square(50, 50, 170),
          borderRadius: '50%',
          background: `radial-gradient(circle,${ink}39,transparent 67%)`,
          transform: `scale(${toggle})`,
        }}
      />
      <Label x={6} y={19} width={88} size={14} weight={900} text={scene.title} />
      <div
        style={{
          ...frame(12, 32, 76, 36),
          borderRadius: '45cqmin',
          background: paint.dark,
          boxShadow: shadow,
          overflow: 'hidden',
        }}
      >
        <div style={{ ...fill, background: accent, opacity: toggle }} />
        <div style={{ ...square(25, 50, 25), color: base, transform: `scale(${settle})` }}>
          <Icon icon={CheckmarkCircle02Icon} size={18} />
        </div>
        <div
          style={{
            ...square(25, 50, 30),
            borderRadius: '50%',
            background: paint.light,
            boxShadow: shadow,
            transform: `translateX(${38 * toggle}cqw)`,
          }}
        />
      </div>
      <Pointer
        x={31}
        y={56}
        size={15}
        style={{ transform: `translate(${38 * toggle + settle * 5}cqw,${9 * settle}cqh)` }}
      />
      <Label x={8} y={82} width={84} size={7} weight={570} text={scene.subtitle} />
    </div>
  )
}

export function Theme({ scene, progress, seconds }: MotionArtworkProps) {
  const { photo } = scene
  const { base, glow, accent, ink } = sceneColors(scene)
  const colors =
    photo === 'leaves' || photo === 'ridge' || photo === 'linen' || photo === 'lake'
      ? stillSwatches[photo]
      : [base, glow, accent, ink, paint.gold, paint.orange]
  const select = drag(progress, 0.05, 0.77)
  const chosen = Math.round(4 * (1 - select))
  const overlay = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  return (
    <>
      {overlay && (
        <div
          style={{ ...fill, background: `linear-gradient(transparent 52%,${paint.dark}d9 78%)` }}
        />
      )}
      <div style={{ ...frame(0, 0, 100, 53), overflow: 'hidden' }}>
        {photo && <Still photo={photo} progress={progress} seconds={seconds} />}
      </div>
      <div
        style={{
          ...square(24, overlay ? 46 : 32, 12),
          background: colors[chosen],
          border: `0.5cqmin solid ${paint.light}`,
          borderRadius: '50%',
          boxShadow: shadow,
          transform: `translate(${50 * (1 - select)}cqw,${-11 * Math.sin(select * Math.PI)}cqh)`,
        }}
      >
        <Icon icon={ColorPickerIcon} size={6} style={{ color: paint.light }} />
      </div>
      {colors.map((color, i) => (
        <div
          key={color}
          style={{
            ...frame(i * 14 + 8, overlay ? 58 : 47, 14, overlay ? 8 : 16),
            background: color,
            transform: `translateY(${-4 * Math.max(0, 1 - Math.abs(i - 4 * (1 - select)))}cqh)`,
            boxShadow: shadow,
          }}
        />
      ))}
      <Label
        text={scene.title}
        x={8}
        y={75}
        width={84}
        size={11}
        style={{ textAlign: 'left', fontFamily: 'serif' }}
      />
      <Label
        text={scene.subtitle}
        x={8}
        y={88}
        width={84}
        size={5.7}
        weight={520}
        style={{ textAlign: 'left' }}
      />
    </>
  )
}
