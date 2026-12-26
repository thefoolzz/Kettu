import { webcrypto } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  articleBlockText,
  parseArticle,
  projectArticle,
  type ArticleBlock,
  type ArticleChannelName,
  type ArticleDocument,
} from '@shared/article'
import { VERSION_BYTES } from '@shared/artifact-files'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import type { ArtifactContentFile } from '@shared/host-control'
import { MEDIA_PLATFORMS } from '@shared/media-publishing'
import { isInside } from '../artifacts/protocol'
import { imageType } from '../../agent-host/media'

export interface ArticleSource {
  root: string
  files: ArtifactContentFile[]
  key: string
}

export interface PostImage {
  type: string
  bytes: Buffer
}

export interface MediaPost {
  title: string
  summary: string
  parts: ({ text: string } | { image: number })[]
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
    const hash = await webcrypto.subtle.digest('SHA-256', bytes)
    if (basename(path, '.html') !== Buffer.from(hash).toString('hex'))
      throw new Error('File changed')
    return bytes
  } finally {
    await handle.close()
  }
}

function blockText(block: ArticleBlock): string {
  switch (block.type) {
    case 'callout':
      return [block.title, block.text].filter(Boolean).join('\n')
    case 'quote':
      return [block.text, block.attribution].filter(Boolean).join('\n')
    case 'code':
      return [block.code, block.caption].filter(Boolean).join('\n')
    case 'list':
      return block.items
        .map((text, i) => (block.style === 'ordered' ? i + 1 + '. ' : '- ') + text)
        .join('\n')
    case 'card':
      return [block.title, block.text, ...(block.items ?? [])].filter(Boolean).join('\n')
    default:
      return articleBlockText(block)
  }
}

export async function projectPost(
  article: ArticleDocument,
  platform: ArticleChannelName,
  picture: (id: string) => Promise<PostImage>,
): Promise<MediaPost | null> {
  const channel = article.channels[platform]
  const title = channel.title.trim() || article.metadata.title.trim()
  const cover = channel.coverAssetId ?? article.metadata.coverAssetId
  const parts: MediaPost['parts'] = []
  const ids: string[] = []
  const long = MEDIA_PLATFORMS[platform].format === 'article'
  const text = (line?: string) => {
    if (line?.trim()) parts.push({ text: line.trim() })
  }
  const visible = projectArticle(article, platform).filter(({ hidden }) => !hidden)
  const lead = visible.find(({ block }) => block.type === 'paragraph')?.block
  if (!long && channel.summary.trim() !== (lead ? articleBlockText(lead).trim() : ''))
    text(channel.summary)
  for (const { block } of visible) {
    if (block.type === 'image' || block.type === 'gallery') {
      for (const id of block.type === 'image' ? [block.assetId] : block.assetIds) {
        const image = ids.push(id) - 1
        if (long) parts.push({ image })
      }
      if (long) text(block.caption)
    } else {
      text(blockText(block))
    }
  }
  if (!long) {
    if (cover) {
      const at = ids.indexOf(cover)
      if (at >= 0) ids.splice(at, 1)
      ids.unshift(cover)
    }
    if (!ids.length) return null
    const tags = channel.tags ?? article.metadata.tags ?? []
    text(
      tags
        .map((tag) => tag.trim().replace(/^#+/, ''))
        .filter(Boolean)
        .map((tag) => '#' + tag)
        .join(' '),
    )
  }
  if (!title || !parts.length) return null
  if (long && cover && !ids.includes(cover)) ids.push(cover)
  const images = await Promise.all(ids.map(picture))
  return {
    title,
    summary: channel.summary,
    parts,
    images,
    cover: cover ? ids.indexOf(cover) : null,
  }
}

export async function snapshot(source: ArticleSource, platforms: Set<ArticleChannelName>) {
  const root = await realpath(source.root)
  const files = new Map(source.files.map((file) => [file.path, file]))
  const entry = await readContent(root, files.get(CONTENT_ENTRIES.article))
  const parsed = parseArticle(entry.toString('utf8'))
  if (!('article' in parsed)) throw new Error('Invalid article')
  const assets = new Map(parsed.article.assets.map((asset) => [asset.id, asset.path]))
  const images = new Map<string, Promise<PostImage>>()
  const load = async (id: string): Promise<PostImage> => {
    const bytes = await readContent(root, files.get(assets.get(id) ?? ''))
    const type = imageType(bytes)
    if (type !== 'image/jpeg' && type !== 'image/png' && type !== 'image/gif')
      throw new Error('Invalid picture')
    return { type, bytes }
  }
  const picture = (id: string) => {
    if (!images.has(id)) images.set(id, load(id))
    return images.get(id)!
  }
  const posts = new Map<ArticleChannelName, MediaPost | null>()
  for (const platform of platforms) {
    const post = await projectPost(parsed.article, platform, picture).catch(() => null)
    posts.set(platform, post)
  }
  return posts
}
