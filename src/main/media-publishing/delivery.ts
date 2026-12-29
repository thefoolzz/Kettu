import { setTimeout as delay } from 'node:timers/promises'
import {
  mediaActions,
  type MediaJob,
  type MediaOutcome,
  type MediaReceipt,
} from '@shared/media-publishing'
import type { Advance } from './service'
import type { MediaPost } from './source'
import type { Binding } from './store'
import { creatorUrl } from './validation'
import type { CreatorWindow } from './window'

const CHUNK_BYTES = 192 * 1024

/** One confirmed destination, one editor. The adapter never advances the durable stage. */
export class LocalDelivery {
  private awaitingReceipt = false

  constructor(
    readonly page: CreatorWindow,
    readonly account: Binding,
    readonly job: MediaJob,
  ) {}

  private async checkAccount(): Promise<MediaOutcome | null> {
    const deadline = Date.now() + 6500
    let user = await this.page.getIdentity()
    while (!user && this.page.url && Date.now() < deadline) {
      await Promise.race([this.page.closed, delay(200)])
      user = await this.page.getIdentity()
    }
    if (!user) return { result: 'unavailable' }
    if (user === 'expired' || user.identity !== this.account.identity) return { result: 'expired' }
    return null
  }

  private async fill(post: MediaPost) {
    for (const [index, image] of post.images.entries()) {
      for (let start = 0; start < image.bytes.length; start += CHUNK_BYTES) {
        const bytes = image.bytes.toString('base64', start, start + CHUNK_BYTES)
        await this.page.edit('chunk', { index, bytes })
      }
    }
    return this.page.edit('fill', {
      title: post.title,
      summary: post.summary,
      types: post.images.map((img) => img.type),
      parts: post.parts,
      caption: post.parts.flatMap((part) => ('text' in part ? [part.text] : [])).join('\n\n'),
    })
  }

  async execute(post: MediaPost, advance: Advance): Promise<MediaOutcome> {
    const { page, account, job } = this
    const adapter = page.editorAdapter
    if (
      account.id !== job.accountId ||
      account.platform !== job.platform ||
      !mediaActions(job.platform).includes(job.action) ||
      !post.title.trim() ||
      !adapter.validate(post)
    )
      return { result: 'invalid_content' }

    await page.load()
    const user = await this.checkAccount()
    if (user) return user
    await advance('opening')
    await adapter.prepare(page)
    if (!creatorUrl(adapter, page.url) || !adapter.isEditor(page.url))
      return { result: 'editor_failed' }
    const author = await this.checkAccount()
    if (author) return author.result === 'unavailable' ? { result: 'editor_failed' } : author

    await advance('filling')
    if ((await this.fill(post)) !== true) return { result: 'invalid_content' }
    let manual = job.action === 'fill_editor'
    if (job.action === 'save_draft') {
      await advance('cover')
      if (!adapter.saveDraft) return { result: 'cover_failed' }
      manual = !(await adapter.saveDraft.setCover(page, post).catch(() => false))
    }
    const ready = manual ? 'manual' : await page.edit('prepare', job.action)
    if (ready !== true && ready !== 'manual') return { result: 'invalid_content' }
    const current = await this.checkAccount()
    if (current) return current
    if (ready === 'manual') return { result: 'editor_ready' }

    await advance('submitting')
    // Navigation can destroy the isolated world before it returns the click result.
    if ((await page.edit('submit', job.action).catch(() => null)) === false)
      return { result: 'unknown' }
    this.awaitingReceipt = true
    return (await this.waitForReceipt()) ?? { result: 'unknown' }
  }

  get pending() {
    return this.awaitingReceipt
  }

  async reconcile(): Promise<MediaReceipt | null> {
    const { page, job } = this
    const { editorAdapter: adapter, url } = page
    const submission = job.action === 'save_draft' ? adapter.saveDraft : adapter.publish
    if (!this.awaitingReceipt || !submission || !creatorUrl(adapter, url)) return null
    const receipt = await submission.reconcile(page)
    if (receipt === 'pending') return null
    if (!receipt || (await this.checkAccount()) || page.url !== url) {
      this.awaitingReceipt = false
      return null
    }
    return receipt
  }

  async waitForReceipt(manual = false): Promise<MediaReceipt | null> {
    if (manual) {
      const draft = this.page.editorAdapter.saveDraft
      if (!draft || !(await draft.observeManualSave(this.page))) return null
      this.awaitingReceipt = true
    }
    const deadline = Date.now() + 30_000
    while (this.awaitingReceipt && this.page.url && Date.now() < deadline) {
      const receipt = await this.reconcile()
      if (receipt) return receipt
      await Promise.race([this.page.closed, delay(200)])
    }
    return null
  }
}
