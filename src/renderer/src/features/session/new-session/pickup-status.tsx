import { useTranslation } from 'react-i18next'
import type { SessionSummary } from '@shared/agent-host'
import { longAgo } from '@renderer/lib/format'
import { TurnDots } from '../turn-dots'
import { pickupState } from './picker'

export function PickupStatus({ session, now }: { session: SessionSummary; now: number }) {
  const { t } = useTranslation('session')
  const state = pickupState(session)
  switch (state) {
    case 'waiting':
      return (
        <span className="kettu-pickup__status" data-status="waiting">
          <span aria-hidden className="kettu-pickup__dot" />
          {t('newSession.pickup.waiting')}
        </span>
      )
    case 'working':
      return (
        <span className="kettu-pickup__status">
          <TurnDots phase="working" className="size-2.75" />
          {t('newSession.pickup.working')}
        </span>
      )
    case 'failed':
      return (
        <span className="kettu-pickup__status" data-status="failed">
          {t('newSession.pickup.failed')}
        </span>
      )
    case 'signIn':
      return (
        <span className="kettu-pickup__status" data-status="waiting">
          {t('newSession.pickup.signIn')}
        </span>
      )
    case 'finished':
      return (
        <span className="kettu-pickup__status">
          {t('newSession.pickup.finished', { ago: longAgo(session.updatedAt, now) })}
        </span>
      )
  }
}
