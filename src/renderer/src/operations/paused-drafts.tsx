import type { StaffData } from '@shared/operations'
import { Button } from '@renderer/components/ui/button'
import { Panel } from './display'
import type { Draft, Open } from './draft'
import { freeCode, usedModelCodes } from './model-presets'
import { typeOf } from './model-display'
import { useWords } from './words'

export function PausedDrafts({
  data,
  drafts,
  open,
  forget,
}: {
  data: StaffData
  drafts: Draft[]
  open: Open
  forget: (draft: Draft) => void
}) {
  const { t, word } = useWords()
  const ids = usedModelCodes(data)
  return (
    <Panel title={t('unfinishedModels')}>
      <p className="text-control text-(--text-secondary)">{t('draftLifetime')}</p>
      <div className="mt-2 grid max-h-52 gap-2 overflow-y-auto" role="status">
        {drafts.map((draft, i) => {
          const form = draft.catalog!
          const saved = form.saved!
          const { rate, step } = saved
          const current = data.models.find((m) => m.model === rate.model)
          const pending = data.catalogReviews.some(
            (r) => r.kind === 'publishModel' && r.target === rate.model,
          )
          const changed = pending || (!!current && current.version !== rate.version)
          const health = data.health.find((m) => m.model === rate.model)
          const resume = () => {
            // A revision made while the form was closed must never be overwritten silently.
            const catalog = changed
              ? {
                  channels: data.channels,
                  existing: ids,
                  saved: {
                    ...saved,
                    step: 0,
                    rate: { ...rate, version: 0, model: freeCode(ids, rate.model + '-copy') },
                  },
                }
              : {
                  ...form,
                  channels: data.channels,
                  existing: form.model ? undefined : ids,
                  used: (health?.cost ?? 0) + (health?.costLimit ?? 0),
                }
            open({ action: 'publishModel', target: changed ? '' : draft.target, catalog })
            forget(draft)
          }
          return (
            <div
              key={i}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted p-3"
            >
              <div className="grid min-w-0 gap-1 wrap-anywhere">
                <strong>{rate.name || rate.model || t('addModel')}</strong>
                <span className="text-control text-(--text-secondary)">
                  {word(typeOf(rate.protocol))} · {step + 1}/3 ·{' '}
                  {word(['basics', 'costStep', 'billingStep'][step]!)}
                </span>
                {changed && (
                  <span className="text-control text-warning">
                    {t(pending ? 'pendingConflict' : 'draftConflict')}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => forget(draft)}>
                  {t('forgetDraft')}
                </Button>
                <Button size="sm" variant="outline" onClick={resume}>
                  {t(changed ? 'copyModel' : 'resumeDraft')}
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
