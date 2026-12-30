import { it, expect } from 'vitest'
import { projectWork } from './work-snapshot'

it('shares visible editions in canvas order without the original, hidden rows or unused images', () => {
  const base = { title: 'Private title', summary: 'Private summary', coverAssetId: 'other' }
  const article = {
    schemaVersion: 1,
    metadata: base,
    assets: [
      { id: 'a', path: 'images/one.png', alt: 'A' },
      { id: 'other', path: 'images/private.png', alt: 'B' },
    ],
    blocks: [
      { id: 'intro', type: 'paragraph', text: 'Private original' },
      { id: 'second', type: 'paragraph', text: 'Private hidden' },
      { id: 'image', type: 'image', assetId: 'a' },
    ],
    channels: {
      douyin: {
        title: 'Post',
        summary: 'Summary',
        coverAssetId: 'a',
        tags: ['#Travel'],
        blocks: [
          {
            id: 'one',
            sourceBlockId: 'intro',
            block: { id: 'copy', type: 'paragraph', text: 'Public text' },
          },
          { id: 'two', blockId: 'second', hidden: true },
          { id: 'three', blockId: 'image' },
        ],
      },
      xiaohongshu: { title: 'Private placeholder', blocks: [] },
      wechat: {
        title: 'News',
        summary: 'News text',
        blocks: [
          { id: 'first', blockId: 'image' },
          {
            id: 'last',
            sourceBlockId: 'intro',
            block: { id: 'news', type: 'paragraph', text: 'News text' },
          },
        ],
      },
      bilibili: {
        title: 'Private title',
        summary: 'Private post',
        coverAssetId: 'other',
        blocks: [{ id: 'four', blockId: 'intro', hidden: true }],
      },
    },
  }
  const result = projectWork('article', JSON.stringify(article), 'Private fallback')
  expect(JSON.stringify(result)).not.toMatch(/private/i)
  expect(result.images).toEqual(['images/one.png'])
  expect(result.snapshot.title).toBe('Post')
  expect(result.snapshot.blocks).toEqual([
    { kind: 'heading', text: 'Douyin' },
    { kind: 'p', text: 'Summary' },
    { kind: 'p', text: 'Public text' },
    { kind: 'image', path: 'images/1.png', text: 'A' },
    { kind: 'p', text: '#Travel' },
    { kind: 'divider', text: '' },
    { kind: 'heading', text: 'WeChat · News' },
    { kind: 'image', path: 'images/1.png', text: 'A' },
    { kind: 'p', text: 'News text' },
  ])
  const hidden = { ...article, channels: { bilibili: article.channels.bilibili } }
  expect(() => projectWork('article', JSON.stringify(hidden), 'Private')).toThrow('unsupported')
})

it('keeps the projected list order and numbered steps in the stored reading copy', () => {
  const article = {
    schemaVersion: 1,
    theme: { id: 'editorial', blockStyles: { list: 'ordered' } },
    blocks: [
      { id: 'list', type: 'list', items: ['First', 'Second'] },
      { id: 'card', type: 'card', variant: 'steps', items: ['Start', 'Finish'] },
    ],
    channels: {
      wechat: {
        blocks: [
          { id: 'a', blockId: 'list', style: 'bullet' },
          { id: 'b', blockId: 'card', style: 'comparison' },
        ],
      },
    },
  }
  const original = JSON.stringify({ ...article, channels: { wechat: { blocks: [] } } })
  expect(projectWork('article', original, 'Guide').snapshot.blocks).toEqual([
    { kind: 'p', text: '1. First' },
    { kind: 'p', text: '2. Second' },
    { kind: 'p', text: '1. Start' },
    { kind: 'p', text: '2. Finish' },
  ])
  const result = projectWork('article', JSON.stringify(article), 'Guide', 'zh-CN')
  expect(result.snapshot.title).toBe('公众号')
  expect(result.snapshot.blocks).toEqual([
    { kind: 'item', text: 'First' },
    { kind: 'item', text: 'Second' },
    { kind: 'item', text: 'Start' },
    { kind: 'item', text: 'Finish' },
  ])
})

it('omits presenter notes and refuses unscoped document content or external images', () => {
  const deck = JSON.stringify({ slides: [{ layout: 'title', title: 'Visible', notes: 'Private' }] })
  expect(JSON.stringify(projectWork('slides', deck, 'Deck'))).not.toContain('Private')
  expect(() => projectWork('document', '![no](https://example.test/private.png)', 'Doc')).toThrow()
  expect(() => projectWork('document', 'hello <!--A private note-->', 'Doc')).toThrow()
  expect(projectWork('document', '# Heading\n\n![A](images/a.png)', 'Doc').images).toEqual([
    'images/a.png',
  ])
})
