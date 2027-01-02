import { useContext, type CSSProperties } from 'react'
import { Img } from 'remotion'
import type { ScenePhoto } from '@shared/video/scenes'
import { InVideoComposition, filmPhotos } from './film-photos'
import { reveal } from './scene-motion'

export function Still({
  photo,
  seconds,
  progress,
  position = 'center',
}: {
  photo: ScenePhoto
  seconds: number
  progress: number
  position?: string
}) {
  const inComposition = useContext(InVideoComposition)
  const drift = 1 - Math.exp(-seconds / 5)
  const style: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    objectPosition: position,
    transform: `scale(${1 + drift * 0.12 + (1 - reveal(progress)) * 0.05})`,
  }
  const src = filmPhotos[photo]
  return inComposition ? (
    <Img src={src} style={style} alt="" />
  ) : (
    <img src={src} style={style} alt="" loading="lazy" />
  )
}
