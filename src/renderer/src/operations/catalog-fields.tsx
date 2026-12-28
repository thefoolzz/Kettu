import { MAX_SALE_RATE } from '@shared/model-billing'
import { useState } from 'react'
import { Button } from '@renderer/components/ui/button'
import { GlideList } from '@renderer/components/glide-list'
import { ModelIcon } from './model-icon'
import { Input } from '@renderer/components/ui/input'
import { Switch } from '@renderer/components/ui/switch'
import {
  isTextModel,
  type CatalogRate,
  type ChannelStatus,
  type ModelProtocol,
  type Procurement,
  type Upstream,
} from '@shared/operations'
import { useWords } from './words'
import { Details, Tag } from './display'

import { modelFields, modelTypes, protocolsForType, typeChoices, useRates } from './model-display'
export function Code({
  title,
  placeholder,
  value,
  set,
}: {
  title: string
  placeholder?: string
  value: string
  set?: (value: string) => void
}) {
  const { t } = useWords()
  return (
    <label className="grid min-w-0 gap-1">
      {title}
      <Input
        placeholder={placeholder ?? t('slugHint')}
        required
        value={value}
        disabled={!set}
        onChange={(e) => set?.(e.target.value)}
        maxLength={48}
        pattern="[a-z][a-z0-9._\-]*"
      />
    </label>
  )
}
export function Field({
  title,
  value,
  set,
  placeholder,
}: {
  title: string
  value: string
  set: (v: string) => void
  placeholder?: string
}) {
  return (
    <label className="grid min-w-0 gap-1">
      {title}
      <Input
        required
        placeholder={placeholder}
        maxLength={64}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}

export function Quantity({
  title,
  value,
  set,
  min = 1,
  max = 1000000,
  scale = 1,
  decimal = false,
}: {
  title: string
  value: number
  set: (v: number) => void
  min?: number
  max?: number
  scale?: number
  decimal?: boolean
}) {
  const [draft, change] = useState(Number.isFinite(value) ? String(value / scale) : '')
  return (
    <label className="grid min-w-0 gap-1">
      {title}
      <Input
        required
        type="number"
        min={min / scale}
        max={max / scale}
        step={decimal ? 'any' : 1 / scale}
        value={draft}
        onChange={(e) => {
          change(e.target.value)
          const raw = e.target.valueAsNumber * scale
          set(decimal ? Number(raw.toFixed(6)) : Math.round(raw))
        }}
      />
    </label>
  )
}
const tokenFields = ['input', 'output', 'cached', 'write'] as const
const costKeys = {
  input: 'costIn',
  output: 'costOut',
  cached: 'costCached',
  write: 'costWrite',
} as const

type TokenRateProps =
  | { kind: 'salePrice'; value: CatalogRate; set: (fields: Partial<CatalogRate>) => void }
  | { kind: 'procurement'; value: Procurement; set: (fields: Partial<Procurement>) => void }

export function TokenRates(props: TokenRateProps) {
  const { t, word } = useWords()
  const cost = props.kind === 'procurement'
  const fields = tokenFields.map((field) => {
    const key = cost ? costKeys[field] : field
    const value = cost ? props.value[costKeys[field]] : props.value[field]
    return (
      <Quantity
        key={key}
        title={word(field)}
        decimal
        min={field === 'cached' || field === 'write' ? 0 : 0.000001}
        max={cost ? 1_000_000 : MAX_SALE_RATE}
        value={value}
        set={(v) => props.set({ [key]: v })}
      />
    )
  })
  return (
    <section className="grid min-w-0 gap-2">
      <h3 className="font-semibold">
        {t(cost ? 'procurement' : 'basePrice')} · {t('perMillion')}
      </h3>
      <div className="grid min-w-0 grid-cols-2 gap-3">{fields.slice(0, 2)}</div>
      <details className="text-control">
        <summary className="focus-ring cursor-pointer rounded-md text-(--text-secondary)">
          {t('cachePrices')} · {cost ? props.value.costCached : props.value.cached} /{' '}
          {cost ? props.value.costWrite : props.value.write}
        </summary>
        <div className="mt-2 grid min-w-0 grid-cols-2 gap-3">{fields.slice(2)}</div>
      </details>
    </section>
  )
}

export function Toggle({
  title,
  value,
  set,
}: {
  title: string
  value: number
  set: (v: number) => void
}) {
  return (
    <label className="flex items-center gap-2">
      <Switch checked={!!value} onCheckedChange={(v) => set(v ? 1 : 0)} />
      {title}
    </label>
  )
}
export function ProtocolList({
  selected,
  change,
}: {
  selected: ModelProtocol[]
  change?: (v: ModelProtocol[]) => void
}) {
  const { word } = useWords()
  return (
    <div className="flex flex-wrap gap-2">
      {modelTypes.map((type) => {
        const protocols = protocolsForType[type]
        const active = protocols.some((p) => selected.includes(p))
        return (
          <Button
            key={type}
            size="sm"
            type="button"
            aria-pressed={active}
            disabled={!change}
            variant={active ? 'default' : 'outline'}
            onClick={() =>
              change?.(
                active
                  ? selected.filter((p) => !protocols.includes(p))
                  : [...selected, ...protocols.filter((p) => !selected.includes(p))],
              )
            }
          >
            {word(type)}
          </Button>
        )
      })}
    </div>
  )
}
export function PlanSummary({
  rate,
  channels,
  openChannel,
}: {
  rate: CatalogRate
  channels: ChannelStatus[]
  openChannel?: (id: string) => void
}) {
  const { t, word } = useWords()
  const { price, cachePrices, costs, unit, modelName, channelName } = useRates()
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-2 text-base font-semibold wrap-anywhere">
        <ModelIcon model={modelName(rate)} />
        {modelName(rate)}
        <Tag value={rate.enabled ? 'enabled' : 'paused'} />
        <Tag value={rate.simulated ? 'simulation' : 'liveRoute'} />
      </div>
      <Details
        pairs={[
          ['modelCode', rate.model],
          ...modelFields(rate.protocol, word),
          ...(rate.contextWindow
            ? [
                ['contextWindow', rate.contextWindow.toLocaleString() + ' Token'] as [
                  string,
                  string,
                ],
              ]
            : []),
          ['multiplier', String(rate.multiplier ?? 1) + '×'],
          ['salePrice', price(rate)],
          ...(isTextModel(rate.protocol)
            ? [['cachePrices', cachePrices(rate)] as [string, string]]
            : []),
          [
            'maxPerCall',
            rate.maxOutput +
              ' ' +
              (isTextModel(rate.protocol) ? t('tokensUnit') : unit(rate.protocol)),
          ],
          ['dailyBudget', '¥' + rate.budget / 1000000],
          ['premium', t(rate.premium ? 'enabled' : 'disabled')],
          ...(!rate.routes
            ? [['procurement', costs(rate, rate.protocol)] as [string, string]]
            : []),
        ]}
      />
      {!!rate.routes?.length && (
        <GlideList rows="button" className="grid min-w-0 gap-2">
          {rate.routes.map((r, i) => {
            const c = channels.find((x) => x.id === r.channel)
            const content = (
              <>
                <span className="flex flex-wrap items-center gap-2 font-medium">
                  {i + 1}. {c ? channelName(c) : r.channel} · {r.upstream}{' '}
                  {c && !c.enabled && <Tag value="paused" />}
                  {openChannel && <span className="ml-auto text-link">{t('channelDetail')} ↗</span>}
                </span>
                <span className="text-(--text-secondary)">
                  {c?.provider} · {r.channel} · {costs(r, rate.protocol)}
                  {c?.baseUrl && <span className="block wrap-anywhere">{c.baseUrl}</span>}
                </span>
              </>
            )
            const style =
              'relative grid min-w-0 gap-1 rounded-lg border border-default p-3 text-left text-control wrap-anywhere'
            return openChannel ? (
              <button
                key={r.channel}
                type="button"
                className={style + ' focus-ring cursor-pointer'}
                onClick={() => openChannel(r.channel)}
              >
                {content}
              </button>
            ) : (
              <div className={style} key={r.channel}>
                {content}
              </div>
            )
          })}
        </GlideList>
      )}
    </div>
  )
}
export function ChannelSummary({ channel: c }: { channel: Upstream }) {
  const { t, word } = useWords()
  const types = typeChoices(c.protocols).map((type) => {
    const protocols = protocolsForType[type]
    const supported = protocols.filter((p) => c.protocols.includes(p))
    if (supported.length === protocols.length) return word(type)
    return word(type) + ' (' + supported.map(word).join(', ') + ')'
  })
  return (
    <Details
      pairs={[
        ['supplier', c.provider],
        ['name', c.name],
        ['channelCode', c.id],
        ['capabilities', types.join(' · ')],
        ['dailyBudget', '¥' + c.budget / 1000000],
        ['parallel', c.parallel],
        ['state', t(c.enabled ? 'enabled' : 'disabled')],
      ]}
    />
  )
}
