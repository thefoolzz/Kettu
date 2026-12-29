import type { MediaJob, MediaOutcome, MediaReceipt, MediaTarget } from '@shared/media-publishing'
import type { DeliveryEvents } from './service'
import type { MediaPost } from './source'
import type { Binding } from './store'

export type DriverKind = 'web' | 'official_api' | 'cli'

/** Each driver owns the effects and evidence for its own deliveries. */
export interface DeliveryDriver {
  readonly kind: DriverKind
  // Local preflight only. Never launch a component or contact a platform here.
  supports(account: Binding, target: MediaTarget): boolean
  execute(
    account: Binding,
    job: MediaJob,
    post: MediaPost,
    events: DeliveryEvents,
  ): Promise<MediaOutcome>
  reconcile(account: Binding, job: MediaJob): Promise<MediaReceipt | null>
  openEditor?(deliveryId: string): boolean
  closeProfile?(profile: string): void
}
