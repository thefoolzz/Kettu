import { createContext } from 'react'
import type { ScenePhoto } from '@shared/video/scenes'
import avenue from './film-photos/avenue.webp'
import books from './film-photos/books.webp'
import brunch from './film-photos/brunch.webp'
import canal from './film-photos/canal.webp'
import ceramics from './film-photos/ceramics.webp'
import circuit from './film-photos/circuit.webp'
import coffee from './film-photos/coffee.webp'
import confetti from './film-photos/confetti.webp'
import cups from './film-photos/cups.webp'
import dawn from './film-photos/dawn.webp'
import dishes from './film-photos/dishes.webp'
import earth from './film-photos/earth.webp'
import headphones from './film-photos/headphones.webp'
import lake from './film-photos/lake.webp'
import lamp from './film-photos/lamp.webp'
import leaves from './film-photos/leaves.webp'
import lens from './film-photos/lens.webp'
import linen from './film-photos/linen.webp'
import mic from './film-photos/mic.webp'
import neon from './film-photos/neon.webp'
import office from './film-photos/office.webp'
import path from './film-photos/path.webp'
import pines from './film-photos/pines.webp'
import ridge from './film-photos/ridge.webp'
import river from './film-photos/river.webp'
import road from './film-photos/road.webp'
import sea from './film-photos/sea.webp'
import seats from './film-photos/seats.webp'
import shirts from './film-photos/shirts.webp'
import sketch from './film-photos/sketch.webp'
import stars from './film-photos/stars.webp'
import studio from './film-photos/studio.webp'
import towers from './film-photos/towers.webp'
import warehouse from './film-photos/warehouse.webp'
import windowLight from './film-photos/window.webp'

// Remotion's player flag covers the whole window. Only the composition may use its Img.
export const InVideoComposition = createContext(false)

export const filmPhotos: Record<ScenePhoto, string> = {
  avenue,
  books,
  brunch,
  canal,
  ceramics,
  circuit,
  coffee,
  confetti,
  cups,
  dawn,
  dishes,
  earth,
  headphones,
  lake,
  lamp,
  leaves,
  lens,
  linen,
  mic,
  neon,
  office,
  path,
  pines,
  ridge,
  river,
  road,
  sea,
  seats,
  shirts,
  sketch,
  stars,
  studio,
  towers,
  warehouse,
  window: windowLight,
}
