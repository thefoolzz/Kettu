import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import type { ArticleDocument } from '@shared/article'
import type { MediaJob, MediaOutcome, MediaReceipt } from '@shared/media-publishing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MediaStore } from './store'
import { MediaProposals } from './proposals'
import {
  PublishingService,
  type Advance,
  type DeliveryEvents,
  type Identity,
  type MediaProvider,
} from './service'
import { projectPost, type ArticleSource, type MediaPost } from './source'
import type { Binding } from './store'

const articleId = 'art_00000000000000000000000000'
const avatar =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yZl8AAAAASUVORK5CYII='
let root = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kettu-media-service-'))
})
afterEach(async () => rm(root, { recursive: true, force: true }))

const article = {
  schemaVersion: 1,
  metadata: { title: 'A title', summary: 'A summary', coverAssetId: 'cover' },
  theme: { id: 'minimal' },
  assets: [{ id: 'cover', path: 'images/cover.png', alt: 'Cover' }],
  blocks: [
    { id: 'body', type: 'paragraph', text: 'Article body' },
    { id: 'image', type: 'image', assetId: 'cover', alt: 'Cover' },
  ],
  channels: Object.fromEntries(
    ['wechat', 'xiaohongshu', 'douyin'].map((platform) => [
      platform,
      {
        title: 'A title',
        summary: 'A summary',
        blocks: [
          { id: 'body-ref', blockId: 'body' },
          { id: 'image-ref', blockId: 'image' },
        ],
      },
    ]),
  ),
}

async function source(): Promise<ArticleSource> {
  const contentRoot = join(root, 'content')
  await mkdir(contentRoot, { recursive: true })
  const bytes = Buffer.from(JSON.stringify(article))
  const hash = createHash('sha256').update(bytes).digest('hex')
  const file = join(contentRoot, hash + '.html')
  await writeFile(file, bytes)
  const picture = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yZl8AAAAASUVORK5CYII=',
    'base64',
  )
  const imageHash = createHash('sha256').update(picture).digest('hex')
  const image = join(contentRoot, imageHash + '.html')
  await writeFile(image, picture)
  return {
    root: contentRoot,
    files: [
      { path: CONTENT_ENTRIES.article, file, size: bytes.length },
      { path: 'images/cover.png', file: image, size: picture.length },
    ],
    key: 'first',
  }
}

class Provider implements MediaProvider<'local'> {
  readonly executor = 'local'
  identity = 'wx.author'
  avatar: string | null = null
  dashboard?: Promise<Identity>
  deliveries: string[] = []
  forgotten: string[] = []
  posts: MediaPost[] = []
  receipt: MediaReceipt | null = null
  events?: DeliveryEvents
  reads: string[] = []
  deliver: (advance: Advance) => Promise<MediaOutcome> = async (advance) => {
    await advance('opening')
    await advance('filling')
    await advance('cover')
    await advance('submitting')
    return { result: 'draft_saved', draftId: '12345678901234567890' }
  }

  async login() {
    return { identity: this.identity, name: 'Author', avatar: this.avatar }
  }

  async forget(profile: string) {
    this.forgotten.push(profile)
  }

  async open() {
    return this.dashboard
  }

  async reconcile(_account: Binding, job: MediaJob) {
    this.reads.push(job.id)
    return this.receipt
  }

  async execute(_account: Binding, delivery: MediaJob, post: MediaPost, events: DeliveryEvents) {
    this.deliveries.push(delivery.id)
    this.posts.push(post)
    this.events = events
    return this.deliver(events.advance)
  }

  openEditor() {
    return false
  }
}

describe('local media publishing', () => {
  it('restores a local avatar without exposing platform identifiers or legacy handles', async () => {
    const path = join(root, 'media.json')
    const id = '00000000-0000-4000-8000-000000000001'
    const provider = new Provider()
    const account = { id, platform: 'wechat', name: 'Author', status: 'connected' }
    const legacy = {
      ...account,
      profile: '00000000-0000-4000-8000-000000000002',
      identity: provider.identity,
      handle: 'author0',
    }
    const read = () => new PublishingService(new MediaStore(path, () => {}), provider, source)
    for (const invalid of [undefined, 'https://example.com/photo', 'data:image/png;base64,AA==']) {
      await writeFile(
        path,
        JSON.stringify({ accounts: [{ ...legacy, avatar: invalid }], deliveries: [] }),
      )
      expect(await read().accounts()).toEqual([{ ...account, avatar: null }])
    }
    const service = read()
    provider.dashboard = Promise.resolve({ identity: 'other', name: 'Author', avatar })
    await service.openAccount(id)
    expect(await service.accounts()).toEqual([{ ...account, avatar: null }])
    provider.dashboard = Promise.resolve({ identity: provider.identity, name: 'Author', avatar })
    await service.openAccount(id)
    expect(await read().accounts()).toEqual([{ ...account, avatar }])
    expect(await service.login({ kind: 'reconnect', accountId: id })).toEqual({
      state: 'connected',
      account: { ...account, avatar },
    })
    expect(await read().accounts()).toEqual([{ ...account, avatar }])
  })

  it('discards a dashboard avatar that arrives after reconnecting the account', async () => {
    const provider = new Provider()
    const path = join(root, 'media.json')
    const service = new PublishingService(new MediaStore(path, () => {}), provider, source)
    const login = await service.login({ kind: 'add', platform: 'wechat' })
    if (!('account' in login)) throw new Error('Account was not added')
    const pending = Promise.withResolvers<Identity>()
    provider.dashboard = pending.promise
    const accountId = login.account.id
    const opening = service.openAccount(accountId)
    await service.login({ kind: 'reconnect', accountId })
    pending.resolve({ identity: provider.identity, name: 'Author', avatar })
    await opening
    expect(await service.accounts()).toEqual([{ ...login.account, avatar: null }])
  })

  it('pins the reviewed article and accepts repeated confirmation only once', async () => {
    const original = await source()
    let currentKey = original.key
    const provider = new Provider()
    const store = new MediaStore(join(root, 'media.json'), () => {})
    const service = new PublishingService(store, provider, async () => ({
      ...original,
      key: currentKey,
    }))
    const login = await service.login({ kind: 'add', platform: 'wechat' })
    expect(login.state).toBe('connected')
    if (!('account' in login)) throw new Error('Account was not added')

    const selection = {
      articleId,
      version: 1,
      targets: [
        { accountId: login.account.id, platform: 'wechat' as const, action: 'save_draft' as const },
      ],
    }
    const stale = await service.review(1, selection)
    expect(stale.state).toBe('ready')
    if (stale.state !== 'ready') throw new Error('Article review was not ready')
    currentKey = 'changed'
    expect(await service.confirm(1, stale.id)).toBe('changed')
    expect(provider.deliveries).toEqual([])

    currentKey = original.key
    const review = await service.review(1, selection)
    expect(review.state).toBe('ready')
    if (review.state !== 'ready') throw new Error('Article review was not ready')
    expect(
      await Promise.all([service.confirm(1, review.id), service.confirm(1, review.id)]),
    ).toEqual(['accepted', 'accepted'])
    await expect
      .poll(() => service.history(articleId))
      .toMatchObject([{ result: 'draft_saved', draftId: '12345678901234567890', version: 1 }])
    expect(provider.deliveries).toHaveLength(1)
    expect(provider.posts[0]?.parts).toEqual([{ text: 'Article body' }, { image: 0 }])
    expect((await service.review(1, selection)).state).toBe('blocked')
  })

  it('persists the submission boundary before a write and never repeats an uncertain save', async () => {
    const original = await source()
    const provider = new Provider()
    const path = join(root, 'media.json')
    const service = new PublishingService(
      new MediaStore(path, () => {}),
      provider,
      async () => original,
    )
    const login = await service.login({ kind: 'add', platform: 'wechat' })
    if (!('account' in login)) throw new Error('Account was not added')
    const selection = {
      articleId,
      version: 1,
      targets: [
        { accountId: login.account.id, platform: 'wechat' as const, action: 'save_draft' as const },
      ],
    }
    const restored: string[] = []
    const readAfterCrash = async () => {
      const row = await new MediaStore(path, () => {}).run((state) => state.deliveries[0]!)
      restored.push(row.result)
    }
    provider.deliver = async (advance) => {
      await advance('opening')
      await advance('filling')
      await readAfterCrash()
      await advance('cover')
      await advance('submitting')
      await readAfterCrash()
      throw new Error('Lost reply')
    }
    const review = await service.review(1, selection)
    if (review.state !== 'ready') throw new Error('Review not ready')
    expect(await service.confirm(1, review.id)).toBe('accepted')
    await expect.poll(() => service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    expect(restored).toEqual(['fill_failed', 'unknown'])
    expect((await service.review(1, selection)).state).toBe('blocked')
    expect(await service.confirm(1, review.id)).toBe('accepted')
    expect(provider.deliveries).toHaveLength(1)

    const id = provider.deliveries[0]!
    provider.receipt = { result: 'draft_saved', draftId: '0' }
    await service.verify(id)
    expect(await service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    provider.receipt = { result: 'submitted' }
    await service.verify(id)
    expect(await service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    provider.receipt = { result: 'draft_saved', draftId: '12345678901234567890' }
    await service.verify(id)
    const restoredService = new PublishingService(
      new MediaStore(path, () => {}),
      provider,
      async () => original,
    )
    expect(await restoredService.history(articleId)).toMatchObject([
      { id, result: 'draft_saved', draftId: provider.receipt.draftId },
    ])
    expect(provider.reads).toEqual([id, id, id])
    expect(provider.deliveries).toEqual([id])
  })

  it('rejects an undeclared public action before reading the article or opening an editor', async () => {
    const provider = new Provider()
    const service = new PublishingService(
      new MediaStore(join(root, 'media.json'), () => {}),
      provider,
      async () => {
        throw new Error('An unsupported action must not read the source')
      },
    )
    for (const platform of ['wechat', 'douyin'] as const) {
      const login = await service.login({ kind: 'add', platform })
      if (!('account' in login)) throw new Error('Account was not added')
      const review = await service.review(1, {
        articleId,
        version: 1,
        targets: [{ accountId: login.account.id, platform, action: 'publish' }],
      })
      expect(review.state).toBe('blocked')
    }
    expect(provider.deliveries).toEqual([])
  })

  it('accepts a late submission receipt only for a confirmed public post', async () => {
    const provider = new Provider()
    provider.deliver = async (advance) => {
      await advance('opening')
      await advance('filling')
      await advance('submitting')
      return { result: 'unknown' }
    }
    const original = await source()
    const path = join(root, 'media.json')
    const service = new PublishingService(
      new MediaStore(path, () => {}),
      provider,
      async () => original,
    )
    const login = await service.login({ kind: 'add', platform: 'xiaohongshu' })
    if (!('account' in login)) throw new Error('Account was not added')
    const review = await service.review(1, {
      articleId,
      version: 1,
      targets: [{ accountId: login.account.id, platform: 'xiaohongshu', action: 'publish' }],
    })
    if (review.state !== 'ready') throw new Error('Review not ready')
    await service.confirm(1, review.id)
    await expect.poll(() => service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    const id = provider.deliveries[0]!
    provider.receipt = { result: 'draft_saved', draftId: '123' }
    await service.verify(id)
    expect(await service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    provider.receipt = { result: 'submitted' }
    await service.verify(id)
    const saved = await new MediaStore(path, () => {}).run((state) => state.deliveries)
    expect(saved).toMatchObject([{ id, result: 'submitted' }])
    expect(provider.deliveries).toEqual([id])
  })

  it('stores a transient receipt once and ignores evidence from a replaced profile', async () => {
    const provider = new Provider()
    provider.deliver = async (advance) => {
      await advance('opening')
      await advance('filling')
      await advance('submitting')
      return { result: 'unknown' }
    }
    const original = await source()
    const path = join(root, 'media.json')
    const service = new PublishingService(
      new MediaStore(path, () => {}),
      provider,
      async () => original,
    )
    const login = await service.login({ kind: 'add', platform: 'xiaohongshu' })
    if (!('account' in login)) throw new Error('Account was not added')
    const accountId = login.account.id
    const submit = async (version: number) => {
      const review = await service.review(1, {
        articleId,
        version,
        targets: [{ accountId, platform: 'xiaohongshu', action: 'publish' }],
      })
      if (review.state !== 'ready') throw new Error('Review not ready')
      await service.confirm(1, review.id)
      await expect.poll(async () => (await service.history(articleId))[0]?.result).toBe('unknown')
      return provider.events!
    }
    const first = await submit(1)
    const second = await submit(2)
    expect(await first.receiptReady({ result: 'draft_saved', draftId: '123' })).toBe(false)
    expect(await first.receiptReady({ result: 'submitted' })).toBe(true)
    expect(await first.receiptReady({ result: 'submitted' })).toBe(false)
    expect((await service.login({ kind: 'reconnect', accountId })).state).toBe('connected')
    expect(await second.receiptReady({ result: 'submitted' })).toBe(false)
    expect(provider.reads).toEqual([])
    const saved = await new MediaStore(path, () => {}).run((state) => state.deliveries)
    expect(saved).toMatchObject([
      { version: 2, result: 'unknown' },
      { version: 1, result: 'submitted' },
    ])
  })

  it('cannot turn a post-submission failure into permission to send again', async () => {
    const provider = new Provider()
    provider.deliver = async (advance) => {
      await advance('opening')
      await advance('filling')
      await advance('cover')
      await advance('submitting')
      return { result: 'unavailable' }
    }
    const original = await source()
    const service = new PublishingService(
      new MediaStore(join(root, 'media.json'), () => {}),
      provider,
      async () => original,
    )
    const login = await service.login({ kind: 'add', platform: 'wechat' })
    if (!('account' in login)) throw new Error('Account was not added')
    const selection = {
      articleId,
      version: 1,
      targets: [
        { accountId: login.account.id, platform: 'wechat' as const, action: 'save_draft' as const },
      ],
    }
    const review = await service.review(1, selection)
    if (review.state !== 'ready') throw new Error('Review not ready')
    await service.confirm(1, review.id)
    await expect.poll(() => service.history(articleId)).not.toMatchObject([{ result: 'running' }])
    expect(await service.history(articleId)).toMatchObject([{ result: 'unknown' }])
    expect((await service.review(1, selection)).state).toBe('blocked')
  })

  it('includes the social preview summary without repeating its lead paragraph', async () => {
    const document = JSON.parse(JSON.stringify(article)) as ArticleDocument
    const picture = { type: 'image/png', bytes: Buffer.from('image') }
    const post = await projectPost(document, 'xiaohongshu', async () => picture)
    expect(post?.parts).toEqual([{ text: 'A summary' }, { text: 'Article body' }])
    document.channels.xiaohongshu.summary = 'Article body'
    const matchingLead = await projectPost(document, 'xiaohongshu', async () => picture)
    expect(matchingLead?.parts).toEqual([{ text: 'Article body' }])
  })

  it('rejects reconnecting an account as a different identity', async () => {
    const provider = new Provider()
    const service = new PublishingService(
      new MediaStore(join(root, 'media.json'), () => {}),
      provider,
      async () => source(),
    )
    const login = await service.login({ kind: 'add', platform: 'wechat' })
    if (!('account' in login)) throw new Error('Account was not added')
    const profile = (await service.accounts())[0]!.id
    provider.identity = 'wx.someone-else'
    expect(await service.login({ kind: 'reconnect', accountId: profile })).toEqual({
      state: 'identity_mismatch',
    })
    expect((await service.accounts()).map((account) => account.id)).toEqual([profile])
    expect(provider.forgotten).toHaveLength(1)
  })
})

describe('agent media approval boundary', () => {
  async function setup() {
    const provider = new Provider()
    provider.avatar = avatar
    const original = await source()
    const service = new PublishingService(
      new MediaStore(join(root, 'media.json'), () => {}),
      provider,
      async () => original,
    )
    const result = await service.login({ kind: 'add', platform: 'wechat' })
    if (!('account' in result)) throw new Error('Missing account')
    const accountId = result.account.id
    const input = {
      articleId,
      version: 1,
      targets: [{ accountId, platform: 'wechat' as const, action: 'save_draft' as const }],
    }
    const proposals = new MediaProposals(service, () => {})
    const request = () => proposals.run(7, 'local', { name: 'request_media_publish', input })
    const card = async () => {
      await expect.poll(() => proposals.pending(7, 'local')).not.toBeNull()
      return proposals.pending(7, 'local')!
    }
    return { service, proposals, request, card, provider, input, original, accountId }
  }

  it('shares one approval across retries, keeps private account data local and dispatches once', async () => {
    const { proposals, service, request, card, input, accountId, provider } = await setup()
    expect(await proposals.run(7, 'local', { name: 'list_media_accounts', input: {} })).toEqual({
      accounts: [{ id: accountId, name: 'Author', platform: 'wechat', status: 'connected' }],
    })
    expect(await proposals.run(7, 'local', { name: 'prepare_media_publish', input })).toMatchObject(
      {
        state: 'ready',
        targets: [{ name: 'Author', imageCount: 1, cover: 'selected' }],
      },
    )
    expect(proposals.pending(7, 'local')).toBeNull()
    const first = request()
    const second = request()
    const { id } = await card()
    expect(proposals.pending(8, 'local')).toBeNull()
    expect(await proposals.decide(8, 'local', id, true)).toBe('changed')
    expect(await service.confirm(1, id)).toBe('changed')
    expect(await proposals.decide(7, 'other', id, true)).toBe('changed')
    expect(await proposals.decide(7, 'local', id, 'true')).toBe('changed')
    expect(provider.deliveries).toEqual([])
    expect(await proposals.decide(7, 'local', id, true)).toBe('accepted')
    expect(await Promise.all([first, second])).toEqual(
      Array(2).fill({ state: 'accepted', requestId: id }),
    )
    expect(await proposals.decide(7, 'local', id, true)).toBe('changed')
    await expect
      .poll(() =>
        proposals.run(7, 'local', {
          name: 'get_media_publish_status',
          input: { articleId, requestId: id },
        }),
      )
      .toMatchObject({ state: 'finished', deliveries: [{ result: 'draft_saved' }] })
    const history = await proposals.run(7, 'local', {
      name: 'list_media_publish_history',
      input: { articleId },
    })
    expect(history).toMatchObject({ deliveries: [{ requestId: id, result: 'draft_saved' }] })
    expect(JSON.stringify(history)).not.toContain('draftId')
    expect(provider.deliveries).toHaveLength(1)
  })

  it('keeps a declined request declined even if a caller retries after its wait elapsed', async () => {
    const { proposals, request, card, provider } = await setup()
    const first = request()
    const { id } = await card()
    await proposals.decide(7, 'local', id, false)
    expect(await first).toMatchObject({ state: 'declined' })
    expect(await request()).toMatchObject({ state: 'declined' })
    expect(proposals.pending(7, 'local')).toBeNull()
    expect(provider.deliveries).toEqual([])
  })

  it('cancels an unanswered review only when its original window closes', async () => {
    const { proposals, request, card, provider } = await setup()
    const waiting = request()
    const { id } = await card()
    proposals.windowClosed(8)
    expect(proposals.pending(7, 'local')?.id).toBe(id)
    proposals.windowClosed(7)
    expect(await waiting).toMatchObject({ state: 'cancelled' })
    expect(proposals.pending(7, 'local')).toBeNull()
    expect(await proposals.decide(7, 'local', id, true)).toBe('changed')
    expect(provider.deliveries).toEqual([])
  })

  it('invalidates approvals on source changes, account changes and session exit', async () => {
    const { service, proposals, provider, request, card, original, accountId } = await setup()
    const status = (requestId: string) =>
      proposals.run(7, 'local', {
        name: 'get_media_publish_status',
        input: { articleId, requestId },
      })
    const stale = request()
    const a = await card()
    expect(await status(a.id)).toMatchObject({ state: 'pending' })
    original.key = 'revised'
    expect(await proposals.decide(7, 'local', a.id, true)).toBe('changed')
    expect(await stale).toMatchObject({ state: 'changed' })
    expect(await status(a.id)).toMatchObject({ state: 'changed', requestId: a.id })
    const fresh = request()
    const b = await card()
    expect(b.id).not.toBe(a.id)
    await service.login({ kind: 'reconnect', accountId })
    expect(await proposals.decide(7, 'local', b.id, true)).toBe('changed')
    expect(await fresh).toMatchObject({ state: 'changed' })
    expect(await status(b.id)).toMatchObject({ state: 'changed', requestId: b.id })
    const stopped = request()
    const c = await card()
    proposals.end('local')
    expect(await stopped).toMatchObject({ state: 'cancelled' })
    expect(await proposals.decide(7, 'local', c.id, true)).toBe('changed')
    expect(provider.deliveries).toEqual([])
  })

  it('rejects unsupported actions and unreadable pictures before offering approval', async () => {
    const { proposals, provider, request, input, original } = await setup()
    await expect(
      proposals.run(7, 'local', {
        name: 'request_media_publish',
        input: {
          ...input,
          targets: [{ ...input.targets[0]!, action: 'publish' }],
        },
      }),
    ).rejects.toThrow(/Unsupported/)
    await writeFile(original.files[1]!.file, 'different')
    expect(await request()).toMatchObject({ state: 'invalid_content' })
    expect(proposals.pending(7, 'local')).toBeNull()
    expect(provider.deliveries).toEqual([])
  })
})
