import { useTranslation } from 'react-i18next'
import { POINT } from '@shared/operations'
import type labels from '@shared/locales/en/operations.json'
export type Label = keyof typeof labels
export function useWords() {
  const { t, i18n } = useTranslation('operations')
  const number = (v: number) => v.toLocaleString(i18n.language, { maximumFractionDigits: 6 })
  const date = (v: number | null | undefined) =>
    v ? new Date(v).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' }) : '—'
  const money = (cents: number) =>
    new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'CNY' }).format(cents / 100)
  const points = (v: number) => number(v / POINT)
  const word = (s: string) => t(s as Label, { defaultValue: s })
  return { t, i18n, word, date, money, points, number }
}
