import { RECEIPT_ID, RECEIPT_LIMIT } from '@shared/turn-receipts'

interface TrackedCall {
  scope: string
  at: number
  id: string | null
}

// Keep only request ids observed by this signed-in loopback listener. A harness cannot
// supply a list of arbitrary receipt ids or forward the local session tag to the provider.
export class TurnReceiptIndex {
  private readonly recent: TrackedCall[] = []
  private evictedThrough = -Infinity

  async track(scope: unknown, at: number, pending: Promise<Response>) {
    if (typeof scope !== 'string' || !/^[a-f0-9]{32}$/.test(scope)) return pending
    // Reserve a slot before awaiting headers. A disconnect can leave a billable call
    // without an id, and the other receipts alone cannot confirm the turn total.
    const call: TrackedCall = { scope, at, id: null }
    this.recent.push(call)
    if (this.recent.length > 4096) {
      this.evictedThrough = Math.max(this.evictedThrough, this.recent.shift()!.at)
    }
    const response = await pending
    const id = response.headers.get('x-request-id')
    if (id && RECEIPT_ID.test(id)) call.id = id
    else if (!id && response.status >= 400 && response.status < 500 && response.status !== 408) {
      // The gateway rejected this request before reserving funds.
      const index = this.recent.indexOf(call)
      if (index !== -1) this.recent.splice(index, 1)
    }
    return response
  }

  lookup(body: unknown) {
    if (!body || typeof body !== 'object') return null
    const { scope, from, through } = body as Record<string, unknown>
    if (
      typeof scope !== 'string' ||
      !/^[a-f0-9]{32}$/.test(scope) ||
      typeof from !== 'number' ||
      !Number.isSafeInteger(from) ||
      typeof through !== 'number' ||
      !Number.isSafeInteger(through) ||
      from > through
    )
      return null
    // The retained suffix cannot prove coverage of a window that includes evicted calls.
    if (from <= this.evictedThrough) return 'incomplete'
    const ids = new Set<string>()
    for (const item of this.recent) {
      if (item.scope !== scope || item.at < from || item.at > through) continue
      if (!item.id) return 'incomplete'
      ids.add(item.id)
    }
    return ids.size <= RECEIPT_LIMIT ? [...ids] : null
  }
}
