import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { computeColumns, estimateCardHeight } from '@renderer/lib/artifacts-virtual'
import { useUiScale } from '@renderer/lib/ui-scale'

// Reuse the last measurements so Back can restore a scrolled grid on its first render.
let last = { width: 960, height: 760, listOffset: 0, cardHeight: 0 }

export function useGridSize(
  active: boolean,
  scroller: RefObject<HTMLDivElement | null>,
  content: RefObject<HTMLDivElement | null>,
) {
  const scale = useUiScale()
  const box = useRef<HTMLDivElement>(null)
  const sample = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState(() => last)
  const cols = computeColumns(size.width)

  const observer = useRef<ResizeObserver | null>(null)
  useLayoutEffect(() => {
    const view = scroller.current
    const grid = box.current
    if (!active || !view || !grid) return
    const measure = () => {
      const width = grid.clientWidth
      const height = view.clientHeight
      if (!width || !height) return
      const listOffset = Math.max(
        0,
        Math.round(
          grid.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop,
        ),
      )
      // A row using the old column count cannot predict the new row height.
      const cardHeight = cols === computeColumns(width) ? (sample.current?.offsetHeight ?? 0) : 0
      last = { width, height, listOffset, cardHeight }
      setSize((prev) =>
        prev.width === width &&
        prev.height === height &&
        prev.cardHeight === cardHeight &&
        Math.abs(prev.listOffset - listOffset) < 2
          ? prev
          : { width, height, listOffset, cardHeight },
      )
    }
    // Settle the first grid before paint, including when its column count changed.
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const sizes = new ResizeObserver(measure)
    observer.current = sizes
    sizes.observe(view)
    sizes.observe(grid)
    if (content.current) sizes.observe(content.current)
    if (sample.current) sizes.observe(sample.current)
    return () => {
      observer.current = null
      sizes.disconnect()
    }
  }, [active, content, scroller, cols])

  const firstRow = useCallback((row: HTMLDivElement | null) => {
    if (sample.current) observer.current?.unobserve(sample.current)
    sample.current = row
    if (row) observer.current?.observe(row)
  }, [])

  return {
    box,
    firstRow,
    cols,
    scale,
    cardHeight: size.cardHeight || estimateCardHeight(size.width, cols, scale),
    height: size.height,
    listOffset: size.listOffset,
  }
}
