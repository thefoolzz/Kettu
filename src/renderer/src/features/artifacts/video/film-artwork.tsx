import './film-artwork.css'
import type { CSSProperties, ReactNode } from 'react'
import { VIDEO_PALETTE as ink } from '@shared/video'
import { motionFamily, sceneColors, type VideoScene } from '@shared/video/scenes'
import { CollageArtwork } from './collage-artwork'
import { DimensionArtwork } from './dimension-artwork'
import { InteractionArtwork } from './interaction-artwork'
import { LetterArtwork } from './letter-artwork'
import { Still } from './film-still'
import { FilmGraphic } from './film-graphics'
import { reveal, sceneNumber, typeSize } from './scene-motion'

const fill: CSSProperties = { position: 'absolute', inset: 0 }

type FilmProps = {
  scene: VideoScene
  progress: number
  seconds: number
}

function FilmCopy({
  scene,
  progress,
  align = 'left',
}: {
  scene: Exclude<VideoScene, { rows: unknown }>
  progress: number
  align?: 'left' | 'center'
}) {
  const { layout, kind } = scene
  const colors = sceneColors(scene)
  const impact = layout === 'speed' || layout === 'block' || layout === 'banner'
  const print =
    layout === 'postcard' || layout === 'cinema' || layout === 'paper' || kind === 'quoteCard'
  const upper = impact || kind === 'wordStack'
  const count = kind === 'counter'
  const primary = count ? sceneNumber(scene.value, 1) + scene.unit : scene.title
  const secondary = count ? scene.title : scene.subtitle
  const typed = kind === 'typewriter' ? Array.from(primary) : null
  const visible = typed ? Math.ceil(typed.length * progress) : 0
  const intro = reveal(progress, 0, 0.78)
  const support = reveal(progress, 0.23)
  const banner = layout === 'banner'
  const speed = layout === 'speed'
  const section = kind === 'chapter' || kind === 'lowerThird' || count
  const low = layout === 'cover' || layout === 'solar'
  const size = layout === 'postcard' ? 43 : count ? 32 : impact || low ? 27 : 20
  const oneLine = count || primary.length <= 7 || /^[a-z0-9'-]+$/i.test(primary)
  const title: CSSProperties = {
    maxWidth: '100%',
    fontSize: typeSize(
      upper ? primary.toUpperCase() : primary,
      size,
      banner ? 78 : 92,
      oneLine ? 1 : 2,
    ),
    fontFamily: print ? 'serif' : undefined,
    fontWeight: print ? 600 : impact ? 950 : 780,
    fontStyle: speed ? 'italic' : undefined,
    lineHeight: 1.12,
    color: banner ? colors.base : undefined,
    background: banner ? colors.accent : undefined,
    padding: banner ? '0.09em 0.3em' : undefined,
    textTransform: upper ? 'uppercase' : undefined,
    opacity: 0.15 + 0.85 * intro,
    transform: impact ? `translateX(${(intro - 1) * 58}%)` : `translateY(${(1 - intro) * 38}%)`,
    textShadow: speed ? `0.05em 0.06em ${colors.glow}` : undefined,
  }
  const sub: CSSProperties = {
    maxWidth: '100%',
    fontSize: typeSize(
      secondary,
      layout === 'postcard' ? 18 : kind === 'wordStack' ? 13 : low ? 10 : 8,
      89,
      2,
    ),
    fontWeight: 650,
    lineHeight: 1.22,
    color: banner ? ink.light : colors.accent,
    background: banner ? ink.dark : undefined,
    padding: banner ? '0.12em 0.6em' : undefined,
    order: section ? -1 : undefined,
    transform: `translateY(${(1 - support) * 45}%)`,
    opacity: support,
  }
  return (
    <div
      style={{
        ...fill,
        containerType: 'size',
        display: 'flex',
        flexDirection: 'column',
        alignItems: align === 'left' ? 'flex-start' : 'center',
        justifyContent: 'center',
        textAlign: align,
        gap: layout === 'postcard' ? '3%' : '5%',
      }}
    >
      <div style={title}>
        {typed ? (
          <>
            {typed.slice(0, visible).join('')}
            <span style={{ opacity: 0 }}>{typed.slice(visible).join('')}</span>
          </>
        ) : count ? (
          sceneNumber(scene.value, reveal(progress)) + scene.unit
        ) : (
          primary
        )}
      </div>
      {secondary && <div style={sub}>{secondary}</div>}
    </div>
  )
}

function PhotoStrip({ scene, progress, seconds }: FilmProps) {
  const { photo } = scene
  const sprockets = `radial-gradient(ellipse closest-side,${ink.light}be 0 60%, transparent 62%) 0 0 / 4cqmin 100%`
  return (
    <>
      <div style={{ ...fill, inset: '9% 0', display: 'flex', gap: '1cqmin' }}>
        {['left', 'center', 'right'].map((position, i) => (
          <div
            key={position}
            style={{
              position: 'relative',
              flex: i === 1 ? 2 : 1,
              overflow: 'hidden',
              transform: `translateY(${(i === 1 ? 1 : -1) * (1 - reveal(progress, i * 0.08, 0.84 + i * 0.08)) * 65}%)`,
            }}
          >
            {photo && (
              <Still photo={photo} seconds={seconds} progress={progress} position={position} />
            )}
          </div>
        ))}
      </div>
      {[2, 94].map((top) => (
        <div key={top} style={{ ...fill, top: top + '%', height: '4%', background: sprockets }} />
      ))}
    </>
  )
}

function FocusMarks({ progress }: Pick<FilmProps, 'progress'>) {
  const edge = '0.45cqmin solid ' + ink.light
  return (
    <div
      aria-hidden
      style={{ ...fill, inset: '9%', transform: `scale(${1 + 0.16 * (1 - reveal(progress))})` }}
    >
      {[0, 90, 180, 270].map((angle, i) => (
        <div
          key={angle}
          style={{
            position: 'absolute',
            left: i === 0 || i === 3 ? 0 : undefined,
            right: i === 1 || i === 2 ? 0 : undefined,
            top: i < 2 ? 0 : undefined,
            bottom: i >= 2 ? 0 : undefined,
            width: '8cqmin',
            height: '8cqmin',
            borderLeft: edge,
            borderTop: edge,
            transform: `rotate(${angle}deg)`,
          }}
        />
      ))}
      <div
        style={{
          ...fill,
          left: '47%',
          right: '47%',
          top: '14%',
          height: '0.33cqmin',
          background: ink.light,
        }}
      />
      <div
        style={{
          ...fill,
          left: '50%',
          top: 'calc(14% - 2cqmin)',
          width: '0.33cqmin',
          height: '4.33cqmin',
          background: ink.light,
        }}
      />
    </div>
  )
}

function Sunlight({ progress, seconds }: Pick<FilmProps, 'progress' | 'seconds'>) {
  const beam = reveal(progress, 0.08, 1)
  return (
    <div aria-hidden style={fill}>
      <div
        style={{
          ...fill,
          left: '76%',
          top: '23%',
          width: '19cqmin',
          height: '19cqmin',
          borderRadius: '50%',
          background: `radial-gradient(circle at 40% 30%,${ink.light},${ink.gold} 62%,${ink.orange})`,
          boxShadow: `0 0 6cqmin ${ink.gold},0 0 19cqmin 7cqmin ${ink.orange}b5`,
          transform: `translate(-50%, -50%) scale(${0.85 + 0.15 * beam + 0.025 * Math.sin(seconds * 3)})`,
        }}
      />
      <div
        style={{
          ...fill,
          inset: '23% 24% auto 14%',
          height: '0.2cqmin',
          background: ink.gold + '80',
          transformOrigin: 'right',
          transform: `rotate(-12deg) scaleX(${beam})`,
        }}
      >
        <div
          style={{
            ...fill,
            width: '1.6cqmin',
            height: '1.6cqmin',
            borderRadius: '50%',
            background: ink.light,
            boxShadow: '0 0 2cqmin ' + ink.gold,
            transform: 'translateY(-50%)',
          }}
        />
      </div>
    </div>
  )
}

function FramedPhoto({ scene, progress, seconds }: FilmProps) {
  const { photo, layout } = scene
  const { accent, ink: detail } = sceneColors(scene)
  const circle = layout === 'disc'
  const settle = reveal(progress)
  return (
    <>
      {circle && (
        <div
          style={{
            ...fill,
            inset: '-5%',
            borderRadius: '50%',
            border: '1.2cqmin dashed ' + detail + 'ac',
            transform: `rotate(${seconds * 6}deg)`,
          }}
        />
      )}
      <div
        style={{
          ...fill,
          borderRadius: circle ? '50%' : undefined,
          overflow: 'hidden',
          transform: circle
            ? `scale(${0.65 + settle * 0.35}) rotate(${(settle - 1) * 20}deg)`
            : `translateX(${(1 - settle) * 100}%)`,
          background: photo ? accent : undefined,
        }}
      >
        {photo && <Still photo={photo} seconds={seconds} progress={progress} />}
      </div>
    </>
  )
}

function FilmPair({ scene, progress, seconds }: FilmProps) {
  if ('rows' in scene) return null
  const { layout } = scene
  const photo = layout === 'split' || layout === 'disc'
  const { accent, base } = sceneColors(scene)
  return (
    <div className="kv-film-pair" data-layout={layout}>
      {!photo && scene.photo && (
        <div style={{ ...fill, background: base }}>
          <div style={{ ...fill, opacity: 0.42 }}>
            <Still photo={scene.photo} seconds={seconds} progress={progress} />
          </div>
        </div>
      )}
      <div className="kv-film-copy">
        {layout === 'split' && (
          <div
            style={{
              ...fill,
              top: '7%',
              width: '14%',
              height: '1.1cqmin',
              transformOrigin: 'left',
              transform: `scaleX(${reveal(progress)})`,
              background: accent,
            }}
          />
        )}
        <FilmCopy scene={scene} progress={progress} />
      </div>
      <div className="kv-film-art">
        {photo ? (
          <FramedPhoto scene={scene} progress={progress} seconds={seconds} />
        ) : (
          <FilmGraphic scene={scene} progress={progress} seconds={seconds} />
        )}
      </div>
    </div>
  )
}

function Postcard({ scene, progress, seconds }: FilmProps) {
  if ('rows' in scene) return null
  const { base, accent, ink: detail } = sceneColors(scene)
  const settle = reveal(progress)
  const solid = scene.backdrop !== 'shade' && scene.backdrop !== 'clear'
  return (
    <div
      style={{
        ...fill,
        inset: '6% 8%',
        background: solid ? base : undefined,
        transform: `translateY(${(1 - settle) * 25}%) rotate(${-3 - 6 * (1 - settle)}deg)`,
        boxShadow: solid ? '0 2cqmin 4cqmin ' + detail + '45' : undefined,
      }}
    >
      <div style={{ ...fill, inset: '4% 3% 32%', overflow: 'hidden' }}>
        {scene.photo && <Still photo={scene.photo} seconds={seconds} progress={progress} />}
      </div>
      <div style={{ ...fill, inset: '70% 12% 3%' }}>
        <FilmCopy scene={scene} progress={progress} align="center" />
      </div>
      <div
        style={{
          position: 'absolute',
          right: '3%',
          bottom: '23%',
          width: '15cqmin',
          aspectRatio: 1,
          borderRadius: '50%',
          border: '0.7cqmin double ' + accent,
          background: base + 'a0',
          transform: `scale(${reveal(progress, 0.48)}) rotate(-22deg)`,
        }}
      >
        <div
          style={{
            ...fill,
            inset: '33% 10%',
            background: `repeating-linear-gradient(${accent} 0 10%,transparent 10% 45%)`,
          }}
        />
      </div>
    </div>
  )
}

function FullPicture({ scene, progress, seconds, children }: FilmProps & { children: ReactNode }) {
  const { layout, photo, kind } = scene
  const { accent, base } = sceneColors(scene)
  const cinema = layout === 'cinema'
  const strip = layout === 'strip'
  const speed = layout === 'speed'
  const banner = layout === 'banner'
  const low = layout === 'cover' || layout === 'solar'
  const solid = scene.backdrop !== 'clear' && scene.backdrop !== 'shade'
  const backdrop = low
    ? `linear-gradient(transparent 16%, ${ink.dark}38 43%, ${ink.dark}ed 100%)`
    : `radial-gradient(ellipse, ${ink.dark}96, ${ink.dark}4a)`
  const angle = speed || banner ? -6 : 0
  const classic =
    'rows' in scene ||
    kind === 'comparison' ||
    kind === 'orbit' ||
    kind === 'lowerThird' ||
    kind === 'quoteCard' ||
    kind === 'counter'
  return (
    <>
      {strip ? (
        <PhotoStrip scene={scene} progress={progress} seconds={seconds} />
      ) : (
        photo && <Still photo={photo} progress={progress} seconds={seconds} />
      )}
      {solid && photo && <div style={{ ...fill, background: backdrop }} />}
      {cinema && solid && <div style={{ ...fill, borderBlock: '7cqh solid ' + ink.dark }} />}
      {layout === 'viewfinder' && <FocusMarks progress={progress} />}
      {layout === 'solar' && <Sunlight progress={progress} seconds={seconds} />}
      {speed &&
        [0, 1].map((i) => (
          <div
            key={i}
            style={{
              ...fill,
              inset: i ? '85% -5% auto 62%' : '12% 62% auto -5%',
              height: '5cqmin',
              transform: `skewX(-33deg) scaleX(${reveal(progress)})`,
              background: `repeating-linear-gradient(90deg, ${accent} 0 6cqmin,transparent 6cqmin 8cqmin)`,
            }}
          />
        ))}
      {classic ? (
        children
      ) : (
        <div
          style={{
            ...fill,
            inset: low ? '42% 9% 10%' : banner ? '20% 10%' : cinema ? '18% 10%' : '14% 10%',
            transform: `rotate(${angle}deg)`,
            textShadow: banner ? undefined : `0 0.2cqmin 2cqmin ${base}c0`,
          }}
        >
          <FilmCopy scene={scene} progress={progress} align={low || banner ? 'left' : 'center'} />
        </div>
      )}
    </>
  )
}

const motionArtwork = {
  interface: InteractionArtwork,
  dimension: DimensionArtwork,
  typography: LetterArtwork,
  collage: CollageArtwork,
}

export function FilmArtwork({
  scene,
  progress,
  seconds,
  children,
}: FilmProps & { children: ReactNode }) {
  const { layout, kind } = scene
  const solid = scene.backdrop !== 'clear' && scene.backdrop !== 'shade'
  const family = motionFamily(layout)
  if (family) {
    if (!('subtitle' in scene) || kind === 'orbit' || kind === 'comparison') return children
    const Artwork = motionArtwork[family]
    return <Artwork scene={scene} progress={progress} seconds={seconds} />
  }
  const { base, glow, accent } = sceneColors(scene)
  const props = {
    scene: !solid && scene.photo ? { ...scene, photo: undefined } : scene,
    progress,
    seconds,
  }
  const picture =
    !layout ||
    layout === 'solar' ||
    layout === 'cover' ||
    layout === 'cinema' ||
    layout === 'strip' ||
    layout === 'speed' ||
    layout === 'banner' ||
    layout === 'viewfinder'
  if (picture) return <FullPicture {...props}>{children}</FullPicture>
  const graphic = kind === 'orbit' || kind === 'comparison' || 'rows' in scene
  const overlay = scene.kind === 'lowerThird' && !solid
  if (overlay) return children
  if (layout === 'postcard' && !graphic)
    return (
      <div style={{ ...fill, background: solid ? glow : undefined }}>
        <Postcard {...props} />
      </div>
    )
  if (layout === 'paper' || layout === 'block' || graphic) {
    const block = layout === 'block'
    return (
      <div style={{ ...fill, background: solid ? base : undefined }}>
        {block && (
          <div
            style={{
              ...fill,
              inset: '-10%',
              background: `repeating-linear-gradient(-60deg, ${glow} 0 3cqmin,transparent 3cqmin 6cqmin)`,
              transform: `translateX(${Math.sin(seconds) * 3}%)`,
              opacity: 0.72,
            }}
          />
        )}
        {graphic ? (
          children
        ) : (
          <div
            style={{
              ...fill,
              inset: '12% 9%',
              borderBlock: block ? undefined : '0.3cqmin solid ' + accent,
            }}
          >
            <FilmCopy scene={scene} progress={progress} align="center" />
          </div>
        )}
      </div>
    )
  }
  return <FilmPair {...props} />
}
