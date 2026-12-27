import type { TFunction } from 'i18next'
import { setDeckSlide } from '@renderer/stores/artifact-deck'
import type { CanvasControls } from './canvas-controls'
import type { DocOutline } from './document-sheet'
import { slideName, type DeckOutline } from './use-deck'
import type { BarPlace } from './viewer-bar'
import type { BookPlaces } from './workbook-sheet'

type Translate = TFunction<['artifacts', 'common']>

export function legacyCanvasPlace(
  t: Translate,
  focused: number,
  count: number,
  pageName: (index: number) => string,
  controls: CanvasControls,
): BarPlace {
  return {
    key: String(focused),
    name: pageName(focused),
    count: t('sheet.changeAt', { number: focused + 1, count }),
    label: t('pages.title'),
    items: [
      ...Array.from({ length: count }, (_, i) => ({
        label: pageName(i),
        checked: i === focused,
        onSelect: () => controls.commands?.focus(i),
      })),
      {
        label: t('canvas.backToCanvas'),
        divider: true,
        onSelect: () => controls.commands?.focus(null),
      },
    ],
  }
}

export function outlinePlace(t: Translate, docOutline: DocOutline): BarPlace {
  const { sections, current, go } = docOutline
  return {
    key: sections[current]?.slug ?? '',
    name: sections[current]?.text ?? '',
    count: t('sheet.changeAt', { number: current + 1, count: sections.length }),
    label: t('outline.title'),
    items: sections.map((section, i) => ({
      label: section.text,
      checked: i === current,
      onSelect: () => go(i),
    })),
  }
}

export function slidePlace(
  t: Translate,
  id: string,
  deck: DeckOutline,
  deckSlide: number,
): BarPlace {
  const at = Math.min(Math.max(1, deckSlide), deck.slides.length) - 1
  return {
    key: String(at),
    name: slideName(deck.slides[at]!),
    count: t('sheet.changeAt', { number: at + 1, count: deck.slides.length }),
    label: t('deck.slides'),
    items: deck.slides.map((slide, i) => ({
      label: `${i + 1}  ${slideName(slide)}`,
      checked: i === at,
      onSelect: () => setDeckSlide(id, i + 1),
    })),
  }
}

export function sheetPlace(t: Translate, bookPlaces: BookPlaces): BarPlace {
  const { sheets, current, go } = bookPlaces
  const at = sheets.findIndex((sheet) => sheet.index === current)
  return {
    key: String(current),
    name: sheets[at]?.name ?? '',
    count: t('sheet.changeAt', { number: at + 1, count: sheets.length }),
    label: t('sheet.sheets'),
    items: sheets.map((sheet) => ({
      label: sheet.name,
      checked: sheet.index === current,
      onSelect: () => go(sheet.index),
    })),
  }
}
