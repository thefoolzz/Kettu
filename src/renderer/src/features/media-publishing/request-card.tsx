import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaProposal } from '@shared/media-publishing'
import { Button } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { toast } from '@renderer/components/ui/toast'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { hasSessionSidePanel, openArtifact, openArtifactTab } from '@renderer/stores/view'
import { PlatformIcon } from './identity'

export function MediaRequestCard({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'publishing' })
  const [proposal, setProposal] = useState<MediaProposal | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const api = window.kettu.publishing

  useEffect(() => {
    if (!api) return
    let sequence = 0
    const refresh = async () => {
      const current = ++sequence
      try {
        const next = await api.pending(sessionId)
        if (current !== sequence) return
        setProposal(next)
        setFailed(false)
      } catch {
        if (current === sequence) setFailed(true)
      }
    }
    const unsubscribe = api.onProposal((id) => {
      if (id === sessionId) void refresh()
    })
    void refresh()
    return () => {
      sequence++
      unsubscribe()
    }
  }, [api, sessionId, attempt])

  if (failed)
    return (
      <div role="alert" className="flex items-center justify-between gap-2 text-small">
        {t('error')}
        <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
          {t('retry')}
        </Button>
      </div>
    )
  if (!api || !proposal) return null

  const decide = async (accept: boolean) => {
    if (busy) return
    setBusy(true)
    try {
      const answer = await api.decide(sessionId, proposal.id, accept)
      if (answer !== 'accepted' && answer !== 'declined') toast(t(answer))
    } catch {
      toast(t('error'))
      setAttempt((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }
  const preview = () => {
    const first = proposal.targets[0]
    if (!first) return
    setViewerState(proposal.articleId, {
      version: proposal.version,
      mode: 'view',
      opened: first.platform,
      selection: [first.platform],
      articleCovers: false,
      right: null,
    })
    if (hasSessionSidePanel(sessionId)) openArtifactTab(sessionId, proposal.articleId)
    else openArtifact(proposal.articleId)
  }
  const { targets } = proposal
  const amount = targets.filter((target) => target.action === 'publish').length
  return (
    <section
      aria-label={t('requestTitle')}
      data-kettu-slot="media-request"
      className="flex min-h-0 flex-col gap-2 rounded-xl border bg-card p-3 text-ui text-foreground shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="font-semibold">{t('requestTitle')}</strong>
        <Button size="sm" variant="outline" onClick={preview}>
          {t('previewVersion', { version: proposal.version })}
        </Button>
      </div>
      <ul className="max-h-48 min-h-0 divide-y overflow-auto overscroll-contain">
        {targets.map(({ accountId, platform, name, title, imageCount, action, cover }) => (
          <li key={accountId} className="flex items-start gap-2 py-2">
            <PlatformIcon platform={platform} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="min-w-0 font-medium wrap-anywhere">
                  {t(platform)} · <bdi>{name}</bdi>
                </span>
                <strong className={action === 'publish' ? 'text-destructive' : 'font-medium'}>
                  {t(`action.${action}`)}
                </strong>
              </div>
              <bdi className="truncate" title={title}>
                {title}
              </bdi>
              <span className="text-small text-muted-foreground">
                {imageCount === 1 ? t('singleImage') : t('imageCount', { amount: imageCount })} ·{' '}
                {t(`cover.${cover}`)}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void decide(false)}>
          {t('decline')}
        </Button>
        <Button size="sm" disabled={busy} onClick={() => void decide(true)}>
          {busy && <Spinner />}
          {amount
            ? t('confirmPublic', { total: targets.length, amount })
            : t('confirm', { total: targets.length })}
        </Button>
      </div>
    </section>
  )
}
