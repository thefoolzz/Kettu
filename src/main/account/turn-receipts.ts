import { RECEIPT_ID, RECEIPT_LIMIT } from '@shared/turn-receipts'

// Keep only request ids observed by this signed-in loopback listener. A harness cannot
// supply a list of arbitrary receipt ids or forward the local session tag to the provider.
export class TurnReceiptIndex {
  private readonly recent: { scope: string; at: number; id: string }[] = []

  record(scope: unknown, id: string | null, at: number) {
    if (typeof scope !== 'string' || !/^[a-f0-9]{32}$/.test(scope) || !id || !RECEIPT_ID.test(id))
      return
    this.recent.push({ scope, at, id })
    if (this.recent.length > 4096) this.recent.shift()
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
    const ids = new Set<string>()
    for (const item of this.recent) {
      if (item.scope === scope && item.at >= from && item.at <= through) ids.add(item.id)
    }
    return ids.size <= RECEIPT_LIMIT ? [...ids] : null
  }
}
