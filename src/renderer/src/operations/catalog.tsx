import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isTextModel, type CatalogRate, type StaffData } from '@shared/operations'
import { HugeiconsIcon } from '@hugeicons/react'
import { Add01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { GlideList } from '@renderer/components/glide-list'
import { Choices, DataRows, Panel, Tag } from './display'
import type { Open } from './draft'
import { newModelDraft } from './draft'
import { useWords } from './words'
import { typeOf, modelTypes, useRates, sampleUsage, type routingPreview } from './model-display'
import type { Go, Route } from './admin-views'
import { chooseUpstream } from '@shared/operations-routing'
import { ModelIcon } from './model-icon'
import { PlanSummary, ChannelSummary } from './catalog-fields'
import { RouteEstimate } from './route-estimate'
import { ModelChanges } from './catalog-compare'
import { ProviderModels } from './provider-models'
import { freeCode, usedModelCodes, preset } from './model-presets'

function List({
  labels,
  rows,
  ids,
  select,
  selected,
}: {
  labels: string[]
  rows: ReactNode[][]
  ids: string[]
  select?: (id: string) => void
  selected?: string
}) {
  const { t } = useWords()
  const [page, change] = useState(() =>
    selected ? Math.max(0, Math.floor(ids.indexOf(selected) / 12)) : 0,
  )
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 12) - 1))
  const offset = current * 12
  return (
    <>
      <DataRows
        labels={labels}
        rows={rows.slice(offset, offset + 12)}
        open={select ? (i) => select(ids[i + offset]!) : undefined}
        selected={selected ? ids.indexOf(selected) - offset : undefined}
        filtered
      />
      {rows.length > 12 && (
        <div className="mt-3 flex items-center justify-end gap-3">
          <Button
            size="sm"
            variant="outline"
            disabled={!current}
            onClick={() => change(current - 1)}
          >
            {t('previous')}
          </Button>
          <span>
            {current + 1} / {Math.ceil(rows.length / 12)}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={offset + 12 >= rows.length}
            onClick={() => change(current + 1)}
          >
            {t('next')}
          </Button>
        </div>
      )}
    </>
  )
}
type Props = {
  data: StaffData
  open: Open
  preview: ReturnType<typeof routingPreview>
  go: Go
  route: Route
}
export function Catalog({ data, open, preview, go, route }: Props) {
  const { word, t } = useWords()
  const { price, modelName, channelName } = useRates()
  const [page, view] = useState(
    route.filter === 'upstreams' || route.filter === 'history' ? route.filter : 'modelList',
  )
  const [attention, showProblems] = useState(route.filter === 'attention')
  const [filter, filterBy] = useState(route.catalog?.type ?? 'all')
  const [query, search] = useState(route.catalog?.query ?? '')
  const [selected, select] = useState(route.record ?? '')
  const detail = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!route.record) return
    const target = detail.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  }, [route.record])
  function focusPane(value: string) {
    select(value)
    requestAnimationFrame(() => {
      const target = (value ? detail : list).current
      if (!target) return
      const rect = target.getBoundingClientRect()
      if (
        (value ? list : detail).current?.getClientRects().length === 0 ||
        rect.top < 0 ||
        rect.top >= window.innerHeight
      ) {
        target.focus({ preventScroll: true })
        target.scrollIntoView({ block: 'start' })
      }
    })
  }
  const edit = ['operator', 'owner'].includes(data.role)
  const see = data.role !== 'support'
  const history = page === 'history'
  const channels = data.channels
  const routes = page === 'upstreams'
  const existing = usedModelCodes(data)
  const add = (starter?: CatalogRate) => open(newModelDraft(data, starter))
  const { usage, problems } = preview
  const term = query.trim().toLowerCase()
  const match = (...labels: (string | undefined)[]) =>
    labels.some((s) => s?.toLowerCase().includes(term))
  const filtered = channels.filter(
    (c) =>
      match(c.id, c.provider, c.name, channelName(c)) &&
      (filter === 'all' || c.protocols.some((p) => typeOf(p) === filter)),
  )
  const matchingChannels = new Set(
    channels.filter((c) => match(c.id, c.name, c.provider, channelName(c))).map((c) => c.id),
  )
  const items = (history ? data.history : data.models).filter(
    (m) =>
      (!attention || problems.has(m.model)) &&
      (match(modelName(m), m.model, word(typeOf(m.protocol)), word(m.protocol)) ||
        m.routes?.some((r) => matchingChannels.has(r.channel) || match(r.upstream))) &&
      (filter === 'all' || typeOf(m.protocol) === filter),
  )
  const id = (m: CatalogRate) => (history ? m.model + '@' + m.version : m.model)
  const focus = items.find((m) => id(m) === selected)
  const c = filtered.find((c) => c.id === selected)
  const issue = focus && !history && problems.get(focus.model)
  const source = {
    ...route,
    record: routes ? c?.id : focus && id(focus),
    filter: routes || history ? page : attention ? 'attention' : '',
    catalog: { type: filter, query },
  }
  const current = data.models.find((m) => m.model === focus?.model)
  const pending = data.catalogReviews.filter((r) => (r.kind === 'changeChannel') === routes)
  const waiting = pending.find((r) => r.target === (routes ? c?.id : focus?.model))
  const requests = pending.filter((r) => match(r.name ?? '', r.target, r.id))
  const seeReview = (id: string) => go('reviews', id, '', id, source)
  const bound = data.models.filter((m) => m.routes?.some((r) => r.channel === c?.id))
  const remaining = channels.filter((ch) => ch.id !== c?.id)
  const fallback = bound.filter((m) => {
    if (!m.enabled) return false
    const { input, output } = sampleUsage(m)
    return !!chooseUpstream(
      m.protocol,
      m.routes ?? [],
      remaining,
      input,
      output,
      m.budget - usage(m.model),
    ).route
  })
  const impacted = bound.filter((m) => m.enabled && !fallback.includes(m))
  const modify = (m: CatalogRate, startStep: 0 | 1 | 2 = 0) =>
    open({
      action: m.routes ? 'publishModel' : 'price',
      target: m.model,
      catalog: {
        model: m,
        previous: current,
        channels,
        version: current?.version ?? m.version,
        used: usage(m.model),
        startStep: m.routes ? startStep : 2,
      },
    })
  const reset = () => {
    search('')
    showProblems(false)
    filterBy('all')
    select('')
  }
  const showing =
    !!selected &&
    (routes ? filtered.some((r) => r.id === selected) : items.some((r) => id(r) === selected))
  return (
    <div className="@container/catalog grid min-w-0 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choices
          values={see ? ['modelList', 'upstreams', 'history'] : ['modelList', 'history']}
          active={page}
          onChange={(v) => {
            view(v)
            reset()
          }}
        />
        {edit && !history && (
          <div className="flex flex-wrap gap-2">
            {routes ? (
              <Button
                onClick={() => open({ action: 'addChannel', target: '', catalog: { channels } })}
              >
                {t('addChannel')}
              </Button>
            ) : (
              <Button onClick={() => add()}>
                <HugeiconsIcon icon={Add01Icon} strokeWidth={1.9} />
                {t('addModel')}
              </Button>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Choices
          values={['all', ...modelTypes]}
          active={filter}
          onChange={(v) => {
            filterBy(v)
            select('')
          }}
        />
        {page === 'modelList' && (problems.size > 0 || attention) && (
          <Button
            size="sm"
            variant={attention ? 'secondary' : 'outline'}
            aria-pressed={attention}
            onClick={() => {
              showProblems(!attention)
              select('')
            }}
          >
            {t('checkRouting')} · {problems.size}
          </Button>
        )}
        <Input
          className="w-full sm:max-w-64"
          aria-label={t('search')}
          placeholder={t(routes ? 'filterChannel' : 'filterModel')}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            select('')
          }}
        />
      </div>
      {!history && !attention && !!requests.length && (
        <div className="grid min-w-0 gap-1 rounded-xl bg-warning-tint p-3 text-control">
          <span className="px-2 font-medium">
            {t('pendingReviews')} · {requests.length}
          </span>
          <GlideList rows="button" className="grid min-w-0 gap-1">
            {requests.slice(0, 3).map((r) => (
              <button
                type="button"
                key={r.id}
                className="focus-ring relative flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left"
                onClick={() => seeReview(r.id)}
              >
                <span className="min-w-0 flex-1 truncate" title={r.target}>
                  {r.name && <strong>{r.name} · </strong>}
                  {r.target}
                </span>
                <span>{t('seeApplication')} →</span>
              </button>
            ))}
          </GlideList>
          {requests.length > 3 && (
            <Button
              size="sm"
              className="w-fit"
              variant="outline"
              onClick={() => go('reviews', '', 'pending', undefined, source)}
            >
              {t('allPending')} →
            </Button>
          )}
        </div>
      )}
      <div
        className={
          'grid min-w-0 items-start gap-4 ' +
          (showing ? '@4xl/catalog:grid-cols-[minmax(0,1fr)_minmax(20rem,0.62fr)]' : '')
        }
      >
        <div
          tabIndex={-1}
          ref={list}
          className={
            'min-w-0 scroll-mt-20 outline-none ' + (showing ? 'hidden @4xl/catalog:block' : '')
          }
        >
          <Panel
            title={word(page)}
            action={
              <span className="text-control text-(--text-secondary)">
                {routes ? filtered.length : items.length}
              </span>
            }
          >
            {(routes ? !filtered.length : !items.length) &&
              (!!query || filter !== 'all' || attention) && (
                <Button size="sm" variant="outline" onClick={reset}>
                  {t('reset')}
                </Button>
              )}
            {routes ? (
              <List
                key={page + filter + term}
                labels={['channelName', 'supplier', 'jobsToday', 'state']}
                ids={filtered.map((c) => c.id)}
                rows={filtered.map((c) => [
                  <span className="grid gap-1 font-medium">
                    {channelName(c)} {c.baseUrl && <Tag value="liveRoute" />}
                    <span className="text-hint font-normal text-(--text-secondary)">{c.id}</span>
                  </span>,
                  c.provider,
                  c.calls,
                  <Tag value={c.enabled ? 'enabled' : 'paused'} />,
                ])}
                selected={c?.id}
                select={focusPane}
              />
            ) : (
              <List
                key={page + filter + term}
                labels={['model', 'modelType', history ? 'version' : 'salePrice', 'state']}
                ids={items.map(id)}
                rows={items.map((m) => [
                  <span className="flex items-center gap-2 font-medium">
                    <ModelIcon model={modelName(m)} />
                    {modelName(m)}
                  </span>,
                  word(typeOf(m.protocol) === 'voice' ? m.protocol : typeOf(m.protocol)),
                  history ? 'v' + m.version : price(m),
                  <Tag
                    value={
                      (!history && problems.get(m.model)) || (m.enabled ? 'enabled' : 'paused')
                    }
                  />,
                ])}
                selected={focus ? id(focus) : undefined}
                select={focusPane}
              />
            )}
          </Panel>
        </div>
        <div
          tabIndex={-1}
          ref={detail}
          className={'min-w-0 scroll-mt-20 outline-none ' + (showing ? '' : 'hidden')}
        >
          {showing && (
            <Button className="mb-3" variant="outline" size="sm" onClick={() => focusPane('')}>
              ← {t('returnList')}
            </Button>
          )}
          {routes
            ? c && (
                <Panel title={<span className="wrap-anywhere">{channelName(c)}</span>}>
                  <div className="grid gap-4">
                    {edit && (
                      <div className="flex flex-wrap gap-2">
                        {waiting ? (
                          <Button onClick={() => seeReview(waiting.id)}>
                            {t('pendingModel')} →
                          </Button>
                        ) : (
                          <Button
                            onClick={() =>
                              open({
                                action: 'changeChannel',
                                target: c.id,
                                catalog: { channel: c, channels },
                              })
                            }
                          >
                            {t('changeChannel')}
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          disabled={!c.enabled}
                          onClick={() =>
                            open({
                              action: 'stopChannel',
                              target: c.id,
                              summary:
                                (waiting ? t('invalidateReview') + ' ' : '') +
                                t('stopChannelHint') +
                                ' ' +
                                t('channelImpact') +
                                ' ' +
                                t('hasBackup') +
                                ' ' +
                                fallback.length +
                                ' · ' +
                                t('noBackup') +
                                ' ' +
                                (impacted.map((m) => m.name ?? m.model).join(' · ') || '0'),
                            })
                          }
                        >
                          {t('stopChannel')}
                        </Button>
                      </div>
                    )}{' '}
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-fit"
                      onClick={() => go('requests', c.id, 'channelCode', undefined, source)}
                    >
                      {t('viewCalls')} →
                    </Button>
                    {c.baseUrl && (
                      <div className="grid min-w-0 gap-3 rounded-xl border border-default p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Tag value="liveRoute" />
                          {data.canConnect && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                open({
                                  action: 'rotateProvider',
                                  target: c.id,
                                  catalog: { channel: c, channels },
                                })
                              }
                            >
                              {t('rotateProvider')}
                            </Button>
                          )}
                        </div>
                        <span className="text-control wrap-anywhere">{c.baseUrl}</span>
                        {edit && (
                          <ProviderModels
                            key={c.id + c.version}
                            channel={c}
                            choose={(upstream, protocol) => {
                              const rate = preset(protocol)
                              const slug = upstream.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
                              add({
                                ...rate,
                                name: upstream.slice(0, 64),
                                model: freeCode(existing, /^[a-z]/.test(slug) ? slug : 'm-' + slug),
                                simulated: 0,
                                maxOutput:
                                  protocol === 'image'
                                    ? 1
                                    : protocol === 'transcription'
                                      ? 120
                                      : rate.maxOutput,
                                routes: [
                                  {
                                    channel: c.id,
                                    connected: true,
                                    upstream,
                                    costIn: rate.costIn,
                                    costOut: rate.costOut,
                                    costCached: rate.costCached,
                                    costWrite: rate.costWrite,
                                  },
                                ],
                              })
                            }}
                          />
                        )}
                      </div>
                    )}
                    <ChannelSummary channel={c} />
                    <div className="rounded-lg bg-muted p-3 text-control tabular-nums">
                      <p>
                        {t('usedToday')} · ¥{c.used / 1e6} / ¥{c.budget / 1e6}
                      </p>
                      <p>
                        {t('inFlight')} · {c.active} / {c.parallel}
                      </p>
                    </div>
                    <div className="grid max-h-56 min-w-0 gap-2 overflow-y-auto">
                      <h3 className="font-medium">
                        {t('mappedModels')} · {bound.length}
                      </h3>
                      <GlideList rows="button" className="grid min-w-0 gap-1">
                        {bound.map((m) => (
                          <button
                            key={m.model}
                            className="focus-ring relative cursor-pointer rounded-lg px-2 py-1.5 text-left wrap-anywhere"
                            type="button"
                            onClick={() => go('models', '', '', m.model, source)}
                          >
                            <span className="font-medium text-link">{modelName(m)} ↗</span> ·{' '}
                            {m.routes?.find((r) => r.channel === c.id)?.upstream}
                          </button>
                        ))}
                      </GlideList>
                    </div>
                    {bound.length > 0 && (
                      <p className="text-hint text-(--text-secondary)">{t('channelImpact')}</p>
                    )}
                    {!!impacted.length && (
                      <p className="rounded-lg bg-warning-tint p-2 text-control wrap-anywhere text-warning">
                        {t('noBackup')} · {impacted.map((m) => m.name ?? m.model).join(' · ')}
                      </p>
                    )}
                    {!!fallback.length && (
                      <p className="text-control wrap-anywhere">
                        {t('hasBackup')} · {fallback.map((m) => m.name ?? m.model).join(' · ')}
                      </p>
                    )}
                  </div>
                </Panel>
              )
            : focus && (
                <Panel
                  title={<span className="wrap-anywhere">{modelName(focus)}</span>}
                  action={
                    <span className="text-control text-(--text-secondary)">v{focus.version}</span>
                  }
                >
                  <div className="grid min-w-0 gap-3">
                    {issue && (
                      <div className="grid gap-2 rounded-xl bg-warning-tint p-3 text-control">
                        <strong>{word(issue)}</strong>
                        {edit && !waiting && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-fit"
                            onClick={() => modify(focus, 1)}
                          >
                            {t('mapRoutes')} →
                          </Button>
                        )}
                      </div>
                    )}
                    {edit && (
                      <div className="flex flex-wrap gap-2">
                        {waiting ? (
                          <Button onClick={() => seeReview(waiting.id)}>
                            {t('pendingModel')} →
                          </Button>
                        ) : (
                          (!history || !!focus.routes === !!current?.routes) && (
                            <>
                              <Button onClick={() => modify(focus, history ? 0 : 2)}>
                                {t(history ? 'restorePlan' : 'price')}
                              </Button>
                              {!history && focus.routes && (
                                <Button variant="outline" onClick={() => modify(focus)}>
                                  {t('editModel')}
                                </Button>
                              )}
                            </>
                          )
                        )}
                        {!history && !!focus.routes && (
                          <Button
                            variant="outline"
                            onClick={() =>
                              add({
                                ...focus,
                                simulated: focus.routes?.[0]?.connected ? 0 : 1,
                                model: freeCode(existing, focus.model + '-copy'),
                                name:
                                  (focus.name ?? focus.model).slice(0, 52) +
                                  ' · ' +
                                  t('copySuffix'),
                                version: 0,
                              })
                            }
                          >
                            {t('copyModel')}
                          </Button>
                        )}
                        {!history &&
                          !waiting &&
                          !focus.routes &&
                          !!focus.simulated &&
                          isTextModel(focus.protocol) && (
                            <Button
                              variant="outline"
                              onClick={() =>
                                open({
                                  action: 'publishModel',
                                  target: focus.model,
                                  catalog: {
                                    model: { ...focus, name: focus.model },
                                    channels,
                                    convert: true,
                                  },
                                })
                              }
                            >
                              {t('mapRoutes')}
                            </Button>
                          )}
                        {!history && (
                          <Button
                            variant="outline"
                            disabled={!focus.enabled}
                            onClick={() =>
                              open({
                                action: 'pause',
                                target: focus.model,
                                summary:
                                  (waiting ? t('invalidateReview') + ' ' : '') + t('pauseImpact'),
                              })
                            }
                          >
                            {t('pauseModel')}
                          </Button>
                        )}
                      </div>
                    )}{' '}
                    {!history && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            go('requests', focus.model, 'modelCode', undefined, source)
                          }
                        >
                          {t('viewCalls')} →
                        </Button>
                      </div>
                    )}
                    {history && see && focus.routes && current?.version !== focus.version && (
                      <ModelChanges previous={current} rate={focus} channels={channels} />
                    )}
                    {see && !history && (
                      <details>
                        <summary className="focus-ring cursor-pointer py-2 text-control font-medium">
                          {t('tryRouting')}
                        </summary>
                        <RouteEstimate
                          key={focus.model + '@' + focus.version}
                          products={data.products}
                          rate={focus}
                          channels={channels}
                          used={usage(focus.model)}
                        />
                      </details>
                    )}
                    {see ? (
                      <PlanSummary
                        rate={focus}
                        channels={channels}
                        openChannel={
                          history
                            ? undefined
                            : (channel) => go('models', '', 'upstreams', channel, source)
                        }
                      />
                    ) : (
                      <p className="wrap-anywhere">
                        {modelName(focus)} · {price(focus)} · {word(typeOf(focus.protocol))}
                      </p>
                    )}
                  </div>
                </Panel>
              )}
        </div>
      </div>
    </div>
  )
}
