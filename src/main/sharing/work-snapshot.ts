import {
  articleChannels,
  parseArticle,
  projectArticle,
  type ArticleChannelName,
} from '@shared/article'
import { imagePathOf, markdownBlocks, markdownImages } from '@shared/artifact-document'
import { bulletParts, parseDeck, type Bullet } from '@shared/artifact-slides'
import { artifactPathProblem } from '@shared/artifact-files'
import type { CloudType, SnapshotBlock, WorkSnapshot } from '@shared/cloud-works'

export class WorkError extends Error {}
export function requireWork(value: unknown, reason = 'invalid'): asserts value {
  if (!value) throw new WorkError(reason)
}

// Never send an editor's version directory. The same projection feeds preview and upload.
export function projectWork(
  type: CloudType,
  source: string,
  name: string,
  channel?: ArticleChannelName,
) {
  const images: string[] = []
  let channels: ArticleChannelName[] = []
  const blocks: SnapshotBlock[] = []
  let title = name
  const add = (kind: Exclude<SnapshotBlock['kind'], 'image'>, text?: string) => {
    if (text?.trim() || kind === 'divider') blocks.push({ kind, text: text ?? '' })
  }
  const image = (path: string, text = '') => {
    requireWork(
      !artifactPathProblem(path) &&
        path.startsWith('images/') &&
        /\.(png|jpe?g|webp|gif)$/i.test(path),
      'unsupported',
    )
    if (!images.includes(path)) images.push(path)
    const ext = path.split('.').pop()!.toLowerCase().replace('jpeg', 'jpg')
    blocks.push({ kind: 'image', text, path: 'images/' + (images.indexOf(path) + 1) + '.' + ext })
  }
  requireWork(type === 'article' || !channel)
  if (type === 'article') {
    const parsed = parseArticle(source)
    requireWork('article' in parsed, 'unsupported')
    const { article } = parsed
    channels = articleChannels(article)
    const metadata = channel ? article.channels[channel] : article.metadata
    requireWork(metadata, 'unsupported')
    title = metadata.title.trim() || (channel ? 'Untitled' : name)
    const photo = (id: string, caption?: string) => {
      const asset = article.assets.find((item) => item.id === id)
      requireWork(asset, 'incomplete')
      image(asset.path, caption ?? asset.caption ?? asset.alt)
    }
    if (metadata.coverAssetId) photo(metadata.coverAssetId)
    add('p', metadata.summary)
    const list = (items: string[], style: string) => {
      const numbered = style === 'ordered' || style === 'steps'
      items.forEach((item, i) => {
        if (numbered) add('p', String(i + 1) + '. ' + item)
        else add('item', item)
      })
    }
    for (const { block, hidden, style } of projectArticle(article, channel ?? null)) {
      if (hidden) continue
      switch (block.type) {
        case 'paragraph':
          add('p', block.text)
          break
        case 'heading':
          add('heading', block.text)
          break
        case 'image':
          photo(block.assetId, block.caption ?? block.alt)
          break
        case 'gallery':
          for (const id of block.assetIds) photo(id)
          add('p', block.caption)
          break
        case 'divider':
          add('divider')
          break
        case 'quote':
          add('quote', block.text)
          add('p', block.attribution)
          break
        case 'list':
          list(block.items, style)
          break
        case 'code':
          add('code', block.code)
          add('p', block.caption)
          break
        case 'callout':
          add('heading', block.title)
          add('quote', block.text)
          break
        case 'card':
          add('heading', block.title)
          add('p', block.text)
          if (block.items) list(block.items, style)
          break
      }
    }
  } else if (type === 'slides') {
    const parsed = parseDeck(source)
    requireWork('deck' in parsed, 'unsupported')
    const { deck } = parsed
    title = deck.title?.trim() || title
    const bullets = (rows: Bullet[]) => {
      for (const row of rows) {
        const { text, bullets } = bulletParts(row)
        add('item', text)
        for (const part of bullets) add('item', part)
      }
    }
    for (const [i, slide] of deck.slides.entries()) {
      requireWork(!slide.boxes && !slide.elements?.length, 'unsupported')
      add('slide', String(i + 1) + ('title' in slide && slide.title ? ' · ' + slide.title : ''))
      switch (slide.layout) {
        case 'title':
        case 'section':
          add('p', slide.subtitle)
          break
        case 'image':
          image(slide.image, slide.caption ?? slide.alt)
          break
        case 'quote':
          add('quote', slide.quote)
          add('p', slide.attribution)
          break
        case 'two-column':
          for (const part of [slide.left, slide.right]) {
            add('heading', part.heading)
            add('p', part.text)
            bullets(part.bullets ?? [])
          }
          break
        case 'bullets':
          requireWork(!slide.diagram, 'unsupported')
          bullets(slide.bullets)
          if (slide.image) image(slide.image, slide.alt)
          break
        case 'stats':
          for (const stat of slide.stats)
            add('item', [stat.value, stat.label].filter(Boolean).join(' '))
          break
        case 'table':
          add('code', [slide.columns, ...slide.rows].map((row) => row.join(' | ')).join('\n'))
          break
        case 'diagram':
        case 'blank':
          throw new WorkError('unsupported')
      }
    }
  } else {
    // Render simple Markdown as a reading copy. Refuse ambiguous embeds, raw HTML and front matter.
    requireWork(
      !/^\s*---\s*\r?\n/.test(source) &&
        !/<(?:!|\/?[A-Za-z])|kettu:|file:\/\/|(?:^|\s)(?:[a-z]:[\\/]|\/(?:Users|home|private|etc)\/)/i.test(
          source,
        ),
      'unsupported',
    )
    for (const { kind, from, to } of markdownBlocks(source)) {
      const text = source.slice(from, to)
      if (kind === 'LinkReference') continue
      if (kind === 'FencedCode' || kind === 'CodeBlock') {
        add('code', text)
        continue
      }
      if (kind === 'HorizontalRule') {
        add('divider')
        continue
      }
      if (kind.includes('HTML')) throw new WorkError('unsupported')
      if (text.includes('![')) {
        const match = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(text)
        const images = markdownImages(text)
        requireWork(match && images.length === 1, 'unsupported')
        const path = imagePathOf(images[0]!.target)
        requireWork(path, 'unsupported')
        image(path, match[1])
        continue
      }
      requireWork(!/\]\((?:\.{1,2}\/|\/|[a-z]:[\\/])/i.test(text), 'unsupported')
      if (kind.startsWith('ATXHeading')) add('heading', text.replace(/^#+\s*/, ''))
      else if (kind === 'Blockquote') add('quote', text.replace(/^> ?/gm, ''))
      else add('p', text)
    }
  }
  requireWork(
    blocks.length > 0 && blocks.length <= 20000 && title.trim() && title.length <= 512,
    'unsupported',
  )
  const snapshot: WorkSnapshot = { title: title.trim(), blocks }
  return { images, snapshot, channels }
}
