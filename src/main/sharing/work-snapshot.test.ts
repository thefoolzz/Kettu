import { it, expect } from 'vitest'
import { projectWork } from './work-snapshot'

it('exports only the visible projection of a selected article and its referenced images', () => {
  const base = { title: 'Private title', summary: 'Private summary', coverAssetId: 'other' }
  const source = JSON.stringify({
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
      wechat: {
        title: 'Post',
        summary: 'Summary',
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
      douyin: {
        title: 'Private title',
        summary: 'Private post',
        blocks: [{ id: 'four', blockId: 'intro' }],
      },
    },
  })
  const result = projectWork('article', source, 'Private fallback', 'wechat')
  expect(JSON.stringify(result)).not.toMatch(/private/i)
  expect(result.images).toEqual(['images/one.png'])
  expect(result.snapshot.blocks).toContainEqual({ kind: 'p', text: 'Public text' })
  expect(() => projectWork('article', source, 'Title', 'xiaohongshu')).toThrow()
})

it('keeps the projected list order and numbered steps in the stored reading copy', () => {
  const source = JSON.stringify({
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
  })
  expect(projectWork('article', source, 'Guide').snapshot.blocks).toEqual([
    { kind: 'p', text: '1. First' },
    { kind: 'p', text: '2. Second' },
    { kind: 'p', text: '1. Start' },
    { kind: 'p', text: '2. Finish' },
  ])
  expect(projectWork('article', source, 'Guide', 'wechat').snapshot.blocks).toEqual([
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
