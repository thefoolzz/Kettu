// A card's picture can travel over the viewer while it opens. Navigation never waits for it.
import { animate } from 'motion/react'
import { cardIn, cardOut, follow, glide } from '@renderer/lib/motion'
import { prefersReducedMotion } from '@renderer/stores/settings'

let active: { stop: () => void; picture: HTMLImageElement | null } | null = null
const identity = 'translate(0px, 0px) scale(1)'

export function glidePage(
  page: HTMLElement | null,
  area: DOMRect | null,
  direction: 'open' | 'back',
): void {
  active?.stop()
  if (!page || !area || !area.width || !area.height || prefersReducedMotion()) return
  // Enlarging a placeholder would obscure the content that is already arriving behind it.
  if (!page.querySelector('img[src], .k-th--diagram svg')) return
  const card = page.getBoundingClientRect()
  if (!card.width || !card.height) return

  const ghost = document.createElement('div')
  ghost.className = 'k-glide'
  ghost.setAttribute('aria-hidden', 'true')
  Object.assign(ghost.style, {
    left: `${card.left}px`,
    top: `${card.top}px`,
    width: `${card.width}px`,
    height: `${card.height}px`,
  })
  ghost.appendChild(page.cloneNode(true))
  ;(page.closest('.ui-as') ?? document.body).appendChild(ghost)

  const x = area.left - card.left + (area.width - card.width) / 2
  const y = area.top - card.top + (area.height - card.height) / 2
  const scale = Math.min(area.width / card.width, area.height / card.height)
  const large = `translate(${x}px, ${y}px) scale(${scale})`
  const opening = direction === 'open'
  const picture = opening
    ? ghost.querySelector<HTMLImageElement>('.k-tile-frames__frame:only-child img')
    : null
  const timing = opening ? cardIn : cardOut
  if (!opening) page.style.visibility = 'hidden'
  const finish = () => {
    if (!opening) page.style.visibility = ''
    ghost.remove()
    if (active?.stop === stop) active = null
  }
  const flight = animate(
    ghost,
    {
      transform: opening ? [identity, large] : [large, identity],
      opacity: opening ? [1, 0] : [0, 1],
    },
    {
      ...timing,
      opacity: opening && !picture ? follow : { duration: timing.duration, ease: 'linear' },
      onComplete: finish,
    },
  )
  function stop() {
    flight.stop()
    finish()
  }
  active = { stop, picture }
}

/** A single frame can take over the moving picture once the camera is fitted. Translate in
 * canvas units so the motion never changes the saved camera or the frame's layout. */
export function landCanvasFrame(layer: HTMLElement | undefined, zoom: number) {
  if (!active?.picture || !layer) return
  const frame = layer.querySelector<HTMLElement>('.k-ce-page:only-child')
  const preview = frame?.querySelector<HTMLImageElement>('.k-ce-page__wait img')
  const picture = active.picture
  const from = picture.getBoundingClientRect()
  active.stop()
  // The viewer may have restored a different page from the one pictured on the card.
  if (!frame || preview?.src !== picture.src || !from.width || prefersReducedMotion()) return
  const to = frame.getBoundingClientRect()
  if (!to.width || !to.height) return
  const x = (from.left - to.left + (from.width - to.width) / 2) / zoom
  const y = (from.top - to.top + (from.height - to.height) / 2) / zoom
  const start = `translate(${x}px, ${y}px) scale(${from.width / to.width})`
  const landing = animate(frame, { transform: [start, identity] }, glide)
  return () => landing.cancel()
}
