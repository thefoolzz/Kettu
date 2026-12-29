import { randomUUID } from 'node:crypto'
import {
  blocksDelivery,
  isPublishingPlatform,
  mediaActions,
  type MediaAccount,
  type MediaDelivery,
  type MediaExecutor,
  type MediaJob,
  type MediaLogin,
  type MediaLoginResult,
  type MediaPlatform,
  type MediaReceipt,
  type MediaReview,
  type MediaPreview,
  type MediaProposal,
  type MediaSelection,
  type MediaStage,
  type PublishingPlatform,
} from '@shared/media-publishing'
import type { DeliveryDriver } from './driver'
import { cachedAvatar } from './avatar'
import { canReconcile, checkedOutcome, closedEditor, stages } from './lifecycle'
import { snapshot, type ArticleSource, type MediaPost, type PostImage } from './source'
import { MediaStore, type Binding, type ArticleDelivery } from './store'
import { receiptFor } from './validation'

export const REVIEW_TTL = 10 * 60_000

export type Identity = Pick<Binding, 'identity' | 'name' | 'avatar'>
export type Advance = (stage: Exclude<MediaStage, 'preparing'>) => Promise<void>

export interface DeliveryEvents {
  advance: Advance
  editorClosed(): void
  receiptReady(receipt: MediaReceipt): Promise<boolean>
}

export interface MediaProvider<E extends MediaExecutor> {
  readonly executor: E
  login(platform: MediaPlatform, profile: string): Promise<Identity | 'cancelled' | 'unavailable'>
  forget(profile: string): Promise<void>
  open(account: Binding, delivery?: MediaDelivery): Promise<Identity | 'expired' | undefined>
  readonly drivers: readonly DeliveryDriver[]
}

function accountInfo({ id, platform, name, avatar, status, favorite }: Binding): MediaAccount {
  return { id, platform, name, avatar, status, ...(favorite && { favorite }) }
}

interface Review {
  id: string
  sourceKey: string
  selection: MediaSelection
  destinations: Destination[]
  hashes: Map<PublishingPlatform, string>
  cards: ReadonlyMap<string, PostImage>
  timer?: ReturnType<typeof setTimeout>
  expires: number
}

type Source = (id: string, version: number) => Promise<ArticleSource | null>

interface Destination {
  account: Binding
  driver: DeliveryDriver
}

function check(
  selection: MediaSelection,
  accounts: Binding[],
  deliveries: ArticleDelivery[],
  drivers: readonly DeliveryDriver[],
  hashes?: Map<PublishingPlatform, string>,
) {
  const matched: Destination[] = []
  for (const target of selection.targets) {
    if (
      !isPublishingPlatform(target.platform) ||
      !mediaActions(target.platform).includes(target.action)
    )
      return 'blocked'
    const account = accounts.find((a) => a.id === target.accountId)
    if (!account || account.platform !== target.platform || account.status !== 'connected')
      return 'changed'
    for (const row of deliveries) {
      if (row.accountId !== account.id) continue
      if (
        ((row.articleId === selection.articleId && row.version === selection.version) ||
          (row.postHash && row.postHash === hashes?.get(target.platform))) &&
        blocksDelivery(row.result)
      )
        return 'blocked'
      if (row.result === 'running' || row.result === 'editor_ready') return 'busy'
    }
    const driver = drivers.find((candidate) => candidate.supports(account, target))
    if (!driver) return 'blocked'
    matched.push({ account, driver })
  }
  return matched
}

export class PublishingService {
  private readonly reviews = new Map<number | symbol, Review>()
  private readonly checking = new Map<number, symbol>()
  private signingIn = false

  constructor(
    private readonly store: MediaStore,
    private readonly provider: MediaProvider<MediaExecutor>,
    private readonly source: Source,
  ) {}

  accounts() {
    return this.store.run((state) => state.accounts.map(accountInfo))
  }

  setFavorite(id: string, favorite: boolean) {
    return this.store.run(({ accounts }) => {
      const account = accounts.find((a) => a.id === id)
      if (!account) throw new Error('Account unavailable')
      if (favorite) account.favorite = true
      else delete account.favorite
    }, true)
  }

  async login(
    request: MediaLogin,
    confirm?: (
      identity: Pick<Identity, 'name' | 'avatar'>,
      platform: MediaPlatform,
    ) => Promise<boolean>,
  ): Promise<MediaLoginResult> {
    if (this.signingIn) return { state: 'busy' }
    this.signingIn = true
    const profile = randomUUID()
    let kept = false
    try {
      const original =
        request.kind === 'reconnect'
          ? await this.store.run((state) => state.accounts.find((a) => a.id === request.accountId))
          : undefined
      const platform = request.kind === 'add' ? request.platform : original?.platform
      if (!platform) return { state: 'unavailable' }
      const signedIn = await this.provider.login(platform, profile)
      if (typeof signedIn === 'string') return { state: signedIn }
      if (original && original.identity !== signedIn.identity) return { state: 'identity_mismatch' }
      if (
        confirm &&
        !(await confirm({ name: signedIn.name, avatar: cachedAvatar(signedIn.avatar) }, platform))
      )
        return { state: 'cancelled' }
      let replaced: string | undefined
      const outcome = await this.store.run<MediaLoginResult>((state) => {
        const existing = state.accounts.find(
          (a) => a.platform === platform && a.identity === signedIn.identity,
        )
        if (original && existing?.profile !== original.profile) return { state: 'unavailable' }
        if (
          existing &&
          state.deliveries.some(
            (d) =>
              d.accountId === existing.id &&
              (d.result === 'running' || d.result === 'editor_ready'),
          )
        )
          return { state: 'busy' }
        const account: Binding = {
          id: existing?.id ?? randomUUID(),
          ...(existing?.favorite && { favorite: true }),
          profile,
          platform,
          identity: signedIn.identity,
          name: signedIn.name,
          avatar: cachedAvatar(signedIn.avatar) ?? existing?.avatar ?? null,
          status: 'connected',
        }
        if (existing) {
          replaced = existing.profile
          Object.assign(existing, account)
        } else state.accounts.push(account)
        return {
          state: existing && !original ? 'existing' : 'connected',
          account: accountInfo(account),
        }
      }, true)
      kept = 'account' in outcome
      if (replaced) await this.provider.forget(replaced)
      return outcome
    } finally {
      this.signingIn = false
      if (!kept) await this.provider.forget(profile)
    }
  }

  async remove(id: string) {
    const removed = await this.store.run((state) => {
      if (state.deliveries.some((d) => d.accountId === id && d.result === 'running'))
        throw new Error('Account in use')
      const account = state.accounts.find((a) => a.id === id)
      state.accounts = state.accounts.filter((a) => a.id !== id)
      for (const row of state.deliveries)
        if (row.accountId === id && row.result === 'editor_ready')
          row.result = closedEditor(row.action)
      return account
    }, true)
    if (removed) await this.provider.forget(removed.profile)
  }

  async openAccount(id: string) {
    // Start on the checked partition, then release the queue while the dashboard loads.
    const { account, dashboard } = await this.store.run(({ accounts, deliveries }) => {
      const account = accounts.find((a) => a.id === id)
      if (!account || deliveries.some((d) => d.accountId === id && d.result === 'running'))
        throw new Error('Account unavailable')
      return { account, dashboard: this.provider.open(account) }
    })
    const user = await dashboard
    if (user === 'expired') {
      await this.store.run(({ accounts }) => {
        const current = accounts.find((a) => a.id === id && a.profile === account.profile)
        if (current) current.status = 'expired'
      }, true)
      return
    }
    if (!user || user.identity !== account.identity) return
    const avatar = cachedAvatar(user.avatar)
    if (!avatar || avatar === account.avatar) return
    await this.store.run(({ accounts }) => {
      const current = accounts.find((a) => a.id === id && a.profile === account.profile)
      if (current) current.avatar = avatar
    }, true)
  }

  async review(owner: number, selection: MediaSelection): Promise<MediaReview> {
    this.discard(owner)
    const request = Symbol()
    this.checking.set(owner, request)
    try {
      const result = await this.inspect(selection, request)
      if (this.checking.get(owner) !== request) return { state: 'changed' }
      if (result.state !== 'ready') return result
      const review = this.reviews.get(request)!
      this.reviews.delete(request)
      this.reviews.set(owner, review)
      review.timer = setTimeout(() => this.discard(owner), REVIEW_TTL)
      review.timer.unref()
      return { state: 'ready', ...result.proposal }
    } finally {
      this.discard(request)
      if (this.checking.get(owner) === request) this.checking.delete(owner)
    }
  }

  // A symbol cannot be supplied by a renderer's numeric window id. Only the desktop
  // proposal that owns it may consume this review, even if an agent knows its id.
  async inspect(selection: MediaSelection, owner?: symbol) {
    const initial = await this.store.run((state) =>
      check(selection, state.accounts, state.deliveries, this.provider.drivers),
    )
    if (!Array.isArray(initial)) return { state: initial } as const
    const { articleId, version, targets } = selection
    const source = await this.source(articleId, version)
    if (!source) return { state: 'changed' } as const
    // Rendering a card should not hold the account queue or delay persisting a receipt.
    const { posts, hashes, issues, stale, cards } = await snapshot(
      source,
      new Set(targets.map((target) => target.platform)),
    )
    const invalid = targets.find((target) => issues[target.platform])
    if (invalid) return { state: 'invalid_content', platform: invalid.platform, issues } as const
    return this.store.run((state) => {
      const destinations = check(
        selection,
        state.accounts,
        state.deliveries,
        this.provider.drivers,
        hashes,
      )
      if (!Array.isArray(destinations)) return { state: destinations } as const
      const previews: MediaPreview[] = []
      const copy: MediaProposal['copy'] = {}
      for (const [index, target] of targets.entries()) {
        const post = posts.get(target.platform)!
        copy[target.platform] ??= {
          summary: post.summary,
          parts: post.parts.map((part) => ('text' in part ? part.text : part.image + 1)),
        }
        const manual =
          target.platform === 'wechat' &&
          !post.parts.some((part) => 'image' in part && part.image === post.cover)
        previews.push({
          ...target,
          name: destinations[index]!.account.name,
          title: post.title,
          imageCount: post.images.length,
          ...(stale.includes(target.platform) && { sourceChanged: true }),
          ...(target.action === 'publish' &&
            state.deliveries.some(
              (row) =>
                row.accountId === target.accountId &&
                row.result === 'editor_closed' &&
                row.postHash === hashes.get(target.platform),
            ) && { checkPrevious: true }),
          cover: manual ? 'manual' : post.cover === null ? 'first_image' : 'selected',
        })
      }
      const id = randomUUID()
      if (owner)
        this.reviews.set(owner, {
          id,
          destinations,
          hashes,
          cards,
          selection,
          sourceKey: source.key,
          expires: Date.now() + REVIEW_TTL,
        })
      return {
        state: 'ready',
        proposal: { id, articleId, version, targets: previews, copy },
      } as const
    })
  }

  discard(owner: number | symbol) {
    clearTimeout(this.reviews.get(owner)?.timer)
    if (typeof owner === 'number') this.checking.delete(owner)
    this.reviews.delete(owner)
  }

  async confirm(owner: number | symbol, id: string) {
    const work = await this.store.run(async (state) => {
      if (state.deliveries.some((d) => d.reviewId === id)) return 'accepted' as const
      const review = this.reviews.get(owner)
      if (!review || review.id !== id || review.expires < Date.now()) return 'changed' as const
      this.discard(owner)
      const { selection } = review
      const destinations = check(
        selection,
        state.accounts,
        state.deliveries,
        this.provider.drivers,
        review.hashes,
      )
      if (!Array.isArray(destinations)) return destinations
      if (
        destinations.some(
          ({ account, driver }, i) =>
            account.profile !== review.destinations[i]!.account.profile ||
            driver !== review.destinations[i]!.driver,
        )
      )
        return 'changed' as const
      const { articleId, version, targets } = selection
      const source = await this.source(articleId, version)
      if (!source || source.key !== review.sourceKey) return 'changed' as const
      const { posts, hashes } = await snapshot(
        source,
        new Set(targets.map((t) => t.platform)),
        review.cards,
      )
      if (
        targets.some(
          ({ platform }) =>
            !posts.has(platform) || hashes.get(platform) !== review.hashes.get(platform),
        )
      )
        return 'changed' as const
      if ((await this.source(articleId, version))?.key !== review.sourceKey)
        return 'changed' as const
      const jobs = targets.map((target, i) => ({
        driver: destinations[i]!.driver.kind,
        postHash: hashes.get(target.platform)!,
        ...target,
        id: randomUUID(),
        reviewId: id,
        articleId,
        version,
        createdAt: Date.now(),
        name: destinations[i]!.account.name,
      }))
      const rows = jobs.map((job): ArticleDelivery => ({
        ...job,
        result: 'running',
        stage: 'preparing',
      }))
      state.deliveries.unshift(...rows)
      return { jobs, destinations, posts }
    }, true)
    if (typeof work === 'string') return work
    // All rows are durable before the first editor opens. One failed target cannot replay siblings.
    void this.dispatch(work.jobs, work.destinations, work.posts)
    return 'accepted' as const
  }

  private events(job: MediaJob, profile: string): DeliveryEvents {
    return {
      advance: (stage) =>
        this.store.run(({ deliveries }) => {
          const row = deliveries.find((d) => d.id === job.id)
          if (!row || row.result !== 'running') throw new Error('Inactive delivery')
          const steps = stages[job.action]
          if (steps[steps.indexOf(row.stage) + 1] !== stage)
            throw new Error('Invalid delivery transition')
          row.stage = stage
        }, true),
      editorClosed: () => {
        void this.editorClosed(job.id).catch(() => {})
      },
      receiptReady: (receipt) => this.recordReceipt(job.id, profile, receipt),
    }
  }

  private async dispatch(
    jobs: (MediaJob & Pick<ArticleDelivery, 'driver'>)[],
    destinations: Destination[],
    posts: Map<PublishingPlatform, MediaPost>,
  ) {
    for (const [index, job] of jobs.entries()) {
      const post = posts.get(job.platform)
      if (!post) continue
      const { account: binding, driver } = destinations[index]!
      const outcome = await driver
        .execute(binding, job, post, this.events(job, binding.profile))
        .catch(() => null)
      await this.store
        .run((state) => {
          const at = state.deliveries.findIndex((d) => d.id === job.id)
          const entry = state.deliveries[at]
          if (!entry || entry.result !== 'running') return
          const receipt = checkedOutcome(job.action, entry.stage, outcome)
          state.deliveries[at] = { ...job, ...receipt }
          const account = state.accounts.find((a) => a.id === job.accountId)
          if (account && receipt.result === 'expired') account.status = 'expired'
        }, true)
        .catch(() => {
          // The durable running row remains a barrier if even the receipt could not be stored.
        })
    }
  }

  history(articleId: string) {
    return this.store.run((state) =>
      state.deliveries
        .filter((d) => d.articleId === articleId)
        .map(({ driver, postHash, ...row }) => {
          void driver
          void postHash
          return row
        }),
    )
  }

  private async editorClosed(id: string) {
    await this.store.run((state) => {
      const row = state.deliveries.find((d) => d.id === id)
      if (row?.result === 'editor_ready') row.result = closedEditor(row.action)
    }, true)
  }

  async openEditor(id: string) {
    const ready = await this.store.run((state) =>
      state.deliveries.find((d) => d.id === id && d.result === 'editor_ready'),
    )
    if (!ready) return false
    if (this.provider.drivers.find((d) => d.kind === ready.driver)?.openEditor?.(id)) return true
    await this.editorClosed(id)
    return false
  }

  private async reconcile(id: string): Promise<boolean> {
    const pending = await this.store.run(({ accounts, deliveries }) => {
      const row = deliveries.find((d) => d.id === id)
      if (!row || !canReconcile(row)) return
      const account = accounts.find((a) => a.id === row.accountId && a.platform === row.platform)
      if (account) return { account, row }
    })
    if (!pending) return false
    const { account, row: job } = pending
    // Never reroute a write when the original driver or its receipt is missing.
    const driver = this.provider.drivers.find((d) => d.kind === job.driver)
    const receipt = await driver?.reconcile(account, job)
    return receipt ? this.recordReceipt(id, account.profile, receipt) : false
  }

  // The original editor may show a receipt only once. Never read it again to persist it.
  private recordReceipt(id: string, profile: string, value: MediaReceipt) {
    return this.store.run(({ accounts, deliveries }) => {
      const index = deliveries.findIndex((d) => d.id === id)
      const row = deliveries[index]
      if (
        !row ||
        !canReconcile(row) ||
        !accounts.some(
          (a) => a.id === row.accountId && a.platform === row.platform && a.profile === profile,
        )
      )
        return false
      const receipt = receiptFor(row.action, value)
      if (!receipt) return false
      deliveries[index] = { ...row, ...receipt }
      return true
    }, true)
  }

  async verify(id: string) {
    if (await this.reconcile(id)) return
    await this.store.run(({ accounts, deliveries }) => {
      const row = deliveries.find((d) => d.id === id)
      const account = accounts.find((a) => a.id === row?.accountId)
      if (!account || !row || !['unknown', 'submitted', 'draft_saved'].includes(row.result))
        throw new Error('Receipt unavailable')
      return this.provider.open(account, row)
    })
  }
}
