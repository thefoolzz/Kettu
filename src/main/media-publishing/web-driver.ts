import type { MediaJob, MediaOutcome, MediaTarget } from '@shared/media-publishing'
import { LocalDelivery } from './delivery'
import type { DeliveryDriver } from './driver'
import { adapters } from './platforms'
import type { DeliveryEvents } from './service'
import type { MediaPost } from './source'
import type { Binding } from './store'
import { CreatorWindow } from './window'

export class WebDeliveryDriver implements DeliveryDriver {
  readonly kind = 'web'
  private readonly editors = new Map<string, LocalDelivery>()

  supports(_account: Binding, target: MediaTarget) {
    return Object.hasOwn(adapters, target.platform)
  }

  closeProfile(profile: string) {
    for (const { page } of this.editors.values()) if (page.profile === profile) page.close()
  }

  async execute(
    account: Binding,
    job: MediaJob,
    post: MediaPost,
    events: DeliveryEvents,
  ): Promise<MediaOutcome> {
    // A dashboard may already be open. Never repurpose it or expose a pending submit in it.
    const page = new CreatorWindow(adapters[job.platform], account.profile, () => {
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
