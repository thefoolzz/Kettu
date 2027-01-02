import './letter-artwork.css'
import type { CSSProperties } from 'react'
import { VIDEO_PALETTE as paint } from '@shared/video'
import type { letterLayouts } from '@shared/video/letter-layouts'
import { sceneColors } from '@shared/video/scenes'
import { Still } from './film-still'
import { reveal, typeSize, type MotionArtworkProps } from './scene-motion'

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Keep combining marks and emoji together on physical pieces such as flaps and tiles.
function pieces(text: string, limit = 14) {
  const letters = Array.from(glyphs.segment(text), (part) => part.segment)
  const count = Math.min(letters.length, limit)
  const span = letters.length / Math.max(1, count)
  return Array.from({ length: count }, (_, i) =>
    letters.slice(Math.round(i * span), Math.round((i + 1) * span)).join(''),
  )
}

function fit(text: string, cap: number, width: number, lines = 1): CSSProperties {
  const rows = Math.min(lines, Math.max(1, Math.ceil(text.length / 16)))
  return {
    fontSize: typeSize(text.replace(/[mw]/g, 'M'), cap, width, rows),
    maxWidth: width + 'cqw',
    whiteSpace: rows > 1 ? 'normal' : 'nowrap',
  }
}

function enter(progress: number, order: number) {
  return reveal(progress, order * 0.52, order * 0.52 + 0.48)
}

function Flaps({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const multiline = title.length > 14
  const blocks = pieces(title, multiline ? Math.ceil(title.length / 16) : 14)
  const width = multiline ? 78 : 74 / Math.max(1, blocks.length)
  const move = reveal(progress, 0.2)
  return (
    <>
      <div className="kv-flap-route">
        <i style={{ transform: 'translateX(' + ((seconds * 20) % 76) + 'cqw)' }} />
      </div>
      <div className="kv-flap-board">
        {blocks.map((block, i) => {
          const flip = enter(progress, i / blocks.length)
          return (
            <div key={i} className="kv-flap">
              <span
                style={{
                  ...fit(block, multiline ? 34 / blocks.length : 32, width),
                  transform: 'rotateX(' + (flip - 1) * 90 + 'deg)',
                }}
              >
                {block}
              </span>
            </div>
          )
        })}
      </div>
      <div
        className="kv-flap-info"
        style={{
          ...fit(scene.subtitle.toUpperCase(), 7, 78, 3),
          opacity: move,
          transform: 'translateY(' + (1 - move) * 70 + '%)',
        }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Tiles({ scene, progress, seconds }: MotionArtworkProps) {
  const tiles = pieces(scene.title.toUpperCase(), 4)
  return (
    <>
      <div className="kv-tile-print">
        {[0, 1, 2, 3].map((i) => {
          const text = tiles[i] ?? ''
          const placed = enter(progress, i / 4)
          const angle = (1 - placed) * (i % 2 ? 110 : -110) + Math.sin(seconds * 2 + i) * 3
          return (
            <div key={i}>
              <strong
                style={{
                  ...fit(text, 33, 35, 2),
                  transform: 'rotate(' + angle + 'deg) scale(' + (0.25 + placed * 0.75) + ')',
                }}
              >
                {text}
              </strong>
            </div>
          )
        })}
      </div>
      <div style={{ ...fit(scene.subtitle, 6, 82, 3), opacity: reveal(progress, 0.28) }}>
        {scene.subtitle}
      </div>
    </>
  )
}

function News({ scene, progress, seconds }: MotionArtworkProps) {
  const open = reveal(progress)
  const lines = Math.min(4, Math.max(1, Math.ceil(scene.title.length / 12)))
  return (
    <div
      className="kv-press-sheet"
      style={{
        transform:
          'perspective(170cqmin) rotateY(' +
          (1 - open) * -78 +
          'deg) rotate(' +
          (open * 7 - 10) +
          'deg)',
      }}
    >
      <strong
        style={{
          fontSize: typeSize(scene.title, Math.min(14, 27 / lines), 65, lines),
          maxWidth: '66cqw',
          letterSpacing: '-0.04em',
        }}
      >
        {scene.title}
      </strong>
      <div className="kv-press-image">
        {scene.photo && <Still photo={scene.photo} progress={progress} seconds={seconds} />}
      </div>
      <div style={{ ...fit(scene.subtitle, 6, 66, 3), opacity: reveal(progress, 0.18) }}>
        {scene.subtitle}
      </div>
    </div>
  )
}

function Wall({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const lane = title.length <= 4 ? 53 : 100
  return (
    <>
      {[-2, -1, 0, 1, 2].map((row) => {
        const direction = row % 2 ? 1 : -1
        const travel = seconds * (18 + 13 * Math.abs(row))
        const drift = row ? (((travel + lane / 2) % lane) - lane / 2) * direction : 0
        const slide = (1 - reveal(progress)) * direction * 96
        return (
          <div
            key={row}
            className="kv-type-lane"
            style={{
              transform: 'translateX(' + (slide + drift) + 'cqw)',
            }}
          >
            {(row ? [-1, 0, 1] : [0]).map((i) => (
              <span key={i} style={{ width: (row ? lane : 100) + 'cqw' }}>
                <b style={fit(title, title.length > 16 ? 5.3 : 22, row ? lane - 5 : 89, 3)}>
                  {title}
                </b>
              </span>
            ))}
          </div>
        )
      })}
      <div
        className="kv-lane-label"
        style={{ ...fit(scene.subtitle, 6.2, 72, 3), opacity: reveal(progress, 0.24) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Bounce({ scene, progress, seconds }: MotionArtworkProps) {
  const multiline = scene.title.length > 14
  const letters = pieces(scene.title, multiline ? 10 : 14)
  return (
    <>
      {[12, 5, 24, 6, 10, 18, 4, 8, 34, 6, 13].map((size, i) => {
        const lift = (i * 37 + seconds * (10 + i)) % 148
        return (
          <i
            className="kv-soda-bubble"
            key={i}
            style={{
              width: size + 'cqmin',
              left: ((i * 29) % 100) - size / 2 + '%',
              transform: 'translateY(' + -lift + 'cqh)',
            }}
          />
        )
      })}
      <div className="kv-soda-title" style={fit(scene.title, 31, 80, 4)}>
        {letters.map((letter, i) => {
          const amount = enter(progress, i / letters.length)
          const wave = Math.sin(seconds * 4 - i * 0.86) * (multiline ? 0.4 : 1)
          const height = 0.35 + 0.65 * amount + wave * 0.09
          return (
            <span
              key={i}
              style={{
                transform:
                  'translateY(' +
                  ((1 - amount) * 125 + wave * 9) +
                  '%) rotate(' +
                  wave * 5 +
                  'deg) scale(' +
                  (2 - height) +
                  ',' +
                  height +
                  ')',
              }}
            >
              {letter}
            </span>
          )
        })}
      </div>
      <div
        className="kv-soda-label"
        style={{ ...fit(scene.subtitle, 7.8, 72, 3), opacity: reveal(progress, 0.34) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Verse({ scene, progress, seconds }: MotionArtworkProps) {
  const rise = reveal(progress)
  const columns = Math.max(1, Math.ceil(scene.title.length / 16))
  return (
    <>
      <div className="kv-verse-landscape">
        {scene.photo && <Still photo={scene.photo} progress={progress} seconds={seconds} />}
      </div>
      <div className="kv-verse-sun" style={{ transform: 'translateY(' + (1 - rise) * 95 + '%)' }} />
      <div
        className="kv-verse-title"
        style={{
          fontSize: typeSize(scene.title, Math.min(17, 30 / columns), 49, columns).replace(
            'cqw',
            'cqh',
          ),
          transform: 'translateY(' + (rise - 1) * 35 + '%)',
          opacity: rise,
        }}
      >
        {scene.title}
      </div>
      <div
        className="kv-verse-ink"
        style={{ ...fit(scene.subtitle, 5.5, 68, 3), opacity: reveal(progress, 0.32) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Neon({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const lit = reveal(progress, 0.23)
  return (
    <div className="kv-neon-frame">
      <div className="kv-neon-word" style={fit(title, 24, 69, 3)}>
        {pieces(title).map((letter, i) => {
          const glow = enter(progress, (i % 5) / 5)
          const flicker = Math.sin(seconds * 20 + i) * (1 - glow)
          return (
            <span key={i} style={{ opacity: 0.15 + 0.85 * Math.max(glow, flicker) }}>
              {letter}
            </span>
          )
        })}
      </div>
      <div className="kv-neon-sign" style={{ ...fit(scene.subtitle, 7, 61, 3), opacity: lit }}>
        {scene.subtitle}
      </div>
    </div>
  )
}

function Paste({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const multiline = title.length > 14
  const scraps = pieces(title, 10)
  return (
    <>
      <div className="kv-scrap-photo">
        {scene.photo && <Still photo={scene.photo} progress={progress} seconds={seconds} />}
      </div>
      <div className="kv-scrap-letters" style={fit(title, 23, 72, 4)}>
        {scraps.map((letter, i) => {
          const drop = 1 - enter(progress, i / scraps.length)
          const angle = (i % 2 ? 8 : -6) + Math.sin(i * 1.5) * 5
          const height = Math.sin(i * 3.8) * (multiline ? 0.42 : 6)
          return (
            <b
              key={i}
              style={{
                transform:
                  'translateY(' +
                  (drop * (i % 2 ? 96 : -96) + height) +
                  'cqh) rotate(' +
                  angle * ((multiline ? 0.2 : 1) + drop * 6) +
                  'deg)',
              }}
            >
              {letter}
            </b>
          )
        })}
      </div>
      <div
        className="kv-scrap-caption"
        style={{ ...fit(scene.subtitle, 6, 72, 3), opacity: reveal(progress, 0.28) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Dialogue({ scene, progress }: MotionArtworkProps) {
  const call = reveal(progress, 0, 0.55)
  const response = reveal(progress, 0.38)
  const lines = Math.min(3, Math.max(1, Math.ceil(scene.title.length / 10)))
  return (
    <>
      <div className="kv-comic-panel" />
      <div
        className="kv-speech-bubble"
        style={{
          transform: 'rotate(-5deg) scale(' + call + ')',
        }}
      >
        <div
          style={{
            fontSize: typeSize(scene.title, Math.min(14, 24 / lines), 51, lines),
            maxWidth: '55cqw',
          }}
        >
          {scene.title}
        </div>
      </div>
      <div
        className="kv-speech-bubble kv-speech-answer"
        style={{
          transform: 'rotate(3deg) scale(' + response + ')',
        }}
      >
        <div style={fit(scene.subtitle, 8.8, 54, 3)}>{scene.subtitle}</div>
      </div>
    </>
  )
}

function Stub({ scene, progress }: MotionArtworkProps) {
  const issue = reveal(progress, 0, 0.78)
  const punch = reveal(progress, 0.5)
  return (
    <div
      className="kv-stub-paper"
      style={{
        transform: 'translateY(' + (issue - 1) * 130 + '%) rotate(' + (issue * 9 - 14) + 'deg)',
      }}
    >
      <div className="kv-stub-face">
        <div className="kv-stub-band" />
        <div style={fit(scene.title, 17, 51, 3)}>{scene.title}</div>
        <div className="kv-stub-seat" style={fit(scene.subtitle, 6.1, 52, 3)}>
          {scene.subtitle}
        </div>
      </div>
      <div className="kv-stub-tear">
        <div className="kv-stub-barcode" style={{ transform: 'scaleY(' + punch + ')' }} />
      </div>
    </div>
  )
}

function Echo({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const pulse = Math.sin(seconds * Math.PI * 1.6)
  return (
    <>
      <div
        className="kv-echo-waves"
        style={{ fontSize: typeSize(title, 24, 62, Math.max(1, Math.ceil(title.length / 18))) }}
      >
        {[5, 4, 3, 2, 1, 0].map((i) => {
          const wave = i ? (seconds * 1.2 + i) % 5 : 0
          const step = reveal(progress, i * 0.06)
          const width = (1 + wave * 0.22 + pulse * 0.012) * step
          return (
            <b
              key={i}
              style={{
                opacity: (1 - wave / 5) * step,
                transform: 'scale(' + width + ',' + (width + wave * 0.47) + ')',
              }}
            >
              {title}
            </b>
          )
        })}
      </div>
      <div
        className="kv-echo-line"
        style={{ ...fit(scene.subtitle, 6, 76, 3), opacity: reveal(progress, 0.25) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Stack({ scene, progress }: MotionArtworkProps) {
  return (
    <>
      <div className="kv-book-stack">
        {[5, 0, -5, -2, 6].map((offset, i) => {
          const landing = enter(progress, (4 - i) / 4)
          return (
            <div
              key={i}
              className="kv-book-spine"
              style={{
                transform:
                  'translate(' +
                  offset +
                  'cqw,' +
                  (landing - 1) * 85 +
                  'cqh) rotate(' +
                  (1 - landing) * offset +
                  'deg)',
                opacity: landing,
              }}
            >
              {i === 1 && <strong style={fit(scene.title, 17.5, 61, 3)}>{scene.title}</strong>}
              {i === 3 && <span style={fit(scene.subtitle, 5.7, 60, 3)}>{scene.subtitle}</span>}
            </div>
          )
        })}
      </div>
      <div className="kv-book-shelf" />
    </>
  )
}

function Typing({ scene, progress, seconds }: MotionArtworkProps) {
  const terminal = scene.layout === 'typeCursor'
  const letters = pieces(scene.title, 36)
  const head = Math.min(letters.length, Math.ceil(progress * letters.length * 1.28))
  const typed = reveal(progress, 0.57)
  return (
    <div className={terminal ? 'kv-tube' : 'kv-typed-page'}>
      <div
        className="kv-typed-title"
        style={fit(scene.title, terminal ? 15 : 16, terminal ? 65 : 69, 3)}
      >
        {letters.map((letter, index) => (
          <span key={index} style={{ opacity: index < head ? 1 : 0 }}>
            {letter}
            {terminal && index === head - 1 && (
              <b
                style={{
                  opacity: head < letters.length || Math.cos(seconds * 9) > -0.3 ? 1 : 0.15,
                }}
              />
            )}
          </span>
        ))}
        {!terminal && <i style={{ transform: 'scaleX(' + typed + ')' }} />}
      </div>
      <div
        style={{
          ...fit(scene.subtitle, 6.2, 69, 3),
          opacity: typed,
          transform: 'translateY(' + (1 - typed) * 90 + '%)',
        }}
      >
        {scene.subtitle}
      </div>
    </div>
  )
}

function Seal({ scene, progress }: MotionArtworkProps) {
  const hit = reveal(progress, 0, 0.58)
  const caption = reveal(progress, 0.34)
  return (
    <>
      <div className="kv-seal-paper" />
      <div
        className="kv-seal-imprint"
        style={{
          transform: 'rotate(-11deg) scale(' + (1 + (1 - hit) * 1.35) + ')',
          opacity: hit,
        }}
      >
        <div style={fit(scene.title.toUpperCase(), 23, 66, 4)}>{scene.title.toUpperCase()}</div>
      </div>
      <div
        className="kv-seal-note"
        style={{
          ...fit(scene.subtitle, 6, 68, 3),
          opacity: caption,
          transform: 'translateY(' + (1 - caption) * 5 + 'cqh)',
        }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Ring({ scene, progress, seconds }: MotionArtworkProps) {
  const letters = Array.from(glyphs.segment(scene.title.toUpperCase()), (part) => part.segment)
  const copies = Math.ceil(14 / (letters.length + 1))
  const words = Array.from({ length: copies }, () => [...letters, null]).flat()
  const turn = reveal(progress)
  return (
    <>
      <div
        className="kv-ring-wheel"
        style={{
          fontSize: 191 / words.length + 'cqmin',
          transform: 'rotate(' + (seconds * 11 + (turn - 1) * 110) + 'deg)',
        }}
      >
        {words.map((letter, index) => (
          <span
            key={index}
            style={{ transform: 'rotate(' + index * (360 / words.length) + 'deg)' }}
          >
            {letter ?? <i />}
          </span>
        ))}
      </div>
      <div className="kv-ring-heart" style={{ transform: 'scale(' + turn + ')' }}>
        <div style={{ fontSize: typeSize(scene.subtitle, 7, 37, 6).replace('cqw', 'cqmin') }}>
          {scene.subtitle}
        </div>
      </div>
    </>
  )
}

function Ribbon({ scene, progress, seconds }: MotionArtworkProps) {
  const silk = reveal(progress)
  const drift = Math.sin(seconds * 1.5) * 1.8
  return (
    <>
      <div className="kv-silk-pleats" style={{ transform: 'rotate(' + drift * 6 + 'deg)' }} />
      <div className="kv-silk-tie" style={{ transform: 'rotate(' + (drift - 3) + 'deg)' }}>
        {[-1, 1].map((side) => (
          <div
            key={side}
            className="kv-silk-tail"
            style={{
              transform: 'translateX(' + side * silk * 37 + 'cqw) scaleX(' + side + ')',
            }}
          />
        ))}
        <div className="kv-silk-ribbon" style={{ transform: 'scaleX(' + silk + ')' }}>
          <div style={fit(scene.title, 22, 64, 4)}>{scene.title}</div>
        </div>
      </div>
      <div
        className="kv-silk-name"
        style={{ ...fit(scene.subtitle, 6, 73, 3), opacity: reveal(progress, 0.3) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Trail({ scene, progress, seconds }: MotionArtworkProps) {
  const climb = reveal(progress)
  return (
    <>
      <div className="kv-trail-stairs">
        {[10, 17, 24, 28, 36, 45, 55, 72, 86].map((height, i) => {
          const step = enter(progress, i / 9)
          return (
            <i
              key={i}
              style={{
                height: height + '%',
                transform: 'scaleY(' + step + ')',
                opacity: 0.78 + Math.sin(seconds * 4 - i) * 0.22,
              }}
            />
          )
        })}
      </div>
      <div
        className="kv-trail-mile"
        style={{ transform: 'translateY(' + (1 - climb) * 34 + 'cqh)' }}
      >
        <strong style={fit(scene.title, 41, 72, 3)}>{scene.title}</strong>
        <div style={{ ...fit(scene.subtitle, 6.4, 48, 3), opacity: reveal(progress, 0.17) }}>
          {scene.subtitle}
        </div>
      </div>
    </>
  )
}

function Split({ scene, progress, seconds }: MotionArtworkProps) {
  const offset = (1 - reveal(progress)) * 105
  const zoom = 1 + Math.sin(seconds * 2) * 0.025
  const title = scene.title.toUpperCase()
  return (
    <>
      {[-1, 1].map((side) => (
        <div key={side} className="kv-divide-half">
          <strong
            style={{
              ...fit(title, 35, 83, 3),
              transform: 'translateY(' + side * offset + 'cqh) scale(' + zoom + ') skewX(-10deg)',
            }}
          >
            {title}
          </strong>
        </div>
      ))}
      <div
        className="kv-divide-label"
        style={{ ...fit(scene.subtitle, 6, 73, 3), opacity: reveal(progress, 0.3) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Shade({ scene, progress, seconds }: MotionArtworkProps) {
  const shift = scene.kind === 'endCard' ? 0 : 0.08 + Math.cos(seconds * 2.4) * 0.03
  const offset = (1 - reveal(progress)) * 0.96 + shift
  return (
    <>
      <div className="kv-plates" style={fit(scene.title, 36, 74, 3)}>
        {[-1, 1, 0].map((layer) => (
          <span
            key={layer}
            style={{
              transform:
                'translate(' + layer * offset + 'em,' + Math.abs(layer) * offset * 0.64 + 'em)',
            }}
          >
            {scene.title}
          </span>
        ))}
      </div>
      <div className="kv-plate-footer">
        <div className="kv-plate-proof" />
        <div style={{ ...fit(scene.subtitle, 5.7, 57, 3), opacity: reveal(progress, 0.35) }}>
          {scene.subtitle}
        </div>
      </div>
    </>
  )
}

function Swing({ scene, progress, seconds }: MotionArtworkProps) {
  const multiline = scene.title.length > 14
  const beads = multiline ? [scene.title] : pieces(scene.title)
  const size = 65 / Math.max(1, beads.length)
  const angle = Math.sin((seconds * Math.PI * 4) / 3) * (multiline ? 6 : 13)
  return (
    <>
      <div className="kv-cradle">
        {beads.map((bead, index) => {
          if (!bead.trim())
            return (
              <span key={index} style={{ width: '2.5cqmin' }}>
                {bead}
              </span>
            )
          const drop = enter(progress, index / beads.length)
          const swinging = angle > 0 ? index === 0 : index === beads.length - 1
          return (
            <div
              key={index}
              className="kv-cradle-arm"
              style={{
                width: multiline ? '65cqw' : 'min(22cqmin,' + size + 'cqw)',
                transform: 'rotate(' + (swinging ? angle : 0) + 'deg) scaleY(' + drop + ')',
              }}
            >
              <div>
                <strong style={fit(bead, multiline ? 9 : 14, size * 0.8, 4)}>{bead}</strong>
              </div>
            </div>
          )
        })}
      </div>
      <div
        className="kv-cradle-line"
        style={{ ...fit(scene.subtitle, 6.7, 78, 3), opacity: reveal(progress, 0.32) }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Burst({ scene, progress, seconds }: MotionArtworkProps) {
  const hit = reveal(progress)
  const angle = -10 + Math.sin(seconds * 5) * 1.2
  const title = scene.title.toUpperCase()
  return (
    <>
      <div className="kv-burst-rays" style={{ transform: 'rotate(' + seconds * 5 + 'deg)' }} />
      <div
        className="kv-burst-pop"
        style={{ transform: 'rotate(' + angle + 'deg) scale(' + (1 + (1 - hit) * 0.86) + ')' }}
      >
        <div className="kv-burst-star" />
        <strong style={{ ...fit(title, 28, 72, 4), opacity: reveal(progress, 0, 0.57) }}>
          {title}
        </strong>
      </div>
      <div
        className="kv-burst-label"
        style={{
          ...fit(scene.subtitle, 6, 69, 3),
          transform: 'rotate(4deg) scale(' + reveal(progress, 0.3) + ')',
        }}
      >
        {scene.subtitle}
      </div>
    </>
  )
}

function Monument({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const light = Math.sin(seconds * 0.86) * 5
  return (
    <>
      <div className="kv-cast-ceiling" />
      <div className="kv-cast-ground" style={{ transform: 'skewY(' + light + 'deg)' }} />
      <div
        className="kv-cast-copy"
        style={{ ...fit(scene.subtitle, 6, 59, 3), opacity: reveal(progress, 0.2) }}
      >
        {scene.subtitle}
      </div>
      <div className="kv-cast-word" style={fit(title, 32, 75, 4)}>
        {pieces(title, 12).map((letter, index) => (
          <strong
            key={index}
            style={{
              transform:
                'translateY(' +
                (1 - enter(progress, index / Math.min(title.length, 12))) * 93 +
                'cqh)',
            }}
          >
            {letter}
          </strong>
        ))}
      </div>
    </>
  )
}

function Track({ scene, progress, seconds }: MotionArtworkProps) {
  const title = scene.title.toUpperCase()
  const race = reveal(progress, 0, 0.72)
  const tape = reveal(progress, 0.2)
  return (
    <>
      <div className="kv-race-track">
        {scene.photo && <Still photo={scene.photo} seconds={seconds} progress={progress} />}
      </div>
      <div
        className="kv-race-stripes"
        style={{ transform: 'rotate(14deg) translateX(' + ((seconds * 36) % 16) + 'cqmin)' }}
      />
      <div className="kv-race-tape">
        <div
          className="kv-race-title"
          style={{ transform: 'translateX(' + (race - 1) * 90 + 'cqw)' }}
        >
          <strong style={fit(title, 26, 81, 4)}>{title}</strong>
        </div>
        <div
          className="kv-race-caption"
          style={{
            ...fit(scene.subtitle, 7.2, 74, 3),
            transform: 'translateX(' + (1 - tape) * 132 + 'cqw)',
          }}
        >
          {scene.subtitle}
        </div>
      </div>
    </>
  )
}

const treatments = {
  typeFlaps: Flaps,
  typeTiles: Tiles,
  typeNews: News,
  typeWall: Wall,
  typeBounce: Bounce,
  typeVerse: Verse,
  typeNeon: Neon,
  typePaste: Paste,
  typeDialogue: Dialogue,
  typeStub: Stub,
  typeEcho: Echo,
  typeStack: Stack,
  typePress: Typing,
  typeSeal: Seal,
  typeRing: Ring,
  typeRibbon: Ribbon,
  typeTrail: Trail,
  typeSplit: Split,
  typeCursor: Typing,
  typeShade: Shade,
  typeSwing: Swing,
  typeBurst: Burst,
  typeMonument: Monument,
  typeTrack: Track,
} satisfies Record<keyof typeof letterLayouts, typeof Flaps>

export function LetterArtwork({ scene, progress, seconds }: MotionArtworkProps) {
  const Film = treatments[scene.layout as keyof typeof treatments]
  const overFootage = scene.backdrop === 'clear' || scene.backdrop === 'shade'
  const content = overFootage ? { ...scene, photo: undefined, backdrop: 'solid' as const } : scene
  const colors = sceneColors(content)
  const style = {
    color: colors.ink,
    '--kv-paper': colors.base,
    '--kv-print': colors.ink,
    '--kv-tint': colors.glow,
    '--kv-spot': colors.accent,
    '--kv-black': paint.dark,
    '--kv-white': paint.light,
    '--kv-rose': paint.rose,
    '--kv-gold': paint.gold,
    '--kv-mint': paint.mint,
    '--kv-blue': paint.blue,
  }
  const artwork = (
    <div
      className="kv-letter-film"
      data-type={scene.layout}
      data-multiline={scene.title.length > 14 || undefined}
      style={style}
    >
      <Film scene={content} progress={progress} seconds={seconds} />
    </div>
  )
  return overFootage ? <div className="kv-letter-sticker">{artwork}</div> : artwork
}
