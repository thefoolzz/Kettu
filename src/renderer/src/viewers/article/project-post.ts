import type { ReactNode } from 'react'
import type { ArticleAsset, ArticleItem } from '@shared/article'
import type { Picture } from './blocks'

export type Slide = { asset?: string; card?: ArticleItem; content: ReactNode; caption?: string }

// Keep the source block on the slide so comments and deep links still address the same content.
export function projectPost(
  rows: ArticleItem[],
  cover: string | undefined,
  assets: ReadonlyMap<string, ArticleAsset>,
  picture: Picture,
  row: (item: ArticleItem, index: number, media?: ReactNode, anchor?: boolean) => ReactNode,
) {
  const slides: Slide[] = []
  const text: ReactNode[] = []
  for (const [index, item] of rows.entries()) {
    const { block } = item
    if (block.type === 'card') slides.push({ card: item, content: row(item, index) })
    else if (block.type === 'image' || block.type === 'gallery') {
      const ids = block.type === 'image' ? [block.assetId] : block.assetIds
      ids.forEach((id, i) => {
        const media = picture(id, block.type === 'image' ? block.alt : undefined)
        slides.push({
          asset: id,
          caption: block.caption ?? assets.get(id)?.caption,
          content: row(item, index, media, i === 0),
        })
      })
    } else text.push(row(item, index))
  }
  if (cover) {
    const at = slides.findIndex((slide) => slide.asset === cover)
    if (at < 0) slides.unshift({ asset: cover, content: picture(cover, undefined, true) })
    else if (at > 0) slides.unshift(slides.splice(at, 1)[0]!)
  }
  return { slides, text }
}
