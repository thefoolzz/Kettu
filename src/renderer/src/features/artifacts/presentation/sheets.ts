import type { PresentSheet } from '@shared/artifact-presentation'
import { slideName, type DeckOutline } from '../use-deck'
import type { ReadDiagram } from '../use-diagram'

/** A page fills a slide's shape, whatever its own is. */
const WIDTH = 1280
const HEIGHT = 720

export function diagramSheets(pages: ReadDiagram['diagram']['pages']): PresentSheet[] {
  return pages.map((page) => ({
    key: page.id,
    width: WIDTH,
    height: HEIGHT,
    name: page.name,
    group: '',
    groupName: '',
  }))
}

export function slideSheets(deck: DeckOutline): PresentSheet[] {
  return deck.slides.map((slide) => ({
    key: String(slide.number),
    width: deck.width,
    height: deck.height,
    name: slideName(slide),
    group: '',
    groupName: '',
  }))
}
