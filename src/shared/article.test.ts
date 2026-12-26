import { describe, expect, it } from 'vitest'
import { parseArticle } from './article'
import { compareArticles, compareVersions } from './artifact-changes'
import { artifactLink, parseArtifactLink, resolvePlace } from './artifact-links'
import { parseArtifactPosition } from './artifact-positions'

const paragraph = { id: 'intro', type: 'paragraph', text: 'Before' }
const picture = { id: 'photo', type: 'image', assetId: 'a' }
const ref = { id: 'one', blockId: 'intro' }
const derived = {
  id: 'two',
  sourceBlockId: 'intro',
  block: { id: 'vertical', type: 'card', variant: 'stat', title: '24 hours' },
}
const channel = { title: 'Read', summary: 'A day', blocks: [ref] }
const article = {
  schemaVersion: 1,
  metadata: { title: 'Read', summary: 'One day' },
  theme: { id: 'minimal' },
  assets: [{ id: 'a', path: 'images/first.png', alt: 'First' }],
  blocks: [paragraph, picture],
  channels: { wechat: channel, xiaohongshu: channel, douyin: channel },
}
const json = (patch = {}) => JSON.stringify({ ...article, ...patch })
const withChannel = (patch = {}) => ({
  channels: { ...article.channels, douyin: { ...channel, ...patch } },
})

describe('stored article content', () => {
  it('accepts references and derived cards and keeps their sources', () => {
    const input = json(withChannel({ blocks: [ref, derived] }))
    expect(parseArticle(input)).toEqual({ article: JSON.parse(input) })
    expect(compareArticles(json(), input)).toContainEqual(
      expect.objectContaining({
        id: 'vertical',
        sourceBlockId: 'intro',
        channel: 'douyin',
        change: 'added',
      }),
    )
  })

  it.each([
    [{ schemaVersion: 2 }, 'schemaVersion'],
    [{ blocks: [paragraph, paragraph] }, 'blocks[1].id'],
    [{ blocks: [{ ...paragraph, type: 'html' }] }, 'blocks[0].type'],
    [{ blocks: [{ ...paragraph, css: 'x' }] }, 'blocks[0].css'],
    [{ assets: [{ ...article.assets[0], path: 'images/../first.png' }] }, 'assets[0].path'],
    [{ assets: [] }, 'blocks[1].assetId'],
    [{ theme: { id: 'external' } }, 'theme.id'],
    [{ theme: { id: 'minimal', blockStyles: { quote: 'fake' } } }, 'theme.blockStyles.quote'],
    [withChannel({ coverAssetId: 'x' }), 'channels.douyin.coverAssetId'],
    [withChannel({ blocks: [{ ...ref, style: 'cta' }] }), 'blocks[0].style'],
    [withChannel({ blocks: [ref, { ...ref, id: 'again' }] }), 'blocks[1].blockId'],
    [withChannel({ blocks: [{ ...ref, blockId: 'bad' }] }), 'blocks[0].blockId'],
    [
      withChannel({ blocks: [{ ...derived, sourceBlockId: undefined }] }),
      'blocks[0].sourceBlockId',
    ],
    [withChannel({ blocks: [{ ...derived, block: paragraph }] }), 'blocks[0].block.id'],
    [
      withChannel({ blocks: [{ ...derived, block: { ...picture, id: 'd', assetId: 'x' } }] }),
      'block.assetId',
    ],
    [{ publishing: { token: 'invalid' } }, 'publishing'],
  ])('refuses bad content at %s', (patch, path) => {
    expect(parseArticle(json(patch))).toMatchObject({
      problems: expect.arrayContaining([expect.stringContaining(path)]),
    })
  })

  it('distinguishes changes to text, order, assets and theme', async () => {
    expect(
      compareArticles(json(), json({ blocks: [picture, paragraph] })).map((b) => b.change),
    ).toContain('moved')
    expect(
      compareArticles(json(), json({ blocks: [{ ...paragraph, text: 'New' }] })).map(
        (b) => b.change,
      ),
    ).toEqual(['changed', 'removed'])
    expect(compareArticles(json(), json({ theme: { id: 'visual' } }))[0]?.type).toBe('theme')
    const version = (v: number) => ({
      type: 'article' as const,
      version: v,
      files: [
        { path: 'article.json', hash: 'same' },
        { path: 'images/first.png', hash: String(v) },
      ],
    })
    expect(await compareVersions(version(1), version(2), async () => json())).toMatchObject({
      kind: 'blocks',
      blocks: [{ id: 'photo', change: 'changed' }],
    })
  })

  it('round trips a block position and retains a missing link without resolving it', () => {
    const artifactId = 'art_00000000000000000000000000'
    const place = { kind: 'block', id: 'intro' } as const
    expect(parseArtifactLink(artifactLink(artifactId, place))).toEqual({ artifactId, place })
    expect(parseArtifactPosition({ place })).toEqual({ place, camera: null })
    expect(parseArtifactPosition({ place: { kind: 'block' } })).toBeNull()
    expect(parseArtifactPosition({ place: { kind: 'block', id: 1 } })).toBeNull()
    expect(resolvePlace(place, { blocks: [] })).toBeNull()
    expect(parseArtifactLink(artifactLink(artifactId, { ...place, id: '../x' }))).toBeNull()
  })
})
