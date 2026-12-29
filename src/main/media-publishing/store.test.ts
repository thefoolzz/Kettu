import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MediaStore } from './store'

let root = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kettu-media-store-'))
})
afterEach(async () => rm(root, { recursive: true, force: true }))

describe('media delivery recovery', () => {
  it('keeps draft receipts and only allows another attempt before submission', async () => {
    const file = join(root, 'media.json')
    const shared = {
      id: '00000000-0000-4000-8000-000000000001',
      reviewId: '00000000-0000-4000-8000-000000000002',
      articleId: 'art_00000000000000000000000000',
      version: 1,
      name: 'Author',
      accountId: '00000000-0000-4000-8000-000000000003',
      createdAt: Date.now(),
      platform: 'xiaohongshu',
      result: 'running',
    }
    await writeFile(
      file,
      JSON.stringify({
        accounts: [
          {
            id: shared.accountId,
            profile: '00000000-0000-4000-8000-000000000004',
            identity: 'xhs.author',
            name: 'Author',
            handle: 'xhs.author',
            platform: 'xiaohongshu',
            status: 'connected',
          },
        ],
        deliveries: [
          { ...shared, action: 'publish', stage: 'submitting' },
          {
            ...shared,
            id: '00000000-0000-4000-8000-000000000005',
            reviewId: '00000000-0000-4000-8000-000000000006',
            action: 'fill_editor',
            stage: 'filling',
          },
          ...['preparing', 'opening', 'filling', 'cover', 'submitting'].map((stage, index) => ({
            ...shared,
            id: `00000000-0000-4000-8000-00000000001${index}`,
            platform: 'wechat',
            action: 'save_draft',
            stage,
          })),
          {
            ...shared,
            id: '00000000-0000-4000-8000-000000000020',
            platform: 'wechat',
            action: 'save_draft',
            result: 'draft_saved',
            draftId: '12345678901234567890',
          },
        ],
      }),
    )
    const store = new MediaStore(file, () => {})
    const rows = await store.run((state) => state.deliveries)
    expect(rows.map((row) => row.result)).toEqual([
      'unknown',
      'editor_closed',
      'unavailable',
      'editor_failed',
      'fill_failed',
      'cover_failed',
      'unknown',
      'draft_saved',
    ])
    expect(rows.at(-1)).toMatchObject({ draftId: '12345678901234567890', driver: 'web' })
    const saved = rows.at(-1)
    await writeFile(
      file,
      JSON.stringify({ accounts: [], deliveries: [{ ...saved, driver: 'unknown' }] }),
    )
    const invalidDriver = new MediaStore(file, () => {})
    await expect(invalidDriver.run((state) => state.deliveries)).rejects.toThrow(
      'Invalid media driver',
    )
    for (const draftId of [undefined, '0', 'invalid', 'https://example.com/']) {
      await writeFile(file, JSON.stringify({ accounts: [], deliveries: [{ ...saved, draftId }] }))
      const invalid = new MediaStore(file, () => {})
      await expect(invalid.run((state) => state.deliveries)).rejects.toThrow(
        'Invalid media receipt',
      )
    }
  })
})

describe('video delivery recovery', () => {
  it('keeps an interrupted submission uncertain and rejects invalid video jobs', async () => {
    const file = join(root, 'media.json')
    const row = {
      id: '00000000-0000-4000-8000-000000000001',
      reviewId: '00000000-0000-4000-8000-000000000002',
      accountId: '00000000-0000-4000-8000-000000000003',
      name: 'Author',
      title: 'Video',
      createdAt: Date.now(),
      videoHash: 'a'.repeat(64),
      platform: 'bilibili',
      action: 'publish',
      result: 'running',
      stage: 'submitting',
    }
    const read = async (extra = {}) => {
      await writeFile(file, JSON.stringify({ accounts: [], deliveries: [{ ...row, ...extra }] }))
      const store = new MediaStore(file, () => {})
      await store.run((state) => expect(state.deliveries).toEqual([]), true)
      return JSON.parse(await readFile(file, 'utf8')).deliveries[0]
    }
    await expect(read()).resolves.toMatchObject({ result: 'unknown', videoHash: row.videoHash })
    await expect(read({ result: 'editor_ready' })).resolves.toMatchObject({ result: 'unknown' })
    await expect(read({ result: 'editor_ready', action: 'fill_editor' })).resolves.toMatchObject({
      result: 'editor_closed',
    })
    await expect(read({ action: 'save_draft' })).rejects.toThrow()
    await expect(read({ videoHash: '/tmp/file.mp4' })).rejects.toThrow()
    await expect(read({ platform: 'wechat' })).rejects.toThrow()
  })
})
