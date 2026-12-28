import { createHash } from 'node:crypto'
import { RECEIPT_HEADER, RECEIPTS_ROUTE, isTurnReceipts } from '@shared/turn-receipts'
import type { PlatformCatalog } from '@shared/host-control'
import { loopbackFetch } from '../network'

export function receiptHeaders(sessionId: string) {
  return { [RECEIPT_HEADER]: createHash('sha256').update(sessionId).digest('hex').slice(0, 32) }
}

export async function turnReceipts(
  catalog: PlatformCatalog | null,
  sessionId: string,
  from: number,
  through: number,
) {
  if (!catalog?.receipts) return null
  try {
    const response = await loopbackFetch(catalog.origin + RECEIPTS_ROUTE, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { authorization: 'Bearer ' + catalog.receipts, 'content-type': 'application/json' },
      body: JSON.stringify({ scope: receiptHeaders(sessionId)[RECEIPT_HEADER], from, through }),
    })
    if (response.status !== 200) {
      await response.body?.cancel()
      return null
    }
    const result: unknown = await response.json()
    return isTurnReceipts(result) ? result : null
  } catch {
    // An unavailable ledger must never turn a completed reply into a failure.
    return null
  }
}
