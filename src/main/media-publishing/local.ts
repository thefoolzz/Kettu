import type { ArticleChannelName } from '@shared/article'
import type { MediaDelivery, MediaJob, MediaOutcome } from '@shared/media-publishing'
import { LocalDelivery } from './delivery'
import { adapters } from './platforms'
import type { DeliveryEvents, MediaProvider } from './service'
import type { MediaPost } from './source'
import type { Binding } from './store'
import { CreatorWindow, privateSession } from './window'

export class LocalMediaProvider implements MediaProvider<'local'> {
  readonly executor = 'local'
  private readonly dashboards = new Map<string, CreatorWindow>()
  private readonly editors = new Map<string, LocalDelivery>()

  async login(platform: ArticleChannelName, profile: string) {
    const window = new CreatorWindow(adapters[platform], profile, () => {})
    try {
      return await window.login()
    } finally {
      window.close()
    }
  }

  async forget(profile: string) {
    this.dashboards.get(profile)?.close()
    for (const { page } of this.editors.values()) if (page.profile === profile) page.close()
    const partition = privateSession(profile)
    await partition.closeAllConnections()
    await partition.clearStorageData()
    await partition.clearCache()
  }

  async open(account: Binding, row?: MediaDelivery) {
    const existing = this.dashboards.get(account.profile)
    if (existing?.show()) return
    const adapter = adapters[account.platform]
    const window = new CreatorWindow(adapter, account.profile, () => {
      this.dashboards.delete(account.profile)
    })
    this.dashboards.set(account.profile, window)
    window.show()
    if (row) {
      void window.load(adapter.history).catch(() => window.close())
      return
    }
    try {
      await window.load()
    } catch {
      window.close()
      return
    }
    const user = await window.getIdentity(true).catch(() => null)
    if (user && user !== 'expired') return user
  }

  async execute(
    account: Binding,
    job: MediaJob,
    post: MediaPost,
    events: DeliveryEvents,
  ): Promise<MediaOutcome> {
    // A dashboard may already be open. Never repurpose it or expose a pending submit in it.
    const page = new CreatorWindow(adapters[account.platform], account.profile, () => {
      if (this.editors.delete(job.id)) events.editorClosed()
    })
    const delivery = new LocalDelivery(page, account, job)
    try {
      const outcome = await delivery.execute(post, events.advance)
      const manual = outcome.result === 'editor_ready'
      const watch = manual
        ? job.action === 'save_draft'
        : outcome.result === 'unknown' && delivery.pending
      if (manual || watch) {
        this.editors.set(job.id, delivery)
        if (watch) {
          void delivery
            .waitForReceipt(manual)
            .then((receipt) => receipt && events.receiptReady(receipt))
            .catch(() => {})
            .finally(() => {
              if (!manual) page.close()
            })
        }
        if (manual && !page.show()) {
          this.editors.delete(job.id)
          return { result: 'editor_closed' }
        }
      }
      return outcome
    } finally {
      if (!this.editors.has(job.id)) page.close()
    }
  }

  openEditor(id: string) {
    return this.editors.get(id)?.page.show() ?? false
  }

  async reconcile(account: Binding, job: MediaJob) {
    const delivery = this.editors.get(job.id)
    if (
      !delivery ||
      delivery.account.profile !== account.profile ||
      delivery.job.action !== job.action
    )
      return null
    return delivery.reconcile()
  }
}
