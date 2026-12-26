// The article type: structured content and local channel projections for three social platforms.

import {
  ARTICLE_BLOCK_VARIANTS,
  ARTICLE_THEMES,
  parseArticle,
  type ArticleDocument,
} from '@shared/article'
import type { ContentDraft, TypePackage } from './registry'

function checkArticle(draft: ContentDraft): string[] {
  const parsed = parseArticle(draft.entry ?? '')
  if ('problems' in parsed) return parsed.problems
  return parsed.article.assets.flatMap(({ path }, i) =>
    draft.paths.has(path) ? [] : [`assets[${i}].path references missing picture ${path}`],
  )
}

const GUIDANCE =
  'An article is structured JSON in article.json with stable content block ids, pictures under ' +
  'images/, a theme and local projections for WeChat, Xiaohongshu and Douyin. Kettu shows the ' +
  'article in a reading viewer and provides local previews for each channel. To make one, read ' +
  'the format reference, write article.json and give pictures in files as images/<name>.png, ' +
  'images/<name>.jpg or images/<name>.gif, then call create_artifact_from_type with type article. ' +
  'To change one, read_artifact and update_artifact as for any artifact. Keep ids of blocks that ' +
  'remain, update only the requested channel or block, and preserve the user theme and channel ' +
  'settings. Hard rules: article.json is the only source of content, raw HTML and CSS are not ' +
  'allowed, images are referenced by assetId, channel projections reference existing blocks or ' +
  'carry sourceBlockId, and every write is checked.'

const example: ArticleDocument = {
  schemaVersion: 1,
  metadata: { title: 'Little gardens', summary: 'Growing herbs in small spaces.' },
  theme: { id: 'editorial', blockStyles: { quote: 'large' } },
  assets: [],
  blocks: [{ id: 'start', type: 'paragraph', text: 'Start with a sunny window.' }],
  channels: {
    wechat: {
      title: 'A windowsill garden',
      summary: 'Start small.',
      tags: ['plants'],
      blocks: [{ id: 'intro', blockId: 'start', style: 'lead' }],
    },
    xiaohongshu: {
      title: 'Your first herb pot',
      summary: 'One sunny spot.',
      tags: ['garden'],
      blocks: [
        {
          id: 'first',
          sourceBlockId: 'start',
          block: { id: 'sun', type: 'card', variant: 'highlight', title: 'Find the light' },
        },
      ],
    },
    douyin: {
      title: 'Room to grow',
      summary: 'Try one pot.',
      tags: ['herbs'],
      blocks: [{ id: 'opening', blockId: 'start' }],
    },
  },
}

const FORMAT = [
  'Complete article.json example:',
  JSON.stringify(example),
  'Use plain text. Include title and summary strings even in drafts. Metadata can add author, tags (strings) and coverAssetId. Keep all three channels, with blocks: [] until drafted. Omit publishing or leave it {}.',
  'Use 1-80 ASCII letters, digits, underscores or hyphens for ids. Every block has id and type. Keep block ids unique across the entire article, including derived blocks. Give each asset a unique id.',
  'Fields by block type (? means optional): paragraph {text}, heading {level: 1-6, text}, image {assetId, alt?, caption?}, gallery {assetIds, caption?}, quote {text, attribution?}, list {items}, callout {variant?, title?, text}, divider {}, code {code, language?, caption?}, card {variant, title?, text?, items?}. Items and assetIds are arrays of strings.',
  'Themes: ' +
    ARTICLE_THEMES.join(', ') +
    '. Optional theme.blockStyles maps block types to defaults. A block can override with style. Each channel entry may override style again. Valid styles (also variants for card and callout):',
  JSON.stringify(ARTICLE_BLOCK_VARIANTS),
  'A channel has title, summary, optional tags and coverAssetId, and blocks in display order. Give entries stable ids unique within the channel. Use either blockId to refer to a base block once per channel, or sourceBlockId pointing to a base block plus a new nested block. Use hidden: true to hide an entry without losing its settings.',
].join('\n')

const IMAGES =
  'Pictures are PNG, JPEG or GIF files under images/. Add them as file specifications with source ' +
  'paths from the working directory. In article.json, add an asset such as {"id": "hero", ' +
  '"path": "images/hero.png", "alt": "A product screenshot"}, then reference it with assetId ' +
  'or in assetIds. The path and extension must match the bytes. A version may contain pictures ' +
  'that are not currently shown, but every referenced picture must exist in the version.'

const CHANNELS =
  'The wechat preview is a long-form reading layout. The xiaohongshu preview uses a 3:4 card ' +
  'layout. The douyin preview uses a 9:16 vertical card layout. These are local deterministic ' +
  'previews only. Do not add account credentials, upload state or platform API responses to the ' +
  'article. Channel-specific display order, hidden blocks, coverAssetId and derived blocks belong ' +
  'under the matching channel. Draft the base text and images first, then WeChat, Xiaohongshu ' +
  'and Douyin in order. Review the validated result and give the article link and block links ' +
  'from places for derived content. To revise a passage, read the latest article.json, then ' +
  'use update_artifact with its base_version and an edit with path article.json, a unique ' +
  'old_text and new_text. Preserve unrelated ids, hidden entries, ordering and overrides.'

export const articleType: TypePackage = {
  name: 'article',
  title: 'Article',
  summary: 'A structured article with local WeChat, Xiaohongshu and Douyin previews.',
  formats: { 1: { check: checkArticle } },
  guidance: GUIDANCE,
  references: {
    format: { title: 'Article format', text: FORMAT },
    images: { title: 'Article pictures', text: IMAGES },
    channels: { title: 'Channel previews', text: CHANNELS },
  },
  capabilities: ['content'],
  exports: [],
}
