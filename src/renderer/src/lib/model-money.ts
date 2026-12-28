import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'

// Keep small debits visible and the amounts in a receipt additive.
export const modelMoney = (microCny: number) =>
  '¥' +
  (microCny / MICRO_CNY_PER_YUAN).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })
