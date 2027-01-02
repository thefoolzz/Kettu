import { modelMoney } from '@renderer/lib/model-money'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import type { StaffData } from '@shared/operations'
import { Button } from '@renderer/components/ui/button'
import { DataRows, Details, Metrics, Panel, Tag } from './display'
import { useWords } from './words'
import { ProductCards, ReviewDetail } from './admin-actions'
import type { Open } from './draft'
import { Catalog } from './catalog'
import { modelFields, routingPreview, useRates } from './model-display'
import { mediaUnits } from '@shared/operations'

export type Page =
  | 'overview'
  | 'users'
  | 'products'
  | 'orders'
  | 'requests'
  | 'entries'
  | 'reviews'
  | 'models'
  | 'videoAssets'
  | 'settings'
  | 'events'
export interface Route {
  view: Page
  q: string
  page: number
  filter: string
  record?: string
  catalog?: { type: string; query: string }
}
export type Go = (view: Page, q?: string, filter?: string, record?: string, source?: Route) => void
type Props = { data: StaffData; route: Route; open: Open; go: Go; paginate: (page: number) => void }

function ChannelHealth({
  data,
  go,
  preview,
}: {
  data: StaffData
  go: Go
  preview: ReturnType<typeof routingPreview>
}) {
  const { t, number, money } = useWords()
  const { modelName } = useRates()
  const [page, setPage] = useState(0)
  const rows = new Map(data.health.map((h) => [h.model, h]))
  const priority = (id: string) => {
    const problem = preview.problems.get(id)
    return problem === 'sampleBlocked' ? 0 : problem === 'usingBackup' ? 1 : problem ? 2 : 3
  }
  const sorted = [...data.models].sort((a, b) => priority(a.model) - priority(b.model))
  const size = 8
  const models = sorted.slice(page * size, (page + 1) * size)
  return (
    <Panel
      title={t('health')}
      action={
        sorted.length > size && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>
              {t('previous')}
            </Button>
            <span>
              {page + 1} / {Math.ceil(sorted.length / size)}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={(page + 1) * size >= sorted.length}
              onClick={() => setPage(page + 1)}
            >
              {t('next')}
            </Button>
          </div>
        )
      }
    >
      <DataRows
        labels={[
          'model',
          'requests',
          'successful',
          'failed',
          'uncertain',
          'failureRate',
          ...(data.role === 'support' ? [] : ['dailyLimit']),
        ]}
        open={(i) => go('models', '', '', models[i]!.model)}
        rows={models.map((m) => {
          const row = rows.get(m.model)
          const used = preview.usage(m.model)
          const issue = preview.problems.get(m.model)
          const total = (row?.successful ?? 0) + (row?.failed ?? 0)
          return [
            <span className="grid gap-1 font-medium">
              {modelName(m)}
              {issue && <Tag value={issue} />}
            </span>,
            row?.requests ?? 0,
            row?.successful ?? 0,
            row?.failed ?? 0,
            row?.uncertain ?? 0,
            total ? number((100 * row!.failed) / total) + '%' : '—',
            ...(data.role === 'support'
              ? []
              : [money(used / 10000) + ' / ' + money(m.budget / 10000)]),
          ]
        })}
      />
    </Panel>
  )
}
function Overview({ go, data }: Pick<Props, 'go' | 'data'>) {
  const { t, word, money, number } = useWords()
  const r = data.report
  if (!('users' in r)) return null
  const tasks: [string, number, Page, string][] = [
    ['pendingReviews', r.pending, 'reviews', 'pending'],
    ['unpaidCredits', r.unpaidCredits, 'orders', 'paid'],
    ['uncertain', r.uncertain, 'requests', 'uncertain'],
  ]
  const pending = tasks.filter(([, count]) => count > 0)
  return (
    <div className="grid min-w-0 gap-5">
      <Metrics
        items={[
          ['users', number(r.users)],
          ['members', number(r.members)],
          ['requests', number(r.requests)],
          data.role === 'support'
            ? ['active', number(r.active)]
            : ['net', money(r.income - r.refunds)],
        ]}
      />
      <Panel
        title={t('tasks')}
        action={
          <Button variant="outline" size="sm" onClick={() => go('reviews')}>
            {t('reviews')}
          </Button>
        }
      >
        {pending.length === 0 ? (
          <p className="text-control text-(--text-secondary)">{t('allCaughtUp')}</p>
        ) : (
          <DataRows
            labels={['action', 'taskCount']}
            rows={pending.map(([label, count]) => [
              word(label),
              <span className="font-semibold text-warning">{number(count)} →</span>,
            ])}
            open={(index) => {
              const task = pending[index]!
              go(task[2], '', task[3])
            }}
          />
        )}
      </Panel>
    </div>
  )
}
function System({ data, open }: { data: StaffData; open: Open }) {
  const { t, word } = useWords()
  const edit = ['operator', 'owner'].includes(data.role)
  return (
    <div className="grid gap-5">
      <Panel
        title={t('myAccount')}
        action={
          <Button
            size="sm"
            variant="outline"
            onClick={() => open({ action: 'changePassword', target: data.actor })}
          >
            {t('changePassword')}
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="wrap-anywhere">{data.actor}</span>
          <Tag value={data.role} />
        </div>
      </Panel>
      <Panel
        title={t('notice')}
        action={
          edit && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                open({ action: 'notice', target: 'notice', values: { text: data.notice } })
              }
            >
              {t('edit')}
            </Button>
          )
        }
      >
        <p className="whitespace-pre-wrap wrap-anywhere">{data.notice || t('empty')}</p>
      </Panel>
      <Panel
        title={t('payments')}
        action={<Tag value={data.paymentsPaused ? 'paused' : 'enabled'} />}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {edit && (
            <Button
              variant="outline"
              onClick={() =>
                open({
                  action: 'payments',
                  target: 'payments',
                  summary: t(data.paymentsPaused ? 'resume' : 'retire'),
                  values: { enabled: data.paymentsPaused ? 0 : 1 },
                })
              }
            >
              {t(data.paymentsPaused ? 'resume' : 'retire')}
            </Button>
          )}
        </div>
      </Panel>
      {data.role === 'owner' && (
        <Panel
          title={t('staff')}
          action={
            <Button
              variant="outline"
              onClick={() =>
                open({ action: 'newStaff', target: '', values: { role: 'support', enabled: 1 } })
              }
            >
              {t('newStaff')}
            </Button>
          }
        >
          <DataRows
            labels={['accountId', 'role', 'state', 'action']}
            rows={data.accounts.map((a) => [
              a.id,
              word(a.role),
              <Tag value={!a.enabled ? 'disabled' : a.temporary ? 'pendingPassword' : 'enabled'} />,
              a.role !== 'owner' && (
                <span className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      open({
                        action: 'staff',
                        target: a.id,
                        values: { role: a.role, enabled: a.enabled },
                      })
                    }
                  >
                    {t('edit')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => open({ action: 'resetPassword', target: a.id })}
                  >
                    {t('resetPassword')}
                  </Button>
                </span>
              ),
            ])}
          />
        </Panel>
      )}
    </div>
  )
}
function Customer({
  index,
  data,
  open,
  go,
}: {
  index: number
  data: StaffData
  open: Open
  go: Go
}) {
  const { t, word, date } = useWords()
  const u = data.users[index]!
  const support = ['owner', 'support'].includes(data.role)
  return (
    <div className="grid gap-4">
      <Details
        pairs={[
          ['memberId', u.id],
          ['email', u.email],
          ['validUntil', date(u.memberUntil)],
          ['cycleEnd', date(u.cycleEnd)],
          ['available', modelMoney(u.available)],
          ['monthLeft', modelMoney(u.monthly)],
          ['packLeft', modelMoney(u.pack)],
          ['packUseStatus', t(u.spendPack ? 'enabled' : 'disabled')],
          ['bonus', modelMoney(u.bonus)],
          ['held', modelMoney(u.held)],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {(['orders', 'entries', 'requests'] as const).map((view) => (
          <Button key={view} size="sm" variant="outline" onClick={() => go(view, u.id)}>
            {t(view)}
          </Button>
        ))}
        {support && (
          <Button
            size="sm"
            onClick={() =>
              open({ action: 'grant', target: u.id, values: { points: 100, days: 30 } })
            }
          >
            {t('grant')}
          </Button>
        )}
        {support && u.cycleEnd > data.report.at && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              open({
                action: 'extend',
                target: u.id,
                values: { days: 1, cycleEnd: u.cycleEnd, memberUntil: u.memberUntil },
              })
            }
          >
            {t('extend')}
          </Button>
        )}
        {['operator', 'owner'].includes(data.role) && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              open({
                action: 'lock',
                target: u.id,
                values: { enabled: u.locked ? 0 : 1 },
                summary: t(u.locked ? 'reopen' : 'restricted'),
              })
            }
          >
            {t('lock')}
          </Button>
        )}
      </div>
      <h3 className="font-semibold">{t('periods')}</h3>
      <DataRows
        labels={['source', 'at', 'expiry', 'points']}
        rows={data.periods.map((p) => [p.id, date(p.starts), date(p.ends), modelMoney(p.points)])}
      />
      <h3 className="font-semibold">{t('batches')}</h3>
      <DataRows
        labels={['source', 'remaining', 'held', 'expiry']}
        rows={data.batches.map((b) => [
          b.source,
          modelMoney(b.remaining),
          modelMoney(b.held),
          b.expires ? date(b.expires) : t('unlimited'),
        ])}
      />
      <h3 className="font-semibold">{t('sessions')}</h3>
      <DataRows
        labels={['device', 'at', 'expiry', 'action']}
        rows={data.sessions.map((s) => [
          word(s.device),
          date(s.created),
          date(s.expires),
          support && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => open({ action: 'revoke', target: s.id, values: { user: u.id } })}
            >
              {t('revoke')}
            </Button>
          ),
        ])}
      />
    </div>
  )
}

export function AdminViews({ data, route, go, open, paginate }: Props) {
  const { t, word, date, money } = useWords()
  const [selected, select] = useState(route.record ?? '')
  const details = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const { view, q, page } = route
  const preview = useMemo(() => (view === 'models' ? routingPreview(data) : null), [view, data])
  const support = ['owner', 'support'].includes(data.role)
  const ops = ['owner', 'operator'].includes(data.role)
  let rows: ReactNode[][] = [],
    labels: string[] = [],
    detail: ReactNode
  let index = -1
  let ids: string[] = []
  const jump = (view: Page, user: string, record?: string) => (
    <Button size="sm" variant="outline" onClick={() => go(view, user, '', record)}>
      {t(view)}
    </Button>
  )
  switch (view) {
    case 'overview':
      return <Overview data={data} go={go} />
    case 'settings':
      return <System data={data} open={open} />
    case 'models':
      return (
        <div className="grid min-w-0 gap-5">
          <Catalog data={data} open={open} route={route} go={go} preview={preview!} />
          <details className="grid min-w-0 gap-3">
            <summary className="focus-ring cursor-pointer py-2 font-medium">
              {t('channelHealth')}
            </summary>
            <ChannelHealth data={data} go={go} preview={preview!} />
          </details>
        </div>
      )
    case 'products':
      return <ProductCards data={data} open={open} />
    case 'users': {
      labels = ['user', 'state', 'validUntil', 'available', 'held']
      ids = data.users.map((u) => u.id)
      index = ids.indexOf(selected || (q && ids[0]) || '')
      rows = data.users.map((u) => [
        <div>
          {u.email}
          <div className="text-hint text-(--text-secondary)">{u.id}</div>
        </div>,
        <Tag value={u.locked ? 'locked' : 'activeStatus'} />,
        date(u.memberUntil),
        modelMoney(u.available),
        modelMoney(u.held),
      ])
      if (index >= 0) detail = <Customer index={index} data={data} open={open} go={go} />
      break
    }
    case 'orders': {
      ids = data.orders.map((o) => o.id)
      index = ids.indexOf(selected)
      labels = ['at', 'ref', 'source', 'amount', 'state']
      rows = data.orders.map((o) => [
        date(o.created),
        o.id,
        t(o.sku),
        money(o.cents),
        <Tag value={o.state} />,
      ])
      const o = data.orders[index]
      if (o)
        detail = (
          <>
            <Details
              pairs={[
                ['ref', o.id],
                ['user', o.user],
                ['transaction', o.transactionId],
                ['created', date(o.created)],
                ['paidAt', date(o.paid)],
                ['refundedAt', date(o.refunded)],
                ['version', o.version],
                ['points', modelMoney(o.points)],
                ['amount', money(o.cents)],
                ['state', <Tag value={o.state} />],
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {jump('users', o.user)}
              {jump('entries', o.id)}
              {jump('events', o.id)}
              {o.state === 'paid' && data.role !== 'auditor' && (
                <Button size="sm" onClick={() => open({ action: 'retry', target: o.id })}>
                  {t('retry')}
                </Button>
              )}
              {o.state === 'fulfilled' && o.sku === 'pack' && support && (
                <Button
                  size="sm"
                  onClick={() =>
                    open({
                      action: 'refund',
                      target: o.id,
                      summary: money(o.cents) + ' · ' + modelMoney(o.points),
                    })
                  }
                >
                  {t('refund')}
                </Button>
              )}
            </div>
          </>
        )
      break
    }
    case 'requests': {
      labels = ['at', 'request', 'model', 'charged', 'state']
      ids = data.requests.map((r) => r.id)
      index = ids.indexOf(selected)
      rows = data.requests.map((r) => [
        date(r.at),
        r.id,
        r.model,
        modelMoney(r.charged),
        <Tag value={r.state} />,
      ])
      const r = data.requests[index]
      if (r)
        detail = (
          <>
            <Details
              pairs={[
                ['request', r.id],
                ['task', r.task],
                ['user', r.user],
                ['model', r.model],
                ['version', r.version],
                ...(r.dispatch
                  ? ([
                      [
                        'channelName',
                        data.channels.find((c) => c.id === r.dispatch?.channel)?.name ??
                          r.dispatch.channel,
                      ],
                      ['channelCode', r.dispatch.channel],
                      ['upstreamModel', r.dispatch.upstream],
                      ['priority', r.dispatch.priority],
                      [
                        'skippedReason',
                        r.dispatch.skipped
                          ? r.dispatch.skipped.split(',').map(word).join(' · ')
                          : '—',
                      ],
                    ] as [string, ReactNode][])
                  : []),
                ...(r.media
                  ? ([
                      ...modelFields(r.media.protocol, word),
                      [
                        'usageQuantity',
                        r.media.quantity + ' ' + word(mediaUnits[r.media.protocol]),
                      ],
                    ] as [string, ReactNode][])
                  : ([
                      ['modelType', t('conversation')],
                      ['input', r.input],
                      ['output', r.output],
                      ['cached', r.cached],
                      ['write', r.writes],
                    ] as [string, ReactNode][])),
                ['reservedAmount', modelMoney(r.reserved)],
                ...(r.state === 'settled' || r.state === 'released'
                  ? [['releasedAmount', modelMoney(r.reserved - r.charged)] as [string, string]]
                  : []),
                ['charged', modelMoney(r.charged)],
                ['firstByte', r.firstByte],
                ['cost', data.role !== 'support' ? (r.cost / 1000000).toFixed(6) : '—'],
                ['reason', r.reason ? word(r.reason) : '—'],
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {jump('users', r.user)}
              {jump('entries', r.id)}
              <Button
                variant="outline"
                size="sm"
                onClick={() => go('models', '', '', r.model, { ...route, record: r.id })}
              >
                {t('modelDetail')}
              </Button>
              {r.dispatch && data.role !== 'support' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    go('models', '', 'upstreams', r.dispatch!.channel, { ...route, record: r.id })
                  }
                >
                  {t('channelDetail')}
                </Button>
              )}
              {r.state === 'settled' && support && (
                <Button
                  size="sm"
                  onClick={() =>
                    open({
                      action: 'reverse',
                      target: r.id,
                      summary: modelMoney(r.charged),
                    })
                  }
                >
                  {t('reverse')}
                </Button>
              )}
              {r.state === 'uncertain' && ops && (
                <Button
                  size="sm"
                  onClick={() =>
                    open({
                      action: 'release',
                      target: r.id,
                      summary: modelMoney(r.reserved),
                    })
                  }
                >
                  {t('release')}
                </Button>
              )}
            </div>
          </>
        )
      break
    }
    case 'entries': {
      labels = ['action', 'ref', 'changes', 'held', 'total']
      ids = data.entries.map((e) => e.id)
      index = ids.indexOf(selected)
      rows = data.entries.map((e) => [
        word(e.event),
        e.ref,
        modelMoney(e.delta),
        modelMoney(e.reserved),
        modelMoney(e.balance),
      ])
      const e = data.entries[index]
      if (e)
        detail = (
          <>
            <Details
              pairs={[
                ['sequence', e.id],
                ['at', date(e.at)],
                ['source', e.source],
                ['batch', e.batch],
                ['ref', e.ref],
                ['changes', modelMoney(e.delta)],
                ['total', modelMoney(e.balance)],
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {jump('users', e.user)}
              {e.source.startsWith('O-') && jump('orders', e.source, e.source)}
              {e.ref.startsWith('R-') && jump('requests', e.ref, e.ref)}
            </div>
          </>
        )
      break
    }
    case 'reviews': {
      labels = ['at', 'action', 'target', 'maker', 'state']
      ids = data.reviews.map((r) => r.id)
      index = ids.indexOf(selected)
      rows = data.reviews.map((r) => [
        date(r.at),
        word(r.kind),
        ['publishModel', 'changeChannel'].includes(r.kind) ? r.target : word(r.target),
        r.maker,
        <Tag value={r.state === 'pending' ? 'awaiting' : r.state} />,
      ])
      const review = data.reviews[index]
      if (review) {
        const channel = review.kind === 'changeChannel'
        detail = (
          <>
            <ReviewDetail data={data} index={index} open={open} />
            {review.state === 'approved' &&
              (channel || ['publishModel', 'price'].includes(review.kind)) && (
                <Button
                  className="mt-3"
                  variant="outline"
                  onClick={() =>
                    go('models', '', channel ? 'upstreams' : '', review.target, {
                      ...route,
                      record: review.id,
                    })
                  }
                >
                  {t(channel ? 'channelDetail' : 'modelDetail')} →
                </Button>
              )}
          </>
        )
      }
      break
    }
    case 'events': {
      labels = ['at', 'maker', 'action', 'target']
      ids = data.events.map((e) => e.id)
      index = ids.indexOf(selected)
      rows = data.events.map((e) => [date(e.at), e.actor, word(e.action), word(e.target)])
      const e = data.events[index]
      if (e)
        detail = (
          <Details
            pairs={[
              ['ref', e.id],
              ['at', date(e.at)],
              ['maker', e.actor],
              ['action', word(e.action)],
              ['target', word(e.target)],
              ['details', e.detail || '—'],
            ]}
          />
        )
      break
    }
  }
  return (
    <div
      className={
        'grid min-w-0 items-start gap-4 ' +
        (detail ? '2xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.58fr)]' : '')
      }
    >
      <div className="min-w-0" ref={list}>
        {data.reconciliation && (
          <details
            className="mb-4 rounded-xl border border-default bg-(--bg-surface) px-4"
            open={!!data.reconciliation.differences}
          >
            <summary className="focus-ring cursor-pointer py-3 font-medium">
              {t('checkLedger')}{' '}
              <Tag value={data.reconciliation.differences ? 'uncertain' : 'activeStatus'} />
            </summary>
            <p className="mb-3 text-hint text-(--text-secondary)">{t('reconcileHint')}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {Object.entries(data.reconciliation).map(([k, v]) => (
                <span key={k} className={v ? 'font-medium text-danger' : ''}>
                  {word(k)} · {v}
                </span>
              ))}
            </div>
          </details>
        )}
        <Panel
          action={
            route.filter ? (
              <Tag value={route.filter === 'pending' ? 'awaiting' : route.filter} />
            ) : null
          }
        >
          <DataRows
            labels={labels}
            rows={rows}
            filtered={!!q}
            open={(i) => {
              if (view === 'users' && ids[i] !== q) go('users', ids[i])
              else {
                select(ids[i]!)
                requestAnimationFrame(() => {
                  const panel = details.current
                  if (!panel) return
                  panel.focus({ preventScroll: true })
                  const rect = panel.getBoundingClientRect()
                  if (rect.top < 0 || rect.bottom > window.innerHeight)
                    panel.scrollIntoView({ block: 'start' })
                })
              }
            }}
            selected={index}
          />
          {(page > 0 || data.more) && (
            <div className="mt-3 flex items-center justify-end gap-3">
              <Button
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => paginate(page - 1)}
              >
                {t('previous')}
              </Button>
              <span>
                {t('page')} {page + 1}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={!data.more}
                onClick={() => paginate(page + 1)}
              >
                {t('next')}
              </Button>
            </div>
          )}
        </Panel>
      </div>
      {detail && (
        <div
          ref={details}
          tabIndex={-1}
          className="order-first min-w-0 scroll-mt-4 outline-none 2xl:order-last"
        >
          <Panel
            title={t('details')}
            action={
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (view === 'users' && q) go('users')
                  else {
                    const row = list.current?.querySelector<HTMLButtonElement>(
                      'button[aria-pressed="true"]',
                    )
                    select('')
                    requestAnimationFrame(() => {
                      row?.focus({ preventScroll: true })
                      row?.scrollIntoView({ block: 'nearest' })
                    })
                  }
                }}
              >
                {t('close')}
              </Button>
            }
          >
            {detail}
          </Panel>
        </div>
      )}
    </div>
  )
}
