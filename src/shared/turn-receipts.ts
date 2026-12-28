export const RECEIPTS_ROUTE = '/v1/receipts'
export const RECEIPT_LIMIT = 256
export const RECEIPT_ID = /^R-[a-f0-9]{20}$/
export const RECEIPT_HEADER = 'x-kettu-usage-scope'

export interface TurnReceipts {
  calls: {
    id: string
    model: string
    state: 'reserved' | 'uncertain' | 'settled' | 'released' | 'reversed'
    reservedMicroCny: number
    chargedMicroCny: number
  }[]
}

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isTurnReceipts(value: unknown): value is TurnReceipts {
  if (!value || typeof value !== 'object') return false
  const { calls } = value as TurnReceipts
  return (
    Array.isArray(calls) &&
    calls.length > 0 &&
    calls.length <= RECEIPT_LIMIT &&
    calls.every(
      (row) =>
        row &&
        typeof row.id === 'string' &&
        RECEIPT_ID.test(row.id) &&
        typeof row.model === 'string' &&
        /^[a-zA-Z0-9_.:-]{1,160}$/.test(row.model) &&
        ['reserved', 'uncertain', 'settled', 'released', 'reversed'].includes(row.state) &&
        amount(row.reservedMicroCny) &&
        amount(row.chargedMicroCny) &&
        row.chargedMicroCny <= row.reservedMicroCny,
    ) &&
    new Set(calls.map((row) => row.id)).size === calls.length
  )
}
