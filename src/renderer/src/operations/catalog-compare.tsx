import { type CatalogRate, type Upstream, type ChannelStatus } from '@shared/operations'
import { useWords } from './words'
import { useRates } from './model-display'

function ChangeList({ values }: { values: [string, string, string][] }) {
  const { t, word } = useWords()
  const changes = values.filter(([, before, after]) => before !== after)
  if (!changes.length)
    return <p className="text-control text-(--text-secondary)">{t('noDifferences')}</p>
  return (
    <div className="grid gap-2 rounded-xl border border-default p-3 text-control">
      <h3 className="font-semibold">{t('compareChanges')}</h3>
      {changes.map(([label, before, after], index) => (
        <div key={index} className="grid min-w-0 gap-1">
          <p className="text-hint text-(--text-secondary)">{word(label)}</p>
          <p className="wrap-anywhere">
            <span className="text-(--text-secondary)">{before}</span> → <strong>{after}</strong>
          </p>
        </div>
      ))}
    </div>
  )
}
export function ModelChanges({
  previous: a,
  rate: b,
  channels,
}: {
  previous?: CatalogRate
  rate: CatalogRate
  channels: ChannelStatus[]
}) {
  const { price, cachePrices, costs, channelName } = useRates()
  const { t } = useWords()
  if (!a) return null
  const state = (n: number) => t(n ? 'enabled' : 'disabled')
  const name = (id: string) => {
    const channel = channels.find((c) => c.id === id)
    return channel ? channelName(channel) + ' (' + id + ')' : id
  }
  const path = (model: CatalogRate) =>
    model.routes?.map((r) => name(r.channel)).join(' → ') || t('serviceConfig')
  const changes: [string, string, string][] = [
    ['displayName', a.name ?? a.model, b.name ?? b.model],
    ['multiplier', String(a.multiplier ?? 1) + '×', String(b.multiplier ?? 1) + '×'],
    ['salePrice', price(a), price(b)],
    ['cachePrices', cachePrices(a), cachePrices(b)],
    ['contextWindow', String(a.contextWindow ?? '—'), String(b.contextWindow ?? '—')],
    ['maxPerCall', String(a.maxOutput), String(b.maxOutput)],
    ['dailyBudget', '¥' + a.budget / 1e6, '¥' + b.budget / 1e6],
    ['premium', state(a.premium), state(b.premium)],
    ['state', state(a.enabled), state(b.enabled)],
    ['mapRoutes', path(a), path(b)],
  ]
  if (!a.routes && !b.routes) {
    changes.push(['procurement', costs(a, a.protocol), costs(b, b.protocol)])
  }
  for (const r of b.routes ?? []) {
    const old = a.routes?.find((x) => x.channel === r.channel)
    if (old) {
      changes.push(
        [
          'upstreamModel',
          name(r.channel) + ' · ' + old.upstream,
          name(r.channel) + ' · ' + r.upstream,
        ],
        [
          'procurement',
          name(r.channel) + ' · ' + costs(old, b.protocol),
          name(r.channel) + ' · ' + costs(r, b.protocol),
        ],
      )
    }
  }
  return <ChangeList values={changes} />
}
export function ChannelChanges({
  previous: a,
  channel: b,
}: {
  previous?: Upstream
  channel: Upstream
}) {
  const { t } = useWords()
  if (!a) return null
  return (
    <ChangeList
      values={[
        ['name', a.name, b.name],
        ['dailyBudget', '¥' + a.budget / 1e6, '¥' + b.budget / 1e6],
        ['parallel', String(a.parallel), String(b.parallel)],
        ['state', t(a.enabled ? 'enabled' : 'disabled'), t(b.enabled ? 'enabled' : 'disabled')],
      ]}
    />
  )
}
