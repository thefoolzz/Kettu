import {
  ARTICLE_CHANNELS,
  articleBlockText,
  parseArticle,
  type ArticleBlock,
  type ArticleChannelName,
  type ArticleDocument,
} from './article'

export interface ChangedArticleBlock {
  id: string
  change: 'added' | 'changed' | 'removed' | 'moved'
  type: ArticleBlock['type'] | 'channel' | 'theme' | 'metadata'
  channel?: ArticleChannelName
  sourceBlockId?: string
  sourceChanged?: boolean
  summary: string
}

function different(before: unknown, after: unknown): boolean {
  if (before === after) return false
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return true
  const keys = Object.keys(before)
  return (
    keys.length !== Object.keys(after).length ||
    keys.some(
      (key) =>
        !Object.hasOwn(after, key) ||
        different(
          (before as Record<string, unknown>)[key],
          (after as Record<string, unknown>)[key],
        ),
    )
  )
}

interface Row {
  block: ArticleBlock
  sourceBlockId?: string
  hidden?: boolean
  style?: string
}

function rows(article: ArticleDocument, channel?: ArticleChannelName): Row[] {
  if (!channel) return article.blocks.map((block) => ({ block }))
  const projection = article.channels[channel]
  if (!projection) return []
  const base = new Map(article.blocks.map((block) => [block.id, block]))
  return projection.blocks.map((entry) => ({
    ...('block' in entry
      ? { block: entry.block, sourceBlockId: entry.sourceBlockId }
      : { block: base.get(entry.blockId)! }),
    hidden: entry.hidden,
    style: entry.style,
  }))
}

export function compareArticles(
  before: string,
  after: string,
  paths: ReadonlySet<string> = new Set(),
): ChangedArticleBlock[] {
  const left = parseArticle(before)
  const right = parseArticle(after)
  if ('problems' in left || 'problems' in right) return []
  const old = left.article
  const next = right.article
  const assets = new Map(old.assets.map((a) => [a.id, a]))
  const replaced = new Set(
    next.assets.filter((a) => paths.has(a.path) || different(assets.get(a.id), a)).map((a) => a.id),
  )
  const pictureChanged = (block: ArticleBlock) =>
    block.type === 'image'
      ? replaced.has(block.assetId)
      : block.type === 'gallery' && block.assetIds.some((id) => replaced.has(id))
  const changed: ChangedArticleBlock[] = []
  const changedSources = new Set<string>()
  const compare = (channel?: ArticleChannelName) => {
    const prior = rows(old, channel)
    const current = rows(next, channel)
    const byId = new Map(prior.map((item) => [item.block.id, item]))
    const kept = new Set(current.map((item) => item.block.id))
    // New and removed rows do not move every row that follows them.
    const common = prior.filter((item) => kept.has(item.block.id))
    let index = 0
    const add = (
      { block, sourceBlockId }: Row,
      change: ChangedArticleBlock['change'],
      sourceChanged = false,
    ) => {
      changed.push({
        id: block.id,
        change,
        type: block.type,
        ...(channel && { channel }),
        ...(sourceBlockId && { sourceBlockId }),
        ...(sourceChanged && { sourceChanged: true }),
        summary: articleBlockText(block).slice(0, 120),
      })
    }
    for (const item of current) {
      const prev = byId.get(item.block.id)
      if (!prev) {
        add(item, 'added')
        continue
      }
      const moved = common[index++] !== prev
      const unchangedAdaptation =
        item.sourceBlockId &&
        !moved &&
        !prev.hidden &&
        !item.hidden &&
        item.style === prev.style &&
        item.sourceBlockId === prev.sourceBlockId &&
        changedSources.has(item.sourceBlockId) &&
        !different(prev.block, item.block) &&
        !pictureChanged(item.block)
      if (unchangedAdaptation) {
        add(item, 'changed', true)
        continue
      }
      // A shared block's text or image edit is reported once on the base article.
      if (
        prev.hidden !== item.hidden ||
        prev.style !== item.style ||
        prev.sourceBlockId !== item.sourceBlockId ||
        ((!channel || item.sourceBlockId) &&
          (different(prev.block, item.block) || pictureChanged(item.block)))
      )
        add(item, 'changed')
      else if (moved) add(item, 'moved')
    }
    for (const item of prior) if (!kept.has(item.block.id)) add(item, 'removed')
  }
  compare()
  for (const row of changed) if (row.change === 'changed') changedSources.add(row.id)
  if (different(old.metadata, next.metadata) || replaced.has(next.metadata.coverAssetId ?? ''))
    changed.push({
      id: ':metadata',
      change: 'changed',
      type: 'metadata',
      summary: next.metadata.title,
    })
  if (different(old.theme, next.theme))
    changed.push({ id: ':theme', change: 'changed', type: 'theme', summary: next.theme.id })
  for (const channel of ARTICLE_CHANNELS) {
    const previous = old.channels[channel]
    const version = next.channels[channel]
    if (!previous && !version) continue
    compare(channel)
    const meta = ({ title, summary, coverAssetId, tags }: ArticleDocument['metadata']) => ({
      title,
      summary,
      coverAssetId,
      tags,
    })
    if (
      !previous ||
      !version ||
      different(meta(previous), meta(version)) ||
      replaced.has(version.coverAssetId ?? '')
    )
      changed.push({
        id: `:channel-${channel}`,
        channel,
        change: !version ? 'removed' : !previous ? 'added' : 'changed',
        type: 'channel',
        summary: version?.title || previous?.title || channel,
      })
  }
  return changed
}

export function articleChangeKey(change: ChangedArticleBlock): string {
  return `block:${change.channel ? change.channel + ':' : ''}${change.id}`
}
