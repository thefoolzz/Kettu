import { modelMoney } from '@renderer/lib/model-money'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import { useState } from 'react'
import {
  type CatalogRate,
  type ChannelStatus,
  type ProductVersion,
  isTextModel,
} from '@shared/operations'
import { charge, chooseUpstream, cost, costLimit } from '@shared/operations-routing'
import { Input } from '@renderer/components/ui/input'
import { useRates, sampleUsage } from './model-display'
import { useWords } from './words'

export function RouteEstimate({
  rate: r,
  channels,
  products = [],
  used = 0,
}: {
  rate: CatalogRate
  channels: ChannelStatus[]
  products?: ProductVersion[]
  used?: number
}) {
  const { word, t, number, i18n } = useWords()
  const { unit, channelName } = useRates()
  const text = isTextModel(r.protocol)
  const sample = sampleUsage(r)
  const [qty, change] = useState<number>()
  const [tokens, input] = useState(sample.input)
  const output = qty ?? sample.output
  const routes = r.routes ?? []
  const remaining = r.budget - used
  const pick = chooseUpstream(r.protocol, routes, channels, tokens, output, remaining)
  const provider = r.routes ? pick.route : r
  const validInput = Number.isSafeInteger(tokens) && tokens > 0 && tokens <= 2000000
  const validOutput = Number.isSafeInteger(output) && output > 0 && output <= r.maxOutput
  const valid =
    [
      r.multiplier ?? 1,
      r.input,
      r.output,
      r.cached,
      r.write,
      r.budget,
      r.maxOutput,
      r.costIn,
      r.costOut,
      r.costCached,
      r.costWrite,
    ].every(Number.isFinite) &&
    validOutput &&
    (!text || validInput)
  const meter = { input: tokens, output, cached: 0, writes: 0 }
  const debit = charge(r, meter)
  const expense = provider && cost(provider, meter) / 1e6
  const [basis, select] = useState('monthly')
  const plans = products.filter((p) => p.enabled && p.points > 0 && p.cents > 0)
  const plan = plans.find((p) => p.sku === basis) ?? plans[0]
  const tokenFormula = (inputRate: number, outputRate: number, divisor: number) =>
    `(${number(tokens)} × ${number(inputRate)} + ${number(output)} × ${number(outputRate)}) ÷ ${number(divisor)}`
  const equivalent = plan ? (debit / plan.points) * (plan.cents / 100) : undefined
  const yuan = (n: number) => '¥' + n.toLocaleString(i18n.language, { maximumFractionDigits: 6 })
  // Compare revenue at the selected plan price with the cost of the supplier route.
  const minimum = (costPerUnit: number, product: ProductVersion) =>
    Math.ceil((costPerUnit * product.points * 100) / product.cents) / MICRO_CNY_PER_YUAN
  return (
    <section className="grid min-w-0 gap-3 rounded-xl bg-info-tint p-3 text-control">
      <div className="flex flex-wrap gap-2">
        {text && (
          <label className="grid min-w-0 flex-1 gap-1">
            {t('sampleInput')}
            <Input
              type="number"
              value={tokens || ''}
              onChange={(e) => input(Number(e.target.value))}
            />
          </label>
        )}
        <label className="grid min-w-0 flex-1 gap-1">
          {text ? t('sampleOutput') : t('usageQuantity') + ' · ' + unit(r.protocol)}
          <Input
            type="number"
            value={output || ''}
            onChange={(e) => change(Number(e.target.value))}
          />
        </label>
      </div>
      <div aria-live="polite" className="grid gap-2 border-t border-default pt-3 wrap-anywhere">
        {valid ? (
          <>
            <div className="flex flex-wrap justify-between gap-2 tabular-nums">
              <div className="grid gap-1">
                <span className="text-(--text-secondary)">{t('estimatedCharge')}</span>
                <strong className="text-base">{modelMoney(debit)}</strong>
              </div>
              {equivalent !== undefined && (
                <div className="grid gap-1">
                  <span className="text-(--text-secondary)">{t('planValue')}</span>
                  <strong className="text-base">{yuan(equivalent)}</strong>
                </div>
              )}
              <div className="grid gap-1">
                <span className="text-(--text-secondary)">{t('estimatedCost')}</span>
                <strong className="text-base">{expense === undefined ? '—' : yuan(expense)}</strong>
              </div>
            </div>
            <p className="tabular-nums">
              {text
                ? tokenFormula(r.input, r.output, MICRO_CNY_PER_YUAN)
                : number(output) + ' × ' + yuan(r.output / MICRO_CNY_PER_YUAN)}{' '}
              × {number(r.multiplier ?? 1)} ≈ {modelMoney(debit)}
            </p>
            {plan && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-hint text-(--text-secondary)">
                <span>
                  {t('planBasis', {
                    plan: word(plan.sku),
                    price: yuan(plan.cents / 100),
                    allowance: modelMoney(plan.points),
                  })}
                </span>
                {plans
                  .filter((p) => p !== plan)
                  .map((p) => (
                    <button
                      type="button"
                      key={p.sku}
                      className="focus-ring cursor-pointer rounded-sm text-link"
                      onClick={() => select(p.sku)}
                    >
                      {t('usePlan', { plan: word(p.sku) })}
                    </button>
                  ))}
              </div>
            )}
            {plan && provider && (
              <p className="text-hint text-(--text-secondary)">
                {text
                  ? t('textMinimum', {
                      input: number(minimum(provider.costIn, plan)),
                      output: number(minimum(provider.costOut, plan)),
                    })
                  : t('unitMinimum', {
                      value: yuan(minimum(provider.costOut, plan) / MICRO_CNY_PER_YUAN),
                      unit: unit(r.protocol),
                    })}
              </p>
            )}
            {equivalent !== undefined && expense !== undefined && expense > equivalent && (
              <p className="font-medium text-warning">
                {t('belowCost', { amount: yuan(expense - equivalent) })}
              </p>
            )}
            {!r.enabled ? (
              <p className="font-medium text-warning">{t('pausedEstimate')}</p>
            ) : r.routes ? (
              pick.route ? (
                <p>
                  {t('wouldRoute')} · {channelName(pick.channel)} → {pick.route.upstream}
                </p>
              ) : (
                <p className="font-medium text-warning">{t('noRouteAvailable')}</p>
              )
            ) : (
              costLimit(r, tokens, output) > remaining && (
                <p className="font-medium text-warning">{t('routeBudget')}</p>
              )
            )}
            {pick.skipped.map((why, i) => {
              const id = routes[i]!.channel
              const ch = channels.find((c) => c.id === id)
              return (
                <p key={id} className="text-(--text-secondary)">
                  {ch ? channelName(ch) : id} · {word(why)}
                </p>
              )
            })}
            <details className="grid gap-1 text-hint text-(--text-secondary)">
              <summary className="focus-ring cursor-pointer rounded-sm text-link">
                {t('calculation')}
              </summary>
              {provider && expense !== undefined && (
                <p>
                  {t('estimatedCost')} ·{' '}
                  {text
                    ? tokenFormula(provider.costIn, provider.costOut, 1000000)
                    : number(output) + ' × ' + yuan(provider.costOut / 1e6)}{' '}
                  = {yuan(expense)}
                </p>
              )}
              {plan && equivalent !== undefined && (
                <p>
                  {t('planValue')} · {modelMoney(debit)} × {yuan(plan.cents / 100)} ÷{' '}
                  {modelMoney(plan.points)} = {yuan(equivalent)}
                </p>
              )}
              {text && <p>{t('quoteTokenHint')}</p>}
            </details>
          </>
        ) : (
          <p>
            {Number.isFinite(r.maxOutput) &&
            r.maxOutput > 0 &&
            ((!validInput && text) || !validOutput)
              ? t('dryRunLimit', { max: text && !validInput ? 2000000 : r.maxOutput })
              : t('invalid')}
          </p>
        )}
      </div>
    </section>
  )
}
