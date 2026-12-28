import { useTranslation } from 'react-i18next'
import { modelMoney } from '@renderer/lib/model-money'
import type { TurnReceipts } from '@shared/turn-receipts'

export function CallReceipts({ receipts }: { receipts: TurnReceipts }) {
  const { t } = useTranslation('session')
  return (
    <>
      {receipts.calls.map((call, index) => {
        const held = call.state === 'reserved' || call.state === 'uncertain'
        return (
          <section key={call.id} className="ks-turn-usage__model">
            <div className="ks-turn-usage__model-head">
              <span className="ks-turn-usage__model-name" title={call.model}>
                {t('turnUsage.call', { number: index + 1, model: call.model })}
              </span>
              <span className="ks-turn-usage__model-cost tabular">
                {held
                  ? t('turnUsage.pending', { amount: modelMoney(call.reservedMicroCny) })
                  : t('turnUsage.debited', {
                      amount: modelMoney(call.state === 'settled' ? call.chargedMicroCny : 0),
                    })}
              </span>
            </div>
            <dl className="ks-turn-usage__rows tabular">
              <div className="ks-turn-usage__row">
                <dt>{t('turnUsage.request')}</dt>
                <dd>{call.id}</dd>
              </div>
              {!held && (
                <div className="ks-turn-usage__row">
                  <dt>{t('turnUsage.reserved', { amount: modelMoney(call.reservedMicroCny) })}</dt>
                  <dd>
                    {t('turnUsage.released', {
                      amount: modelMoney(call.reservedMicroCny - call.chargedMicroCny),
                    })}
                  </dd>
                </div>
              )}
              {call.state === 'reversed' && (
                <div className="ks-turn-usage__row">
                  <dt>{t('turnUsage.refunded')}</dt>
                  <dd>{modelMoney(call.chargedMicroCny)}</dd>
                </div>
              )}
            </dl>
          </section>
        )
      })}
    </>
  )
}
