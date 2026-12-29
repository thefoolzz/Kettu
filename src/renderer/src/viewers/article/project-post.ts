import type { ReactNode } from 'react'
import type { ArticleAsset, ArticleItem } from '@shared/article'
import { articleAlbum } from '@shared/article-post'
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
  const slides = articleAlbum(rows, cover, assets).map((slide): Slide => {
    const { index } = slide
    if ('card' in slide) return { card: slide.card, content: row(slide.card, index) }
    const { asset, caption, first } = slide
    const item = rows[index]
    if (!item) return { asset, content: picture(asset, undefined, true) }
    const media = picture(asset, item.block.type === 'image' ? item.block.alt : undefined)
    return { asset, caption, content: row(item, index, media, first) }
  })
  const text = rows.flatMap((item, index) =>
    ['image', 'gallery', 'card'].includes(item.block.type) ? [] : [row(item, index)],
  )
  return { slides, text }
}
