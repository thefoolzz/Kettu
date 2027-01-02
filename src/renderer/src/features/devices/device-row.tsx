import { useTranslation } from 'react-i18next'
import type { DeviceInfo } from '@shared/device-host'
import { tabWindowKey } from '@shared/tab-window'
import { isExternalStarter } from '@shared/external-mcp'
import { isWorkingSessionStatus } from '@shared/bots'
import { Badge } from '@renderer/components/ui/badge'
import { PaneIcon } from '@renderer/features/shell/panel-button'
import { Button } from '@renderer/components/affect/button'
import { useDevicesStore } from '@renderer/stores/devices'
import { pluginNameOf } from '@renderer/stores/plugin-names'
import { useSessionsStore } from '@renderer/stores/sessions'
import { isNewSessionPanel } from '@renderer/stores/view'
import { markOf, rowOf, systemOf } from './device-marks'

type HolderStatusKey =
  | 'starting'
  | 'auth_required'
  | 'ready'
  | 'running'
  | 'awaiting_permission'
  | 'failed'
  | 'closed'
  | 'archived'
  | 'external'
  | 'unknown'

function holderVariant(status: HolderStatusKey): 'neutral' | 'info' | 'warning' | 'error' {
  if (status === 'failed') return 'error'
  if (status === 'auth_required' || status === 'awaiting_permission') return 'warning'
  if (status === 'running' || status === 'starting' || status === 'external') return 'info'
  return 'neutral'
}

function Holder({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation('devices')
  const session = useSessionsStore((s) => s.byId[sessionId])
  const external = isExternalStarter(sessionId)
  const status: HolderStatusKey = session
    ? session.archivedAt !== null
      ? 'archived'
      : session.status
    : external
      ? 'external'
      : 'unknown'
  const title = session
    ? session.title?.trim() || t('row.holderUntitled')
    : external
      ? t('row.holderExternal')
      : (pluginNameOf(sessionId, null) ?? t('row.holderUnknown'))
  const statusLabel = t(`row.holderStatus.${status}`)
  return (
    <>
      <span
        className="max-w-full truncate"
        title={t('row.holderBusy', { title, status: statusLabel, id: sessionId })}
      >
        {title}
      </span>
      <Badge variant={holderVariant(status)} className="kp-device-state">
        <span aria-hidden data-live={isWorkingSessionStatus(status) || undefined} />
        {statusLabel}
      </Badge>
    </>
  )
}

/** Keep the phone in the grid without opening a second stream while it has its own window. */
export function AwayDevice({ device }: { device: DeviceInfo }) {
  const { t } = useTranslation('shell')
  const key = tabWindowKey({ kind: 'devices', id: device.id })
  return (
    <div className="kp-stage kp-device-standby">
      <div className="kp-device-standby__body">
        <PaneIcon icon={markOf(device)} size={24} className="text-tertiary" />
        <Button
          variant="secondary"
          size="sm"
          aria-label={t('tabWindow.mark', { name: device.name })}
          onClick={() => window.kettu.tabWindows?.show(key)}
        >
          {t('tabWindow.show')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => window.kettu.tabWindows?.putBack(key)}>
          {t('tabWindow.putBack')}
        </Button>
      </div>
    </div>
  )
}

/** The phone keeps its place when disconnected. Only the holder can mount a screen. */
export function StandbyDevice({
  device,
  sessionId,
  full,
}: {
  device: DeviceInfo
  sessionId: string
  full: boolean
}) {
  const { t } = useTranslation('devices')
  const opening = useDevicesStore((s) => s.opening[sessionId] === device.id)
  const { state, act } = rowOf(device)
  const starting = opening || device.state === 'booting'
  const needsSession = isNewSessionPanel(sessionId) && device.kind === 'physical'
  const action = device.sessionId
    ? t('row.move')
    : state === 'shutdown'
      ? t('actions.boot')
      : t('actions.connect')
  return (
    <div className="kp-stage kp-device-standby">
      <div className="kp-device-standby__body">
        <PaneIcon icon={markOf(device)} size={24} className="text-tertiary" />
        <span className="max-w-full truncate tabular-nums">{systemOf(device)}</span>
        {needsSession ? (
          <span className="text-tertiary">{t('row.needsSession')}</span>
        ) : device.sessionId ? (
          <Holder sessionId={device.sessionId} />
        ) : (
          state && <span className="text-tertiary">{t(`row.${state}`)}</span>
        )}
        <Button
          variant="secondary"
          size="sm"
          disabled={needsSession || full || starting}
          onClick={() => void act(sessionId)}
        >
          {starting ? t('state.starting') : action}
        </Button>
      </div>
    </div>
  )
}
