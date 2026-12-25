import { useEffect, useSyncExternalStore } from 'react'
import { RUNTIME_VERSION } from '@shared/artifact-capabilities'
import {
  ARTICLE_REPORT_EVENT,
  type ArticleDrive,
  type ArticleReport,
  type ArticleState,
} from '@shared/artifact-runtime/article-sheet'

let last: ArticleState | null = null
const listeners = new Set<() => void>()

// The frame can load before React mounts or before the content capability answers.
window.addEventListener('message', (event) => {
  if (event.source !== window.parent || window.parent === window) return
  const drive = event.data as Partial<ArticleDrive> | null
  if (drive?.v !== RUNTIME_VERSION || drive.kind !== 'select-article' || !drive.state) return
  last = drive.state
  for (const notify of listeners) notify()
})

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

export function useDrive(): ArticleState | null {
  return useSyncExternalStore(subscribe, () => last)
}

export function report(detail: ArticleReport): void {
  window.dispatchEvent(new CustomEvent(ARTICLE_REPORT_EVENT, { detail }))
}

function readingLine() {
  return document.querySelector('.article-toolbar, .post-nav')?.getBoundingClientRect().bottom ?? 0
}

// A fixed scroll margin drifts to the previous paragraph on every reopen, especially on phones
// where the toolbar can wrap. Use the same line to land and to record a position.
export function scrollToBlock(node: HTMLElement) {
  const slide = node.closest<HTMLElement>('.post-slide')
  if (slide) slide.parentElement!.scrollTo({ left: slide.offsetLeft, behavior: 'instant' })
  if (node.closest('.post-stage')) {
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    return
  }
  window.scrollBy(0, Math.floor(node.getBoundingClientRect().top - readingLine()))
}

// Only the first block in reading order at the top of the viewport needs to cross the frame.
export function useReadingPosition(
  enabled: boolean,
  content: unknown,
  writing: string | null,
  reading: boolean,
) {
  useEffect(() => {
    if (!enabled) return
    const nodes = document.querySelectorAll<HTMLElement>('[data-article-block]')
    let previous: string | null | undefined
    let frame = 0
    const agent = writing ? document.getElementById(`article-block-${writing}`) : null
    let lastSight: string | undefined
    const measure = () => {
      frame = 0
      const line = readingLine()
      if (writing) {
        const bounds = agent?.getBoundingClientRect()
        const sight = !bounds
          ? 'away'
          : bounds.bottom <= line
            ? 'above'
            : bounds.top >= window.innerHeight
              ? 'below'
              : 'in'
        if (sight !== lastSight) {
          lastSight = sight
          report({ t: 'sight', id: writing, sight })
        }
      }
      let lo = 0
      let hi = nodes.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (nodes[mid]!.getBoundingClientRect().bottom <= line) lo = mid + 1
        else hi = mid
      }
      const node = nodes[Math.min(lo, nodes.length - 1)]
      const rect = node?.getBoundingClientRect()
      const id =
        rect && rect.top < window.innerHeight && window.scrollY > 0
          ? (node?.dataset.articleBlock ?? null)
          : null
      if (id === previous) return
      previous = id
      report({ t: 'here', id, top: rect?.top ?? 0, height: rect?.height ?? 0 })
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(document.querySelector('main')!)
    window.addEventListener('scroll', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
    }
  }, [enabled, content, writing, reading])
}
