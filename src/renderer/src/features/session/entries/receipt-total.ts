import { useTranslation } from 'react-i18next'
import { modelMoney } from '@renderer/lib/model-money'
import { isTurnReceipts } from '@shared/turn-receipts'
import type { TurnReceipts } from '@shared/turn-receipts'

export function useReceiptTotal(receipts: TurnReceipts | null | undefined) {
  const { t } = useTranslation('session')
  if (receipts === undefined) return null
  if (!isTurnReceipts(receipts)) return t('turnUsage.unconfirmed')
  let held = 0
  let charged = 0
  for (const call of receipts.calls) {
    if (call.state === 'settled') charged += call.chargedMicroCny
    if (call.state === 'reserved' || call.state === 'uncertain') held += call.reservedMicroCny
  }
  if (held > 0 && charged === 0) return t('turnUsage.heldOnly', { amount: modelMoney(held) })
  const total = t('turnUsage.debited', { amount: modelMoney(charged) })
  return held > 0 ? t('turnUsage.withHolds', { total }) : total
}
