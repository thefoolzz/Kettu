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

it('omits presenter notes and refuses unscoped document content or external images', () => {
  const deck = JSON.stringify({ slides: [{ layout: 'title', title: 'Visible', notes: 'Private' }] })
  expect(JSON.stringify(projectWork('slides', deck, 'Deck'))).not.toContain('Private')
  expect(() => projectWork('document', '![no](https://example.test/private.png)', 'Doc')).toThrow()
  expect(() => projectWork('document', 'hello <!--A private note-->', 'Doc')).toThrow()
  expect(projectWork('document', '# Heading\n\n![A](images/a.png)', 'Doc').images).toEqual([
    'images/a.png',
  ])
})
