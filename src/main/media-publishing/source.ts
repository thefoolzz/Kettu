import { webcrypto } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  articleBlockText,
  parseArticle,
  projectArticle,
  type ArticleDocument,
  type ArticleItem,
} from '@shared/article'
import { compareArticles } from '@shared/article-changes'
import { articleAlbum, postIntro, postTags } from '@shared/article-post'
import { VERSION_BYTES, VERSION_FILES } from '@shared/artifact-files'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import type { ArtifactContentFile } from '@shared/host-control'
import type { MediaContentIssue, PublishingPlatform } from '@shared/media-publishing'
import { isInside } from '../artifacts/protocol'
import { imageType } from '../../agent-host/media'

export interface ArticleSource {
  root: string
  files: ArtifactContentFile[]
  key: string
  renderCard?(platform: 'xiaohongshu' | 'douyin', block: string): Promise<Buffer | null>
  previous?(): Promise<ArtifactContentFile[] | null>
}

export interface PostImage {
  type: string
  bytes: Buffer
}

export interface MediaPost {
  title: string
  summary: string
  parts: (
    | { text: string; format?: 'heading' | 'quote' | 'code' | 'emphasis' | 'caption' }
    | { image: number }
  )[]
  images: PostImage[]
  cover: number | null
}

// Content files are immutable and named after their bytes. Never send a path supplied by a page.
async function readContent(root: string, file: ArtifactContentFile | undefined) {
  if (!file || file.size <= 0 || file.size > VERSION_BYTES) throw new Error('Invalid file')
  const path = await realpath(file.file)
  if (!isInside(root, path)) throw new Error('Outside artifact storage')
  const handle = await open(path, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size !== file.size) throw new Error('File changed')
    const bytes = await handle.readFile()
    const hash = await digest(bytes)
    if (basename(path, '.html') !== hash) throw new Error('File changed')
    return { bytes, hash }
  } finally {
    await handle.close()
  }
}

function blockText({ block, style }: ArticleItem): string {
  switch (block.type) {
    case 'callout':
      return [block.title, block.text].filter(Boolean).join('\n')
    case 'quote':
      return [block.text, block.attribution].filter(Boolean).join('\n')
    case 'code':
      return [block.code, block.caption].filter(Boolean).join('\n')
    case 'list':
      return block.items
        .map((text, i) => (style === 'ordered' ? i + 1 + '. ' : '- ') + text)
        .join('\n')
    case 'card':
      return [
        block.title,
        block.text,
        ...(block.items ?? []).map((text, i) => (style === 'steps' ? `${i + 1}. ${text}` : text)),
      ]
        .filter(Boolean)
        .join('\n')
    default:
      return articleBlockText(block)
  }
}

type CardPicture = (platform: 'xiaohongshu' | 'douyin', id: string) => Promise<PostImage | null>

function wechatFormat({ block, style }: ArticleItem) {
  if (block.type === 'heading' || block.type === 'quote' || block.type === 'code') return block.type
  if (block.type === 'callout' || block.type === 'card' || style === 'lead')
    return 'emphasis' as const
  return undefined
}

export async function projectPost(
  article: ArticleDocument,
  platform: PublishingPlatform,
  picture: (id: string) => Promise<PostImage>,
  renderCard?: CardPicture,
): Promise<MediaPost | MediaContentIssue> {
  const channel = article.channels[platform]
  if (!channel) return 'empty_post'
  const title = channel.title.trim() || article.metadata.title.trim()
  if (!title) return 'missing_title'
  const coverId = channel.coverAssetId ?? article.metadata.coverAssetId
  const parts: MediaPost['parts'] = []
  const images: PostImage[] = []
  const assets = new Map(article.assets.map((asset) => [asset.id, asset]))
  const visible = projectArticle(article, platform).filter(({ hidden }) => !hidden)
  // A fallback cover, digest or tag is not a post in its own right.
  if (
    !visible.some(({ block }) =>
      block.type === 'gallery'
        ? block.assetIds.length
        : block.type === 'image' || articleBlockText(block).trim(),
    )
  )
    return 'empty_post'
  const tags = postTags(channel.tags ?? article.metadata.tags ?? [])
  let cover: number | null = null
  let bytes = 0
  const add = (image: PostImage) => {
    bytes += image.bytes.length
    if (bytes > VERSION_BYTES || images.length >= VERSION_FILES) return false
    images.push(image)
    return true
  }
  const text = (value?: string, format?: ReturnType<typeof wechatFormat> | 'caption') => {
    if (value?.trim()) parts.push({ text: value.trim(), ...(format && { format }) })
  }
  if (platform === 'wechat') {
    for (const item of visible) {
      const { block } = item
      if (block.type === 'image' || block.type === 'gallery') {
        const ids = block.type === 'image' ? [block.assetId] : block.assetIds
        for (const id of ids) {
          if (cover === null && id === coverId) cover = images.length
          parts.push({ image: images.length })
          if (!add(await picture(id))) return 'too_large'
          if (block.caption === undefined) text(assets.get(id)?.caption, 'caption')
        }
        text(block.caption, 'caption')
      } else text(blockText(item), wechatFormat(item))
    }
  } else {
    const slides = articleAlbum(visible, coverId, assets)
    if (!slides.length) return 'missing_image'
    if (slides.length > VERSION_FILES) return 'too_large'
    if (coverId) cover = 0
    for (const slide of slides) {
      if ('asset' in slide) {
        if (!add(await picture(slide.asset))) return 'too_large'
      } else {
        const card = await renderCard?.(platform, slide.card.block.id).catch(() => null)
        if (!card) return 'invalid_card'
        if (!add(card)) return 'too_large'
      }
    }
    text(postIntro(visible, channel.summary))
    for (const item of visible) {
      const { block } = item
      if (block.type === 'image') text(block.caption ?? assets.get(block.assetId)?.caption)
      else if (block.type === 'gallery') {
        if (block.caption !== undefined) text(block.caption)
        else for (const id of block.assetIds) text(assets.get(id)?.caption)
      } else if (block.type !== 'card') text(blockText(item))
    }
  }
  text(tags.join(' '))
  if (!parts.length && !images.length) return 'empty_post'
  return {
    title,
    summary: platform === 'wechat' ? channel.summary.trim() : '',
    parts,
    images,
    cover,
  }
}

async function digest(bytes: Uint8Array<ArrayBuffer> | string) {
  const hash = await webcrypto.subtle.digest(
    'SHA-256',
    typeof bytes === 'string' ? Buffer.from(bytes) : bytes,
  )
  return Buffer.from(hash).toString('hex')
}

// Hash what reaches the account, not the article version, unrelated channels or asset IDs.
function postHash(platform: PublishingPlatform, post: MediaPost, verified: Map<PostImage, string>) {
  const { title, summary, parts } = post
  const images = post.images.map((image) => verified.get(image)!)
  // Photo editors use the first slide, whether explicitly selected or not.
  const cover = platform === 'wechat' ? post.cover : 0
  return digest(JSON.stringify({ title, summary, parts, cover, images }))
}

async function changedSources(source: ArticleSource, root: string, entry: string) {
  const previous = await source.previous?.()
  if (!previous) return []
  const files = new Map(previous.map((file) => [file.path, file]))
  const { bytes: before } = await readContent(root, files.get(CONTENT_ENTRIES.article))
  const replaced = new Set(
    source.files
      .filter((file) => files.get(file.path)?.file !== file.file)
      .map((file) => file.path),
  )
  return compareArticles(before.toString('utf8'), entry, replaced)
    .filter((change) => change.sourceChanged)
    .map((change) => change.channel)
}

export async function snapshot(
  source: ArticleSource,
  platforms: Set<PublishingPlatform>,
  approvedCards?: ReadonlyMap<string, PostImage>,
) {
  const root = await realpath(source.root)
  const files = new Map(source.files.map((file) => [file.path, file]))
  const { bytes: entry } = await readContent(root, files.get(CONTENT_ENTRIES.article))
  const parsed = parseArticle(entry.toString('utf8'))
  if (!('article' in parsed)) throw new Error('Invalid article')
  const assets = new Map(parsed.article.assets.map((asset) => [asset.id, asset.path]))
  const images = new Map<string, Promise<PostImage>>()
  const verified = new Map<PostImage, string>()
  const load = async (id: string): Promise<PostImage> => {
    const { bytes, hash } = await readContent(root, files.get(assets.get(id) ?? ''))
    const type = imageType(bytes)
    if (type !== 'image/jpeg' && type !== 'image/png' && type !== 'image/gif')
      throw new Error('Invalid picture')
    const image = { type, bytes }
    verified.set(image, hash)
    return image
  }
  const picture = (id: string) => {
    if (!images.has(id)) images.set(id, load(id))
    return images.get(id)!
  }
  // Confirm the exact pixels reviewed, even if the display scale or fonts change.
  // Stored files still go through readContent again on every confirmation.
  const cards = new Map<string, PostImage>()
  const renderCard: CardPicture = async (platform, id) => {
    const key = `${platform}:${id}`
    const bytes = approvedCards
      ? approvedCards.get(key)?.bytes
      : await source.renderCard?.(platform, id)
    if (!bytes || imageType(bytes) !== 'image/png') return null
    const image = { type: 'image/png', bytes }
    verified.set(image, await digest(new Uint8Array(bytes)))
    cards.set(key, image)
    return image
  }
  const posts = new Map<PublishingPlatform, MediaPost>()
  const hashes = new Map<PublishingPlatform, string>()
  const issues: Partial<Record<PublishingPlatform, MediaContentIssue>> = {}
  for (const platform of platforms) {
    const post = await projectPost(parsed.article, platform, picture, renderCard).catch(
      () => 'invalid_image' as const,
    )
    if (typeof post === 'string') {
      issues[platform] = post
      continue
    }
    posts.set(platform, post)
    hashes.set(platform, await postHash(platform, post, verified))
  }
  const adapted =
    !approvedCards &&
    [...platforms].some((name) =>
      parsed.article.channels[name]?.blocks.some((b) => 'block' in b && !b.hidden),
    )
  const stale = adapted
    ? await changedSources(source, root, entry.toString('utf8')).catch(() => [])
    : []
  return { posts, hashes, issues, stale, cards }
}
