import { MAX_SALE_RATE, MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import { charge } from '@shared/operations-routing'
import { modelMoney } from '@renderer/lib/model-money'
import { ChannelChanges, ModelChanges } from './catalog-compare'
import {
  typeOf,
  modelFields,
  modelTypes,
  protocolsForType,
  useRates,
  type ModelType,
} from './model-display'
import { useRef, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import {
  MAX_RATE_MULTIPLIER,
  isTextModel,
  mediaLimits,
  type CatalogRate,
  type ModelProtocol,
  type ModelRoute,
  type ProductVersion,
  type Upstream,
} from '@shared/operations'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { GlideList } from '@renderer/components/glide-list'
import { Alert, Choices, Details, Tag } from './display'
import type { Draft, Submission } from './draft'
import { useWords } from './words'
import {
  Code,
  Field,
  Quantity,
  Toggle,
  ProtocolList,
  TokenRates,
  PlanSummary,
} from './catalog-fields'

import { placeholders, freeCode, preset, limitsFor } from './model-presets'
import { ProviderModels } from './provider-models'
import { RouteEstimate } from './route-estimate'
const initialChannel: Upstream = {
  id: '',
  provider: '',
  name: '',
  protocols: [],
  parallel: 10,
  budget: 50000000,
  enabled: 1,
  version: 0,
}
const layout = 'grid min-w-0 gap-3 sm:grid-cols-2'
type Props = {
  canConnect: boolean
  draft: Draft
  products?: ProductVersion[]
  close: () => void
  submit: (v: Submission) => Promise<void>
  pause: (d: Draft) => void
}

export function CatalogEditor({ draft, products, submit, close, pause, canConnect }: Props) {
  const { t, word } = useWords()
  const { unit, price, modelName, channelName } = useRates()
  const {
    channel,
    channels: initialChannels,
    model,
    previous,
    version,
    convert,
    starter,
    used,
    existing,
    saved,
  } = draft.catalog!
  const [channels, setChannels] = useState(initialChannels)
  const [inserting, insert] = useState(false)
  const [channelReason, explainChannel] = useState('')
  const action = inserting ? 'addChannel' : draft.action
  const pricingOnly = action === 'price'
  const rotate = action === 'rotateProvider'
  const [connect, connecting] = useState(false)
  const apiKey = useRef<HTMLInputElement>(null)
  const baseUrl = useRef<HTMLInputElement>(null)
  const editingChannel = rotate || action === 'addChannel' || action === 'changeChannel'
  const wizard = action === 'publishModel'
  const [c, edit] = useState<Upstream>(draft.catalog?.proposedChannel ?? channel ?? initialChannel)
  const previousRates = useRef<Partial<Record<ModelProtocol, CatalogRate>>>({})
  const [r, update] = useState<CatalogRate>(() => ({
    ...(saved?.rate ?? model ?? starter ?? preset('chat')),
    version: version ?? model?.version ?? 0,
  }))
  const [step, go] = useState(saved?.step ?? draft.catalog?.startStep ?? 0)
  const [reason, explain] = useState(saved?.reason ?? '')
  const [dirty, touch] = useState(!!saved)
  const [error, fail] = useState('')
  const [busy, sending] = useState(false)
  const [search, find] = useState('')
  const suggestion =
    !editingChannel && step === 0 && existing?.includes(r.model) ? freeCode(existing, r.model) : ''
  const routeList = r.routes ?? []
  const editable = !!r.simulated || !!routeList[0]?.connected || !routeList.length
  const live = !!routeList[0]?.connected
  function nameOf(id: string) {
    const ch = channels.find((c) => c.id === id)
    return ch ? channelName(ch) : id
  }
  const text = isTextModel(r.protocol)
  const identifier = routeList[0]?.upstream || r.model
  const limits = limitsFor(identifier)
  const manualWindow = useRef(!!model || !!saved)
  function autofill(id: string) {
    if (!text || manualWindow.current) return {}
    const { contextWindow, output } = limitsFor(id)
    return { contextWindow, maxOutput: output ? Math.min(r.maxOutput, output) : r.maxOutput }
  }
  const set = (fields: Partial<CatalogRate>) => update({ ...r, ...fields })
  function toggleRoute(id: string, connected = !!channels.find((ch) => ch.id === id)?.baseUrl) {
    if (routeList.some((x) => x.channel === id))
      set({ routes: routeList.filter((x) => x.channel !== id) })
    else
      set({
        simulated: connected ? 0 : 1,
        ...(connected && r.protocol === 'image' ? { maxOutput: 1 } : {}),
        routes: [
          ...routeList,
          {
            channel: id,
            connected,
            upstream: r.model,
            costIn: r.costIn,
            costOut: r.costOut,
            costCached: r.costCached,
            costWrite: r.costWrite,
          },
        ],
      })
  }
  const cancel = () => {
    if (!inserting) return close()
    insert(false)
    connecting(false)
    fail('')
  }
  const save = () =>
    pause({
      ...draft,
      catalog: { ...draft.catalog!, channels, saved: { rate: r, step, reason } },
    })
  const selectProtocol = (protocol: ModelProtocol) => {
    if (r.protocol === protocol) return
    touch(true)
    find('')
    fail('')
    // Routes and prices have different units for each protocol. Keep edits when switching back.
    previousRates.current[r.protocol] = r
    const next = previousRates.current[protocol] ?? preset(protocol)
    update({
      ...next,
      model: r.model,
      name: r.name,
      budget: r.budget,
      premium: r.premium,
      enabled: r.enabled,
    })
  }
  const selectType = (type: ModelType) => {
    if (type !== typeOf(r.protocol)) selectProtocol(protocolsForType[type][0])
  }
  const compatible = channels.filter(
    (ch) =>
      ch.protocols.includes(r.protocol) &&
      (model
        ? !!model.routes?.[0]?.connected === !!ch.baseUrl
        : !routeList.length || live === !!ch.baseUrl) &&
      [ch.provider, ch.name, channelName(ch), ch.id]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const changeRoute = (channel: string, fields: Partial<ModelRoute>) =>
    set({
      ...(channel === routeList[0]?.channel && fields.upstream !== undefined
        ? autofill(fields.upstream)
        : {}),
      routes: routeList.map((v) => (v.channel === channel ? { ...v, ...fields } : v)),
    })
  function move(index: number, by: number) {
    const routes = routeList.slice()
    routes.splice(index + by, 0, routes.splice(index, 1)[0]!)
    set({ routes })
  }
  const next = async () => {
    fail('')
    if (!editingChannel && step === 0) {
      if (!r.name?.trim()) return fail('invalid')
      if (suggestion) return
      go(1)
      return
    }
    if (!editingChannel && step === 1) {
      if (!routeList.length) return fail('routeRequired')
      if (
        routeList.some(
          (v) =>
            !/^[a-zA-Z0-9][a-zA-Z0-9_./:-]*$/.test(v.upstream.trim()) || v.upstream.includes('://'),
        )
      )
        return fail('invalidUpstream')
      if (
        r.enabled &&
        !routeList.some((v) => channels.some((ch) => ch.id === v.channel && ch.enabled))
      )
        return fail('noRoute')
      go(2)
      return
    }
    if (action === 'addChannel' && channels.some((e) => e.id === c.id)) return fail('channelExists')
    if (inserting && !c.protocols.includes(r.protocol)) return fail('requiredProtocol')
    if (editingChannel && !c.protocols.length) return fail('selectCapabilities')
    const url = baseUrl.current?.value.trim()
    const connection =
      connect || rotate ? { baseUrl: url, apiKey: apiKey.current?.value.trim() ?? '' } : undefined
    sending(true)
    try {
      await submit({
        action,
        connection,
        target: editingChannel ? c.id : r.model,
        values: editingChannel
          ? {
              name: c.name,
              provider: c.provider,
              version: c.version,
              protocols: c.protocols,
              budget: c.budget,
              parallel: c.parallel,
              enabled: c.enabled,
            }
          : { ...r },
        reason: inserting ? channelReason : reason,
      })
      if (inserting) {
        setChannels([...channels, { ...c, baseUrl: url, version: 1, used: 0, active: 0, calls: 0 }])
        toggleRoute(c.id, connect)
        connecting(false)
        edit(initialChannel)
        explainChannel('')
        insert(false)
        find('')
        sending(false)
      } else close()
    } catch (e) {
      fail(e instanceof Error ? e.message : 'internal')
      sending(false)
    }
  }
  const final = editingChannel || step === 2
  const review = action !== 'addChannel' && !rotate
  const title =
    pricingOnly || (wizard && model && step === 2 && !convert)
      ? t('price') + ' · ' + modelName(r)
      : editingChannel
        ? word(action)
        : t(model ? 'editModel' : 'addModel')
  return (
    <Dialog.Root
      open
      disablePointerDismissal
      onOpenChange={(v) => {
        if (v || busy) return
        if (wizard && (dirty || step > 0)) save()
        else cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-(--scrim)" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 flex max-h-[92dvh] w-[min(94vw,42rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-default bg-(--bg-surface) shadow-xl">
          <div className="grid gap-2 border-b border-default p-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Dialog.Title className="min-w-0 text-lg font-semibold wrap-anywhere">
                {title}
              </Dialog.Title>
            </div>
            {wizard && (
              <div className="grid grid-cols-3 gap-2 text-control">
                {['basics', 'costStep', 'billingStep'].map((s, i) => (
                  <span
                    className={
                      'min-w-0 border-b-2 pb-1 ' +
                      (i === step
                        ? 'border-current font-semibold'
                        : 'border-default text-(--text-secondary)')
                    }
                    key={s}
                    aria-current={i === step ? 'step' : undefined}
                  >
                    {i + 1} · {word(s)}
                  </span>
                ))}
              </div>
            )}
          </div>
          <form
            className="flex min-h-0 flex-col"
            onChange={() => touch(true)}
            onInvalidCapture={(e) => {
              if (e.target instanceof HTMLInputElement) {
                const group = e.target.closest('details')
                if (group) group.open = true
              }
            }}
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy) void next()
            }}
          >
            <div
              key={inserting ? 'new' : step}
              className="grid min-w-0 gap-4 overflow-y-auto p-4 sm:p-6"
            >
              {!inserting && draft.catalog?.feedback && (
                <p className="rounded-xl bg-warning-tint p-3 text-control whitespace-pre-wrap wrap-anywhere">
                  <strong>{t('reviewFeedback')}</strong> · {draft.catalog.feedback}
                </p>
              )}
              {editingChannel ? (
                <>
                  {rotate ? (
                    <p className="wrap-anywhere">
                      {c.name} · {channel?.baseUrl}
                    </p>
                  ) : (
                    <>
                      <div className={layout}>
                        <Code
                          title={t('channelCode')}
                          value={c.id}
                          set={channel ? undefined : (id) => edit({ ...c, id })}
                        />
                        <Field
                          title={t('channelName')}
                          value={c.name}
                          set={(name) => edit({ ...c, name })}
                        />
                      </div>
                      {channel ? (
                        <p>
                          {t('supplier')} · {c.provider}
                        </p>
                      ) : (
                        <Field
                          title={t('supplier')}
                          value={c.provider}
                          set={(provider) => edit({ ...c, provider })}
                        />
                      )}
                      {!channel &&
                        canConnect &&
                        (!inserting ||
                          (!model && !routeList.length && (text || r.protocol === 'image'))) && (
                          <Toggle
                            title={t('connectSupplier')}
                            value={Number(connect)}
                            set={(v) => {
                              connecting(!!v)
                              edit({ ...c, protocols: inserting ? [r.protocol] : [] })
                            }}
                          />
                        )}
                      {!channel && !canConnect && (
                        <p className="text-control text-(--text-secondary)">{t('connectLocal')}</p>
                      )}
                      <div className="grid gap-2">
                        <span>{t('capabilities')}</span>
                        {connect ? (
                          <div className="flex flex-wrap gap-2">
                            {(['chat', 'responses', 'messages', 'image'] as const).map((p) => {
                              const selected = c.protocols.includes(p)
                              return (
                                <Button
                                  key={p}
                                  type="button"
                                  size="sm"
                                  variant={selected ? 'default' : 'outline'}
                                  aria-pressed={selected}
                                  onClick={() =>
                                    edit({
                                      ...c,
                                      protocols: selected
                                        ? c.protocols.filter((v) => v !== p)
                                        : [...c.protocols, p],
                                    })
                                  }
                                >
                                  {word(p)}
                                </Button>
                              )
                            })}
                          </div>
                        ) : (
                          <ProtocolList
                            selected={c.protocols}
                            change={channel ? undefined : (protocols) => edit({ ...c, protocols })}
                          />
                        )}
                      </div>
                      <div className={layout}>
                        <Quantity
                          title={t('budgetCny')}
                          scale={1000000}
                          max={1e12}
                          value={c.budget}
                          set={(budget) => edit({ ...c, budget })}
                        />
                        <Quantity
                          title={t('parallel')}
                          max={1000}
                          value={c.parallel}
                          set={(parallel) => edit({ ...c, parallel })}
                        />
                      </div>
                      {channel && <ChannelChanges previous={channel} channel={c} />}
                      {channel && (
                        <Toggle
                          title={t('acceptJobs')}
                          value={c.enabled}
                          set={(enabled) => edit({ ...c, enabled })}
                        />
                      )}
                    </>
                  )}
                  {(connect || rotate) && (
                    <section className="grid gap-3 rounded-xl border border-default p-3">
                      {connect && (
                        <label className="grid gap-1">
                          {t('apiBase')}
                          <Input
                            ref={baseUrl}
                            type="url"
                            placeholder="https://api.example.com/v1"
                            autoComplete="off"
                            maxLength={512}
                            required
                          />
                        </label>
                      )}
                      <label className="grid gap-1">
                        {t('supplierKey')}
                        <Input
                          ref={apiKey}
                          type="password"
                          autoComplete="new-password"
                          maxLength={4096}
                          required
                        />
                      </label>
                      <p className="text-control text-(--text-secondary)">{t('keyHint')}</p>
                    </section>
                  )}
                </>
              ) : step === 0 ? (
                <>
                  {model ? (
                    <Details pairs={modelFields(r.protocol, word)} />
                  ) : (
                    <>
                      <div className="grid gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>{t('modelType')}</span>
                        </div>
                        <Choices
                          values={[...modelTypes]}
                          active={typeOf(r.protocol)}
                          onChange={(v) => selectType(v as ModelType)}
                        />
                      </div>
                      {typeOf(r.protocol) === 'voice' && (
                        <div className="grid gap-2">
                          <span>{t('voiceUse')}</span>
                          <Choices
                            values={['speech', 'transcription']}
                            active={r.protocol}
                            onChange={(v) => selectProtocol(v as ModelProtocol)}
                          />
                        </div>
                      )}
                      {text && (
                        <div className="grid gap-2">
                          <span>{t('protocol')}</span>
                          <Choices
                            values={[...protocolsForType.conversation]}
                            labels={{
                              chat: word('chat'),
                              messages: word('messages'),
                              responses: word('responses'),
                            }}
                            active={r.protocol}
                            onChange={(v) => selectProtocol(v as ModelProtocol)}
                          />
                        </div>
                      )}
                    </>
                  )}
                  <div className={layout}>
                    <Code
                      title={t('modelCode')}
                      placeholder={placeholders[r.protocol].id}
                      value={r.model}
                      set={
                        model
                          ? undefined
                          : (model) =>
                              set({
                                model,
                                ...autofill(model),
                                name: !r.name || r.name === r.model ? model : r.name,
                                routes: routeList.map((route) =>
                                  route.upstream === r.model
                                    ? { ...route, upstream: model }
                                    : route,
                                ),
                              })
                      }
                    />
                    <Field
                      title={t('displayName')}
                      placeholder={t(placeholders[r.protocol].name)}
                      value={r.name ?? r.model}
                      set={(name) => set({ name })}
                    />
                  </div>
                  {text && (
                    <label className="grid gap-1">
                      {t('contextWindow')} · Token
                      <Input
                        type="number"
                        min={1}
                        max={100000000}
                        placeholder={t('autoContext')}
                        value={r.contextWindow ?? ''}
                        onChange={(e) => {
                          manualWindow.current = !!e.target.value
                          set({
                            contextWindow: e.target.value
                              ? e.target.valueAsNumber
                              : limits.contextWindow,
                          })
                        }}
                      />
                      {limits.contextWindow && (
                        <span className="text-hint text-(--text-secondary)">
                          {t('publicLimits', {
                            windowSize: limits.contextWindow.toLocaleString(),
                            output: limits.output?.toLocaleString() ?? '—',
                          })}
                        </span>
                      )}
                    </label>
                  )}
                  {suggestion && (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-tint p-3 text-control"
                      role="status"
                    >
                      {t('idTaken')}
                      <Button
                        className="min-w-0 max-w-full"
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          touch(true)
                          set({ model: suggestion })
                        }}
                      >
                        <span className="truncate" title={suggestion}>
                          {t('useCode', { code: suggestion })}
                        </span>
                      </Button>
                    </div>
                  )}
                  <div className={layout}>
                    <Toggle
                      title={t('premium')}
                      value={r.premium}
                      set={(premium) => set({ premium })}
                    />
                    <Toggle
                      title={t('listAfter')}
                      value={r.enabled}
                      set={(enabled) => set({ enabled })}
                    />
                  </div>
                </>
              ) : step === 1 ? (
                <>
                  {editable && (
                    <div className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold">
                          {t('chooseChannel')} · {word(r.protocol)}
                        </h3>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={
                            routeList.length >= 16 || live || !!model?.routes?.[0]?.connected
                          }
                          onClick={() => {
                            fail('')
                            insert(true)
                            const protocols = protocolsForType[typeOf(r.protocol)]
                            edit({ ...c, protocols: [...new Set([...c.protocols, ...protocols])] })
                          }}
                        >
                          {t('addChannel')}
                        </Button>
                      </div>
                      {routeList.length > 0 && (
                        <p className="text-control font-medium wrap-anywhere">
                          {routeList.map((r, i) => i + 1 + ' · ' + nameOf(r.channel)).join(' → ')}
                        </p>
                      )}
                      {channels.length > 6 && (
                        <Input
                          placeholder={t('filterChannel')}
                          value={search}
                          onChange={(e) => find(e.target.value)}
                        />
                      )}
                      <GlideList
                        rows="button"
                        className="grid max-h-44 gap-1 overflow-y-auto rounded-xl border border-default p-1"
                      >
                        {compatible.map((ch) => {
                          const index = routeList.findIndex((x) => x.channel === ch.id)
                          return (
                            <button
                              type="button"
                              disabled={index < 0 && routeList.length >= 16}
                              aria-pressed={index >= 0}
                              className="focus-ring relative flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg p-2 text-left aria-pressed:bg-(--bg-selected)"
                              key={ch.id}
                              onClick={() => toggleRoute(ch.id)}
                            >
                              <span className="min-w-0 truncate">
                                {channelName(ch)} · {ch.provider} · {ch.id} ·{' '}
                                {t(ch.baseUrl ? 'liveRoute' : 'simulation')}
                              </span>
                              {!ch.enabled && <Tag value="paused" />}
                              {index >= 0 && (
                                <span className="shrink-0 font-medium">
                                  {t('priority')} {index + 1}
                                </span>
                              )}
                            </button>
                          )
                        })}
                        {!compatible.length && (
                          <p className="p-2 text-control">{t('noCompatible')}</p>
                        )}
                      </GlideList>
                    </div>
                  )}
                  {routeList.map((v, i) => (
                    <section
                      key={v.channel}
                      className="grid min-w-0 gap-3 rounded-xl border border-default p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold wrap-anywhere">
                          {i + 1} · {nameOf(v.channel)}
                        </h3>
                        {editable && (
                          <div className="flex flex-wrap gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              type="button"
                              disabled={!i}
                              onClick={() => move(i, -1)}
                            >
                              {t('moveUp')}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              type="button"
                              disabled={i === routeList.length - 1}
                              onClick={() => move(i, 1)}
                            >
                              {t('moveDown')}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              type="button"
                              onClick={() => toggleRoute(v.channel)}
                            >
                              {t('unlink')}
                            </Button>
                          </div>
                        )}
                      </div>
                      <label className="grid gap-1">
                        {t('upstreamModel')}
                        <Input
                          required
                          maxLength={128}
                          placeholder={placeholders[r.protocol].id}
                          readOnly={!editable}
                          value={v.upstream}
                          onChange={(e) => changeRoute(v.channel, { upstream: e.target.value })}
                        />
                      </label>
                      {v.connected && (
                        <ProviderModels
                          key={v.channel + r.protocol}
                          channel={channels.find((ch) => ch.id === v.channel)!}
                          protocol={r.protocol}
                          choose={(upstream) => {
                            changeRoute(v.channel, { upstream })
                            touch(true)
                          }}
                        />
                      )}
                      {text ? (
                        <TokenRates
                          kind="procurement"
                          value={v}
                          set={(fields) => changeRoute(v.channel, fields)}
                        />
                      ) : (
                        <Quantity
                          title={t('procurement') + ' · ¥ / ' + unit(r.protocol)}
                          decimal
                          value={v.costOut}
                          max={1e9}
                          scale={1e6}
                          set={(costOut) => changeRoute(v.channel, { costOut })}
                        />
                      )}
                    </section>
                  ))}
                </>
              ) : (
                <>
                  {text ? (
                    <TokenRates kind="salePrice" value={r} set={set} />
                  ) : (
                    <Quantity
                      title={t('basePrice') + ' · ¥ / ' + unit(r.protocol)}
                      value={r.output}
                      max={MAX_SALE_RATE}
                      scale={MICRO_CNY_PER_YUAN}
                      set={(v) => set({ output: v })}
                    />
                  )}
                  <section className="grid min-w-0 gap-2 rounded-xl border border-default p-3">
                    <Quantity
                      title={t('multiplier')}
                      min={1}
                      max={MAX_RATE_MULTIPLIER * 1_000_000}
                      scale={1_000_000}
                      value={(r.multiplier ?? 1) * 1_000_000}
                      set={(v) => set({ multiplier: v / 1_000_000 })}
                    />
                    <p className="text-hint text-(--text-secondary)">{t('multiplierHint')}</p>
                    <p className="text-control font-medium tabular-nums" aria-live="polite">
                      {t('salePrice')} ·{' '}
                      {Number.isFinite(r.multiplier ?? 1) &&
                      Number.isFinite(r.input) &&
                      Number.isFinite(r.output)
                        ? price(r)
                        : '—'}
                    </p>
                  </section>
                  {pricingOnly && <TokenRates kind="procurement" value={r} set={set} />}
                  <details>
                    <summary className="focus-ring cursor-pointer py-2 text-control font-medium">
                      {t('tryRouting')}
                    </summary>
                    <RouteEstimate rate={r} channels={channels} used={used} products={products} />
                  </details>
                  <details className="min-w-0 rounded-xl border border-default p-3 text-control">
                    <summary className="focus-ring cursor-pointer font-medium">
                      {t('limits')} · {r.maxOutput} {text ? t('tokensUnit') : unit(r.protocol)} ·{' '}
                      {t('dailyCny', { amount: r.budget / 1e6 })}
                    </summary>
                    <div className="mt-3 grid gap-3">
                      <div className={layout}>
                        {(!!r.simulated ||
                          (r.protocol !== 'transcription' && r.protocol !== 'image')) && (
                          <Quantity
                            title={
                              (text ? t('maxOutput') : t('maxPerCall')) +
                              ' · ' +
                              (text ? t('tokensUnit') : unit(r.protocol))
                            }
                            value={r.maxOutput}
                            max={
                              isTextModel(r.protocol)
                                ? 64000
                                : !r.simulated && r.protocol === 'speech'
                                  ? 10000
                                  : mediaLimits[r.protocol]
                            }
                            set={(maxOutput) => set({ maxOutput })}
                          />
                        )}
                        <Quantity
                          title={t('budgetCny')}
                          value={r.budget}
                          max={1e12}
                          scale={1e6}
                          set={(budget) => set({ budget })}
                        />
                      </div>
                      <p className="text-(--text-secondary)">{t('budgetHelp')}</p>
                      {!text && (
                        <p>
                          {t('maxHold')} ·{' '}
                          {modelMoney(
                            charge(r, { input: 0, output: r.maxOutput, cached: 0, writes: 0 }),
                          )}
                        </p>
                      )}
                      {pricingOnly && (
                        <div className={layout}>
                          <Toggle
                            title={t('premium')}
                            value={r.premium}
                            set={(premium) => set({ premium })}
                          />
                          <Toggle
                            title={t('listAfter')}
                            value={r.enabled}
                            set={(enabled) => set({ enabled })}
                          />
                        </div>
                      )}
                    </div>
                  </details>
                  <ModelChanges previous={previous ?? model} rate={r} channels={channels} />
                  {wizard && (
                    <details className="min-w-0 text-control">
                      <summary className="focus-ring cursor-pointer font-medium">
                        {t('modelDetail')} · {r.name}
                      </summary>
                      <section className="mt-2 rounded-xl bg-muted p-3">
                        <PlanSummary rate={r} channels={channels} />
                      </section>
                    </details>
                  )}
                </>
              )}
              {final && !editingChannel && !r.simulated && (
                <p className="rounded-lg bg-warning-tint p-3 text-control">
                  {t(live ? 'reviewProvider' : 'liveRoute')}
                </p>
              )}
              {final && (
                <label className="grid gap-1">
                  {t('reason')}
                  <Textarea
                    rows={2}
                    required
                    maxLength={300}
                    value={inserting ? channelReason : reason}
                    placeholder={t(
                      editingChannel ? 'reasonHint' : pricingOnly ? 'priceReason' : 'modelReason',
                    )}
                    onChange={(e) => (inserting ? explainChannel : explain)(e.target.value)}
                  />
                  <span className="text-hint text-(--text-secondary)">
                    {t(review ? 'reviewNote' : 'confirmNote')}
                  </span>
                </label>
              )}
            </div>
            <div className="grid gap-3 border-t border-default p-4 sm:px-6">
              {error && <Alert code={error} />}
              <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
                {wizard && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mr-auto"
                    disabled={busy}
                    onClick={save}
                  >
                    {t('saveForLater')}
                  </Button>
                )}
                <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
                  {t('cancel')}
                </Button>
                {wizard && step > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      fail('')
                      go(step - 1)
                    }}
                  >
                    {t('backStep')}
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={
                    busy || !!suggestion || (final && !(inserting ? channelReason : reason).trim())
                  }
                >
                  {t(
                    inserting
                      ? 'addAndBind'
                      : !final
                        ? 'nextStep'
                        : review
                          ? 'apply'
                          : rotate
                            ? 'rotateProvider'
                            : 'addChannel',
                  )}
                </Button>
              </div>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
