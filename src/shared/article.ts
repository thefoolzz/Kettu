// The structured article format shared by the artifact host, viewers and clients.

import { VIDEO_PLATFORMS } from './video-publishing'

export const ARTICLE_SCHEMA_VERSION = 1

export const ARTICLE_THEMES = ['editorial', 'minimal', 'visual'] as const
export type ArticleThemeId = (typeof ARTICLE_THEMES)[number]

// A writing destination need not have a delivery driver or a connected account.
export const ARTICLE_CHANNELS = ['wechat', 'xiaohongshu', 'douyin', ...VIDEO_PLATFORMS] as const
export type ArticleChannelName = (typeof ARTICLE_CHANNELS)[number]

export const ARTICLE_BLOCK_TYPES = [
  'paragraph',
  'heading',
  'image',
  'gallery',
  'quote',
  'list',
  'callout',
  'divider',
  'code',
  'card',
] as const
export type ArticleBlockType = (typeof ARTICLE_BLOCK_TYPES)[number]

export const ARTICLE_BLOCK_VARIANTS = {
  paragraph: ['default', 'lead'],
  heading: ['default', 'eyebrow'],
  image: ['default', 'full-bleed'],
  gallery: ['grid', 'stack'],
  quote: ['default', 'large'],
  list: ['bullet', 'ordered'],
  callout: ['note', 'tip', 'warning', 'important'],
  divider: ['default', 'space'],
  code: ['default', 'compact'],
  card: ['highlight', 'comparison', 'steps', 'stat', 'timeline', 'cta'],
} as const satisfies Readonly<Record<ArticleBlockType, readonly string[]>>

export interface ArticleMetadata {
  title: string
  summary: string
  coverAssetId?: string
  author?: string
  tags?: string[]
}

export interface ArticleAsset {
  id: string
  path: string
  alt: string
  caption?: string
}

export interface ArticleBlockBase {
  id: string
  style?: string
}

export interface ArticleParagraphBlock extends ArticleBlockBase {
  type: 'paragraph'
  text: string
}

export interface ArticleHeadingBlock extends ArticleBlockBase {
  type: 'heading'
  text: string
  level: 1 | 2 | 3 | 4 | 5 | 6
}

export interface ArticleImageBlock extends ArticleBlockBase {
  type: 'image'
  assetId: string
  alt?: string
  caption?: string
}

export interface ArticleGalleryBlock extends ArticleBlockBase {
  type: 'gallery'
  assetIds: string[]
  caption?: string
}

export interface ArticleQuoteBlock extends ArticleBlockBase {
  type: 'quote'
  text: string
  attribution?: string
}

export interface ArticleListBlock extends ArticleBlockBase {
  type: 'list'
  style?: 'bullet' | 'ordered'
  items: string[]
}

export interface ArticleCalloutBlock extends ArticleBlockBase {
  type: 'callout'
  variant?: 'note' | 'tip' | 'warning' | 'important'
  title?: string
  text: string
}

export interface ArticleDividerBlock extends ArticleBlockBase {
  type: 'divider'
}

export interface ArticleCodeBlock extends ArticleBlockBase {
  type: 'code'
  code: string
  language?: string
  caption?: string
}

export interface ArticleCardBlock extends ArticleBlockBase {
  type: 'card'
  variant: 'highlight' | 'comparison' | 'steps' | 'stat' | 'timeline' | 'cta'
  title?: string
  text?: string
  items?: string[]
}

export type ArticleBlock =
  | ArticleParagraphBlock
  | ArticleHeadingBlock
  | ArticleImageBlock
  | ArticleGalleryBlock
  | ArticleQuoteBlock
  | ArticleListBlock
  | ArticleCalloutBlock
  | ArticleDividerBlock
  | ArticleCodeBlock
  | ArticleCardBlock

export interface ArticleChannelReference {
  id: string
  blockId: string
  hidden?: boolean
  style?: string
}

export interface ArticleChannelDerived {
  id: string
  sourceBlockId: string
  block: ArticleBlock
  hidden?: boolean
  style?: string
}

export type ArticleChannelBlock = ArticleChannelReference | ArticleChannelDerived

export interface ArticleChannel {
  title: string
  summary: string
  coverAssetId?: string
  tags?: string[]
  blocks: ArticleChannelBlock[]
}

export interface ArticleTheme {
  id: ArticleThemeId
  blockStyles?: Partial<Record<ArticleBlockType, string>>
}

export interface ArticleDocument {
  schemaVersion: typeof ARTICLE_SCHEMA_VERSION
  metadata: ArticleMetadata
  blocks: ArticleBlock[]
  assets: ArticleAsset[]
  theme: ArticleTheme
  channels: Partial<Record<ArticleChannelName, ArticleChannel>>
  publishing?: Record<string, never>
}

export type ArticleParseResult = { article: ArticleDocument } | { problems: string[] }

export function isArticleId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
}

export function isArticleChannel(value: unknown): value is ArticleChannelName {
  return ARTICLE_CHANNELS.some((name) => name === value)
}

/** Old drafts used empty arrays for unwritten channels. Keep hidden rows editable. */
export function articleChannels(article: ArticleDocument): ArticleChannelName[] {
  return Object.keys(article.channels)
    .filter(isArticleChannel)
    .filter((name) => article.channels[name]!.blocks.length > 0)
}

export function isPhotoChannel(name: unknown): name is 'xiaohongshu' | 'douyin' {
  return name === 'xiaohongshu' || name === 'douyin'
}

const TEXT_LIMIT = 200_000
const ARRAY_LIMIT = 10_000
const BLOCK_FIELDS: Record<ArticleBlockType, string[]> = {
  paragraph: ['text'],
  heading: ['text', 'level'],
  image: ['assetId', 'alt', 'caption'],
  gallery: ['assetIds', 'caption'],
  quote: ['text', 'attribution'],
  list: ['items'],
  callout: ['variant', 'title', 'text'],
  divider: [],
  code: ['code', 'language', 'caption'],
  card: ['variant', 'title', 'text', 'items'],
}

class InvalidArticle extends Error {}

function fail(path: string, detail: string): never {
  throw new InvalidArticle(`${path} ${detail}`)
}

function fields(
  value: unknown,
  path: string,
  allowed?: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'must be an object')
  if (allowed) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) fail(`${path}.${key}`, 'is not a supported field')
    }
  }
  return value as Record<string, unknown>
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value) || value.length > ARRAY_LIMIT)
    fail(path, `must be a list of at most ${ARRAY_LIMIT} entries`)
  return value
}

function text(value: unknown, path: string): void {
  if (typeof value !== 'string' || value.length > TEXT_LIMIT)
    fail(path, `must be text of at most ${TEXT_LIMIT} characters`)
}

function strings(value: unknown, path: string): void {
  list(value, path).forEach((item, i) => text(item, `${path}[${i}]`))
}

function id(value: unknown, path: string, seen?: Set<string>): string {
  if (!isArticleId(value)) fail(path, 'must be 1 to 80 letters, digits, _ or -')
  if (seen?.has(value)) fail(path, `duplicates ${value}`)
  seen?.add(value)
  return value
}

function option<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  const valid = options.find((name) => name === value)
  if (valid === undefined) fail(path, `must be one of ${options.join(', ')}`)
  return valid
}

function validate(value: unknown): asserts value is ArticleDocument {
  const root = fields(value, 'article.json', [
    'schemaVersion',
    'metadata',
    'blocks',
    'assets',
    'theme',
    'channels',
    'publishing',
  ])
  if (root.schemaVersion !== ARTICLE_SCHEMA_VERSION)
    fail('schemaVersion', `must be ${ARTICLE_SCHEMA_VERSION}`)
  if (root.publishing !== undefined) fields(root.publishing, 'publishing', [])

  // Normalize omitted draft fields on read. Explicit invalid values still fail validation.
  if (root.theme === undefined) root.theme = { id: 'editorial' }
  if (root.metadata === undefined) root.metadata = {}
  if (root.assets === undefined) root.assets = []
  if (root.channels === undefined) root.channels = {}
  const theme = fields(root.theme, 'theme', ['id', 'blockStyles'])
  option(theme.id, 'theme.id', ARTICLE_THEMES)
  if (theme.blockStyles !== undefined) {
    const styles = fields(theme.blockStyles, 'theme.blockStyles', ARTICLE_BLOCK_TYPES)
    for (const type of ARTICLE_BLOCK_TYPES) {
      if (styles[type] !== undefined)
        option(styles[type], `theme.blockStyles.${type}`, ARTICLE_BLOCK_VARIANTS[type])
    }
  }

  const assets = new Set<string>()
  list(root.assets, 'assets').forEach((raw, i) => {
    const path = `assets[${i}]`
    const asset = fields(raw, path, ['id', 'path', 'alt', 'caption'])
    id(asset.id, `${path}.id`, assets)
    if (
      typeof asset.path !== 'string' ||
      asset.path.length > 487 ||
      !/^images\/[A-Za-z0-9._/-]+\.(png|jpe?g|gif)$/i.test(asset.path) ||
      !asset.path.startsWith('images/') ||
      asset.path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      fail(`${path}.path`, 'must name a PNG, JPEG or GIF under images/')
    text(asset.alt, `${path}.alt`)
    if (asset.caption !== undefined) text(asset.caption, `${path}.caption`)
  })
  const assetRef = (value: unknown, path: string) => {
    const key = id(value, path)
    if (!assets.has(key)) fail(path, `references missing asset ${key}`)
  }
  const metadata = (data: Record<string, unknown>, path: string) => {
    if (data.title === undefined) data.title = ''
    if (data.summary === undefined) data.summary = ''
    text(data.title, `${path}.title`)
    text(data.summary, `${path}.summary`)
    if (data.tags !== undefined) strings(data.tags, `${path}.tags`)
    if (data.coverAssetId !== undefined) assetRef(data.coverAssetId, `${path}.coverAssetId`)
  }
  const common = ['title', 'summary', 'tags', 'coverAssetId']
  const meta = fields(root.metadata, 'metadata', [...common, 'author'])
  metadata(meta, 'metadata')
  if (meta.author !== undefined) text(meta.author, 'metadata.author')

  // A block link is independent of the preview, so derived ids also have to be unique.
  const ids = new Set<string>()
  const base = new Map<string, ArticleBlockType>()
  const block = (raw: unknown, path: string, original: boolean): ArticleBlockType => {
    const type = option(fields(raw, path).type, `${path}.type`, ARTICLE_BLOCK_TYPES)
    const b = fields(raw, path, ['id', 'type', 'style', ...BLOCK_FIELDS[type]])
    const key = id(b.id, `${path}.id`, ids)
    if (original) base.set(key, type)
    if (b.style !== undefined) option(b.style, `${path}.style`, ARTICLE_BLOCK_VARIANTS[type])
    for (const name of ['title', 'caption', 'alt', 'attribution', 'language']) {
      if (b[name] !== undefined) text(b[name], `${path}.${name}`)
    }
    if (
      type === 'paragraph' ||
      type === 'heading' ||
      type === 'quote' ||
      type === 'callout' ||
      b.text !== undefined
    )
      text(b.text, `${path}.text`)
    if (
      type === 'heading' &&
      (typeof b.level !== 'number' || !Number.isInteger(b.level) || b.level < 1 || b.level > 6)
    )
      fail(`${path}.level`, 'must be an integer from 1 to 6')
    if (type === 'code') text(b.code, `${path}.code`)
    if (type === 'image') assetRef(b.assetId, `${path}.assetId`)
    if (type === 'gallery')
      list(b.assetIds, `${path}.assetIds`).forEach((ref, i) =>
        assetRef(ref, `${path}.assetIds[${i}]`),
      )
    if (type === 'list' || b.items !== undefined) strings(b.items, `${path}.items`)
    if (type === 'card' || b.variant !== undefined)
      option(b.variant, `${path}.variant`, ARTICLE_BLOCK_VARIANTS[type])
    return type
  }
  list(root.blocks, 'blocks').forEach((item, i) => block(item, `blocks[${i}]`, true))
  const channels = fields(root.channels, 'channels', ARTICLE_CHANNELS)
  for (const name of ARTICLE_CHANNELS) {
    if (!Object.hasOwn(channels, name)) continue
    const path = `channels.${name}`
    const channel = fields(channels[name], path, [...common, 'blocks'])
    metadata(channel, path)
    if (channel.blocks === undefined) channel.blocks = []
    const order = new Set<string>()
    const refs = new Set<string>()
    list(channel.blocks, `${path}.blocks`).forEach((raw, i) => {
      const at = `${path}.blocks[${i}]`
      const ref = 'blockId' in fields(raw, at)
      const entry = fields(raw, at, [
        'id',
        'hidden',
        'style',
        ...(ref ? ['blockId'] : ['sourceBlockId', 'block']),
      ])
      id(entry.id, `${at}.id`, order)
      if (entry.hidden !== undefined && typeof entry.hidden !== 'boolean')
        fail(`${at}.hidden`, 'must be boolean')
      const field = ref ? 'blockId' : 'sourceBlockId'
      const source = id(entry[field], `${at}.${field}`, ref ? refs : undefined)
      const sourceType = base.get(source)
      if (!sourceType) fail(`${at}.${field}`, `references missing block ${source}`)
      const type = ref ? sourceType : block(entry.block, `${at}.block`, false)
      if (entry.style !== undefined)
        option(entry.style, `${at}.style`, ARTICLE_BLOCK_VARIANTS[type])
    })
  }
}

export function parseArticle(source: string): ArticleParseResult {
  try {
    const article: unknown = JSON.parse(source)
    validate(article)
    return { article }
  } catch (error) {
    return {
      problems: [
        error instanceof InvalidArticle ? error.message : 'article.json is not valid JSON',
      ],
    }
  }
}

export function articleBlockText(block: ArticleBlock): string {
  switch (block.type) {
    case 'image':
      return block.caption || block.alt || block.assetId
    case 'gallery':
      return block.caption || block.assetIds.join(', ')
    case 'divider':
      return ''
    case 'list':
      return block.items.join(' ')
    case 'code':
      return block.caption || block.code
    case 'card':
      return [block.title, block.text, ...(block.items ?? [])].filter(Boolean).join(' ')
    case 'callout':
      return block.title || block.text
    default:
      return block.text
  }
}

export function articleBlocks(article: ArticleDocument): ArticleBlock[] {
  return [
    ...article.blocks,
    ...Object.values(article.channels).flatMap((channel) =>
      channel.blocks.flatMap((item) => ('block' in item ? [item.block] : [])),
    ),
  ]
}

export interface ArticleItem {
  block: ArticleBlock
  style: string
  hidden: boolean
  sourceBlockId?: string
}

export function projectArticle(
  article: ArticleDocument,
  channel: ArticleChannelName | null,
): ArticleItem[] {
  const item = (block: ArticleBlock, entry?: ArticleChannelBlock): ArticleItem => ({
    block,
    hidden: !!entry?.hidden,
    style:
      entry?.style ??
      block.style ??
      ('variant' in block ? block.variant : undefined) ??
      article.theme.blockStyles?.[block.type] ??
      ARTICLE_BLOCK_VARIANTS[block.type][0]!,
    ...(entry && 'sourceBlockId' in entry && { sourceBlockId: entry.sourceBlockId }),
  })
  if (!channel) return article.blocks.map((block) => item(block))
  const projection = article.channels[channel]
  if (!projection) return []
  const base = new Map(article.blocks.map((block) => [block.id, block]))
  return projection.blocks.map((entry) =>
    item('block' in entry ? entry.block : base.get(entry.blockId)!, entry),
  )
}
