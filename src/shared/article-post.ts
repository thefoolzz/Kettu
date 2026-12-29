import { articleBlockText, type ArticleAsset, type ArticleItem } from './article'

export type AlbumSlide =
  | { index: number; card: ArticleItem }
  | { index: number; asset: string; first: boolean; caption?: string }

/** The viewer and the publisher must agree on slide order, including a separate cover. */
export function articleAlbum(
  rows: ArticleItem[],
  cover: string | undefined,
  assets: ReadonlyMap<string, ArticleAsset>,
): AlbumSlide[] {
  const slides: AlbumSlide[] = []
  for (const [index, item] of rows.entries()) {
    const { block } = item
    if (block.type === 'card') slides.push({ index, card: item })
    if (block.type !== 'image' && block.type !== 'gallery') continue
    const ids = block.type === 'image' ? [block.assetId] : block.assetIds
    ids.forEach((asset, i) => {
      slides.push({
        index,
        asset,
        first: i === 0,
        caption: block.caption ?? assets.get(asset)?.caption,
      })
    })
  }
  if (cover) {
    const at = slides.findIndex((slide) => 'asset' in slide && slide.asset === cover)
    if (at < 0) slides.unshift({ index: -1, asset: cover, first: true })
    else if (at > 0) slides.unshift(slides.splice(at, 1)[0]!)
  }
  return slides
}

export function postIntro(rows: ArticleItem[], summary: string): string {
  const lead = rows.find(({ block }) => block.type === 'paragraph')?.block
  return lead && summary.trim() === articleBlockText(lead).trim() ? '' : summary.trim()
}

export function postTags(tags: string[]) {
  return tags
    .map((tag) => tag.trim().replace(/^#+/, '').trim())
    .filter(Boolean)
    .map((tag) => '#' + tag)
}
