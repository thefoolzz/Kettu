import { modelMoney } from '@renderer/lib/model-money'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import { ModelChanges, ChannelChanges } from './catalog-compare'
import { freeCode, usedModelCodes } from './model-presets'
import { Switch } from '@renderer/components/ui/switch'
import { useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import type { StaffData, CatalogRate, Upstream } from '@shared/operations'
import { ChannelSummary, PlanSummary } from './catalog-fields'
import { ALLOWANCE_STEP } from '@shared/operations'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Button } from '@renderer/components/ui/button'
import { Alert, Choices, Details, Tag } from './display'
import { confirmedPassword } from './client'
import { NewPassword, PasswordField } from './password-fields'
import { useWords } from './words'

import type { Draft, Open, Submission } from './draft'
const allowanceStep = ALLOWANCE_STEP / MICRO_CNY_PER_YUAN
export function Editor({
  draft,
  close,
  submit,
}: {
  draft: Draft
  close: () => void
  submit: (body: Submission) => Promise<void>
}) {
  const { t, word, date } = useWords()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [values, setValues] = useState(() => {
    const fields = { ...draft.values }
    if (typeof fields.points === 'number')
      fields.points = Number((fields.points * allowanceStep).toFixed(6))
    return fields
  })
  const [target, setTarget] = useState(draft.target)
  const [reason, setReason] = useState('')
  const needsReview = ['grant', 'extend', 'reverse', 'release', 'product', 'refund'].includes(
    draft.action,
  )
  const lockedTarget = !!draft.target
  const change = draft.action === 'changePassword'
  const provision = draft.action === 'newStaff' || draft.action === 'resetPassword'
  const update = (key: string, value: string | number) =>
    setValues((old) => ({ ...old, [key]: value }))
  const handle = async (form: FormData) => {
    setBusy(true)
    setError('')
    try {
      const fields: Submission['values'] = Object.fromEntries(
        Object.entries(values).map(([k, v]) => [
          k,
          ['text', 'user', 'role'].includes(k) ? v : Number(v),
        ]),
      )
      if (typeof fields.points === 'number')
        fields.points = Math.round(fields.points / allowanceStep)
      if (provision) fields.password = confirmedPassword(form)
      if (change) {
        fields.password = form.get('password')
        fields.newPassword = confirmedPassword(form)
      }
      await submit({ action: draft.action, target, reason, values: fields })
      close()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'internal')
      setBusy(false)
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-(--scrim)" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 grid max-h-[90dvh] w-[min(92vw,32rem)] -translate-x-1/2 -translate-y-1/2 gap-3 overflow-auto rounded-2xl border border-default bg-(--bg-surface) p-6 shadow-xl">
          <Dialog.Title className="text-lg font-semibold">{word(draft.action)}</Dialog.Title>
          <Dialog.Description className="text-control text-(--text-secondary)">
            {t(
              change
                ? 'changeHint'
                : provision
                  ? 'newStaffHint'
                  : needsReview
                    ? 'reviewNote'
                    : 'confirmNote',
            )}
          </Dialog.Description>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (!busy) void handle(new FormData(e.currentTarget))
            }}
          >
            {lockedTarget ? (
              <Details
                pairs={
                  change || provision || draft.action === 'staff'
                    ? [['accountId', target]]
                    : [['target', word(target)]]
                }
              />
            ) : (
              <label className="grid gap-1">
                {t('accountId')}
                <Input
                  required
                  value={target}
                  maxLength={48}
                  name="username"
                  autoComplete="off"
                  placeholder={t('usernameHint')}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </label>
            )}
            {change && <PasswordField label="currentPassword" current />}
            {(change || provision) && (
              <NewPassword label={change ? 'newPassword' : 'temporaryPassword'} />
            )}
            {draft.summary && (
              <p className="rounded-lg bg-muted p-3 wrap-anywhere">{draft.summary}</p>
            )}
            {draft.action === 'extend' && (
              <div className="grid gap-2">
                <p>{t('extendHelp')}</p>
                <Details
                  pairs={['cycleEnd', 'memberUntil'].map((k) => [
                    k,
                    date(Number(values[k])) +
                      ' → ' +
                      date(Number(values[k]) + Number(values.days) * 86400000),
                  ])}
                />
              </div>
            )}
            {Object.keys(values).length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {Object.entries(values).map(([k, v]) => {
                  if (['version', 'user', 'cycleEnd', 'memberUntil'].includes(k)) return null
                  if (k === 'enabled' && (draft.action === 'payments' || draft.action === 'lock'))
                    return null
                  if (k === 'role')
                    return (
                      <div className="col-span-2 grid gap-2" key={k}>
                        <span>{t('role')}</span>
                        <Choices
                          values={['support', 'operator', 'finance', 'auditor']}
                          active={String(v)}
                          onChange={(value) => update(k, value)}
                        />
                      </div>
                    )
                  if (k === 'text')
                    return (
                      <label className="col-span-2 grid gap-1" key={k}>
                        {t('notice')}
                        <Textarea
                          rows={4}
                          maxLength={500}
                          value={v}
                          onChange={(e) => update(k, e.target.value)}
                        />
                      </label>
                    )
                  if (k === 'enabled' || k === 'premium')
                    return (
                      <label key={k} className="flex items-center gap-2">
                        <Switch
                          checked={v === 1}
                          onCheckedChange={(checked) => update(k, checked ? 1 : 0)}
                        />
                        <span>{k === 'premium' ? t('premium') : t('enabled')}</span>
                      </label>
                    )
                  return (
                    <label key={k} className="grid gap-1">
                      {draft.action === 'dailyReport'
                        ? t('reportDays')
                        : draft.action === 'extend'
                          ? t('extensionDays')
                          : k === 'points'
                            ? t('allowanceCny')
                            : word(k)}
                      <Input
                        type="number"
                        value={v}
                        step={k === 'points' ? allowanceStep : 1}
                        max={
                          draft.action === 'dailyReport'
                            ? 31
                            : draft.action === 'extend'
                              ? 90
                              : undefined
                        }
                        min={k === 'points' ? allowanceStep : 1}
                        required
                        onChange={(e) => update(k, e.target.value)}
                      />
                    </label>
                  )
                })}
              </div>
            )}
            {!change && (
              <label className="grid gap-1">
                {t('reason')}
                <Textarea
                  rows={2}
                  value={reason}
                  maxLength={300}
                  required
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            )}
            {error && <Alert code={error} />}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" type="button" disabled={busy} onClick={close}>
                {t('cancel')}
              </Button>
              <Button
                type="submit"
                disabled={busy || (!change && !reason.trim()) || !target.trim()}
              >
                {t(change ? 'changePassword' : needsReview ? 'apply' : 'submit')}
              </Button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function ReviewDetail({
  data,
  index,
  open,
}: {
  data: StaffData
  index: number
  open: Open
}) {
  const { t, word, money, date } = useWords()
  const r = data.reviews[index]
  if (!r) return null
  const proposal: unknown = JSON.parse(r.payload)
  const payload = proposal as Record<string, number | string>
  const proposedModel = ['publishModel', 'price'].includes(r.kind)
    ? (proposal as CatalogRate)
    : undefined
  const proposedChannel = r.kind === 'changeChannel' ? (proposal as Upstream) : undefined
  const latest = proposedModel && data.models.find((m) => m.model === r.target)
  const channel = proposedChannel && data.channels.find((c) => c.id === r.target)
  const canEdit = ['owner', 'operator'].includes(data.role)
  const pending = data.catalogReviews.some(
    (item) => item.kind === r.kind && item.target === r.target && item.id !== r.id,
  )
  const changed = proposedModel && (pending || (latest?.version ?? 0) !== proposedModel.version)
  function revise(rate: CatalogRate) {
    const ids = usedModelCodes(data)
    const previous = changed ? undefined : latest
    const usage = previous && data.health.find((row) => row.model === previous.model)
    open({
      action: 'publishModel',
      target: previous?.model ?? '',
      catalog: {
        channels: data.channels,
        model: previous,
        previous,
        existing: previous ? undefined : ids,
        feedback: r!.feedback ?? undefined,
        used: usage ? usage.cost + usage.costLimit : 0,
        saved: {
          rate: changed
            ? { ...rate, model: freeCode(ids, rate.model + '-copy'), version: 0 }
            : rate,
          step: 0,
          reason: '',
        },
      },
    })
  }
  const can =
    r.maker !== data.actor && r.state === 'pending' && ['owner', 'finance'].includes(data.role)
  const current = r.kind === 'product' ? data.products.find((p) => p.sku === r.target) : null
  const outdated = proposedModel
    ? (latest?.version ?? 0) !== proposedModel.version
    : proposedChannel
      ? channel?.version !== proposedChannel.version
      : current && current.version !== payload.version
  const fmt = (k: string, v: string | number) =>
    ['cycleEnd', 'memberUntil', 'newCycleEnd', 'newMemberUntil'].includes(k)
      ? date(Number(v))
      : k === 'points'
        ? modelMoney(Number(v))
        : k === 'cents'
          ? money(Number(v))
          : ['premium', 'enabled'].includes(k)
            ? t(v ? 'enabled' : 'disabled')
            : word(String(v))
  return (
    <div className="grid gap-4">
      <Details
        pairs={[
          [
            'target',
            ['publishModel', 'changeChannel'].includes(r.kind) ? r.target : word(r.target),
          ],
          ['action', word(r.kind)],
          ['reviewId', r.id],
          ['state', <Tag value={r.state === 'pending' ? 'awaiting' : r.state} />],
          ['maker', r.maker],
          ['at', date(r.at)],
          ['reason', r.reason],
          ['reviewer', r.reviewer],
        ]}
      />
      {r.feedback && (
        <div className="grid gap-1 rounded-xl bg-muted p-3">
          <span className="font-medium">{t('reviewFeedback')}</span>
          <p className="whitespace-pre-wrap wrap-anywhere">{r.feedback}</p>
        </div>
      )}
      {r.state === 'pending' && outdated && (
        <p className="rounded-lg bg-warning-tint p-3 text-control text-warning" role="status">
          {t('outdatedReview')}
        </p>
      )}
      {r.state === 'rejected' && proposedChannel && channel && canEdit && !pending && (
        <div className="grid gap-2">
          {outdated && <p className="text-control text-warning">{t('useLatestChannel')}</p>}
          <Button
            className="w-fit"
            onClick={() =>
              open({
                action: 'changeChannel',
                target: channel.id,
                catalog: {
                  channels: data.channels,
                  channel,
                  proposedChannel: outdated ? undefined : proposedChannel,
                  feedback: r.feedback ?? undefined,
                },
              })
            }
          >
            {t(outdated ? 'changeChannel' : 'reviseModel')}
          </Button>
        </div>
      )}
      {r.state === 'rejected' && r.kind === 'publishModel' && proposedModel && canEdit && (
        <div className="grid gap-2">
          {changed && (
            <p className="text-control text-warning">
              {t(pending ? 'pendingConflict' : 'draftConflict')}
            </p>
          )}
          <Button className="w-fit" onClick={() => revise(proposedModel)}>
            {t(changed ? 'copyModel' : 'reviseModel')}
          </Button>
        </div>
      )}
      <div className="rounded-xl bg-muted p-3">
        {proposedModel ? (
          <div className="grid gap-3">
            {r.state === 'pending' && (
              <ModelChanges previous={latest} rate={proposedModel} channels={data.channels} />
            )}
            <PlanSummary rate={proposedModel} channels={data.channels} />
          </div>
        ) : proposedChannel ? (
          <div className="grid gap-3">
            {r.state === 'pending' && (
              <ChannelChanges previous={channel} channel={proposedChannel} />
            )}
            <ChannelSummary channel={proposedChannel} />
          </div>
        ) : (
          <Details
            pairs={Object.entries(payload).map(([k, v]) => {
              const old = current
                ? Object.entries(current).find(([field]) => field === k)?.[1]
                : undefined
              return [
                k === 'days' && r.kind === 'extend' ? 'extensionDays' : k,
                old !== undefined && old !== v ? fmt(k, old) + ' → ' + fmt(k, v) : fmt(k, v),
              ]
            })}
          />
        )}
      </div>
      {can ? (
        <div className="flex flex-wrap gap-2">
          {['approve', 'reject'].map((action) => (
            <Button
              key={action}
              disabled={action === 'approve' && !!outdated}
              variant={action === 'approve' ? 'default' : 'outline'}
              onClick={() =>
                open({
                  action,
                  target: r.id,
                  summary: word(r.kind) + ' · ' + r.target + ' · ' + r.reason,
                })
              }
            >
              {word(action)}
            </Button>
          ))}
        </div>
      ) : (
        r.state === 'pending' && <p>{t('reviewNote')}</p>
      )}
    </div>
  )
}
export function ProductCards({ open, data }: { open: Open; data: StaffData }) {
  const { t, money } = useWords()
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {data.products.map((p) => (
        <div
          className="grid gap-5 rounded-2xl border border-default bg-(--bg-surface) p-5"
          key={p.sku}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">{t(p.sku)}</h2>
            <Tag value={p.enabled ? 'enabled' : 'disabled'} />
          </div>
          <div className="text-2xl font-semibold">{money(p.cents)}</div>
          <Details
            pairs={[
              ['points', modelMoney(p.points)],
              ['version', p.version],
            ]}
          />
          <p className="text-(--text-secondary)">
            {t(p.sku === 'monthly' ? 'monthlyCost' : 'packCost')}
          </p>
          {['operator', 'owner'].includes(data.role) && (
            <Button
              variant="outline"
              onClick={() =>
                open({
                  action: 'product',
                  target: p.sku,
                  values: {
                    version: p.version,
                    cents: p.cents,
                    points: p.points / ALLOWANCE_STEP,
                    enabled: p.enabled,
                  },
                })
              }
            >
              {t('edit')}
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
