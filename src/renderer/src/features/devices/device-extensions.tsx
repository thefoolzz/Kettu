import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SESSION_DEVICE_LIMIT, type DeviceInfo } from '@shared/device-host'
import { slotShows } from '@shared/plugin-slots'
import type { PluginViewParams } from '@shared/plugin-views'
import { Button } from '@renderer/components/affect/button'
import { lazyPart } from '@renderer/components/lazy-part'
import { PartBoundary } from '@renderer/components/part-boundary'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@renderer/components/ui/dialog'
import { DropdownMenuItem } from '@renderer/components/ui/dropdown-menu'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { toast } from '@renderer/components/ui/toast'
import { DeviceViewContext } from '@renderer/features/plugin-views/device-context'
import { useSessionHost } from '@renderer/features/session/entries/session-host'
import { PaneContext, PaneIcon, PanelButton } from '@renderer/features/shell/panel-button'
import type { PluginEntry } from '@renderer/features/slots/entry'
import { usePluginEntries } from '@renderer/features/slots/use-entries'
import { isWeb } from '@renderer/lib/platform'
import {
  devicesOf,
  inDevicePane,
  loadDevices,
  openDevice,
  useDevicesStore,
} from '@renderer/stores/devices'
import { panelSession } from '@renderer/stores/view'
import { isRunning } from './device-marks'

const SlotBody = lazyPart(() => import('@renderer/features/slots/slot-body'))

interface ExtensionActions {
  entries: readonly PluginEntry[]
  show: (entry: PluginEntry, target?: DeviceInfo | 'add') => void
}

const Actions = createContext<ExtensionActions | null>(null)

/** Keep the dialog mounted while devices join or leave the pane. */
export function DeviceExtensionProvider({
  sessionId,
  children,
}: {
  sessionId: string | null
  children: ReactNode
}) {
  const { t } = useTranslation('devices')
  const { hostId } = useSessionHost(sessionId ?? '')
  const entries = usePluginEntries(
    'devices.action',
    null,
    isWeb || !sessionId || hostId !== null ? null : undefined,
  )
  const [opened, setOpened] = useState<{
    key: string
    session: string
    name?: string
    params: PluginViewParams
  } | null>(null)
  // An open form must never follow a reused serial or a device moved to another session.
  const valid = useDevicesStore((state) => {
    if (opened?.session !== sessionId) return false
    const { params } = opened
    return (
      !params.leases ||
      params.leases
        .split(',')
        .every((lease, index) =>
          state.devices.some(
            (item) =>
              inDevicePane(item, sessionId) &&
              item.id === params['deviceId' + index] &&
              item.leaseId === lease,
          ),
        )
    )
  })
  const current = valid ? entries.find((item) => item.key === opened?.key) : null
  if (opened && !current) setOpened(null)

  function show(entry: PluginEntry, target?: DeviceInfo | 'add') {
    if (!sessionId) return
    const params: PluginViewParams = { devicePanel: '1' }
    const device = target === 'add' ? undefined : target
    if (target !== 'add') {
      const state = useDevicesStore.getState()
      const android = devicesOf(state.devices, sessionId).filter(
        (item) =>
          item.platform === 'android' &&
          item.leaseId &&
          isRunning(item) &&
          (!device || (item.id === device.id && item.leaseId === device.leaseId)),
      )
      if (device && !android.length) return
      if (device) params.deviceId = device.id
      android.forEach((item, index) => {
        params['deviceId' + index] = item.id
        if (android.length > 1 && state.selected[sessionId] === item.id) params.selected = item.id
      })
      if (android.length) params.leases = android.map((item) => item.leaseId).join(',')
    }
    setOpened({ key: entry.key, session: sessionId, name: device?.name, params })
  }

  const start = useCallback(
    (avd: string) => {
      if (!sessionId || !avd.startsWith('avd:')) return
      if (devicesOf(useDevicesStore.getState().devices, sessionId).length >= SESSION_DEVICE_LIMIT) {
        toast(t('add.full', { count: SESSION_DEVICE_LIMIT }))
        return
      }
      setOpened(null)
      // Only the device host may acquire an unclaimed AVD.
      void openDevice(sessionId, avd)
    },
    [sessionId, t],
  )

  const dialog = current?.source.decl.view && sessionId && opened && (
    <Dialog
      open
      onOpenChange={(next) => {
        if (next) return
        setOpened(null)
        void loadDevices()
      }}
    >
      <DialogContent
        size="wide"
        showCloseButton
        className="kp-device-manager grid-rows-[auto_minmax(0,1fr)] overflow-hidden"
      >
        <DialogHeader className="kp-device-heading">
          <DialogTitle className="flex min-w-0 items-center gap-2 pr-16">
            <PaneIcon icon={current.icon} size={17} className="text-secondary" />
            <span className="truncate">
              {opened.name
                ? t('actions.manageDevice', { action: current.label, name: opened.name })
                : current.label}
            </span>
          </DialogTitle>
        </DialogHeader>
        <PartBoundary fallback={<Skeleton className="h-32" />}>
          <DeviceViewContext value={current.plugin.hostId === null ? start : null}>
            <SlotBody
              plugin={current.plugin}
              viewId={current.source.decl.view}
              params={opened.params}
              place={{ sessionId: panelSession(sessionId) ?? undefined }}
              revision={current.plugin.surface.revision}
              fit={false}
            />
          </DeviceViewContext>
        </PartBoundary>
      </DialogContent>
    </Dialog>
  )
  return (
    <Actions value={{ entries, show }}>
      {children}
      {dialog}
    </Actions>
  )
}

export function DeviceExtensions({
  count,
  connected,
  full,
}: {
  count: number
  connected: boolean
  full: boolean
}) {
  const { t } = useTranslation('devices')
  const actions = useContext(Actions)
  if (!actions) return null
  const buttons = actions.entries.filter((entry) =>
    slotShows(entry.source.decl, { at: connected ? 'connected' : 'empty' }),
  )
  if (!buttons.length && !full) return null
  return (
    <PaneContext
      className="kp-device-toolbar"
      tools={buttons.map((entry) => (
        <PanelButton key={entry.key} label={entry.label} onClick={() => actions.show(entry)}>
          <PaneIcon icon={entry.icon} />
        </PanelButton>
      ))}
    >
      <span className="truncate tabular-nums">
        {full ? t('add.full', { count: SESSION_DEVICE_LIMIT }) : t('picker.local', { count })}
      </span>
    </PaneContext>
  )
}

export function DeviceMenuExtensions({ device }: { device: DeviceInfo }) {
  const actions = useContext(Actions)
  if (device.platform !== 'android' || !actions) return null
  return actions.entries
    .filter((entry) => slotShows(entry.source.decl, { at: 'device' }))
    .map((entry) => (
      <DropdownMenuItem
        key={entry.key}
        disabled={!device.leaseId || !isRunning(device)}
        onClick={() => actions.show(entry, device)}
      >
        <PaneIcon icon={entry.icon} size={16} />
        {entry.label}
      </DropdownMenuItem>
    ))
}

/** Start with the plugin's setup actions when this computer has no devices yet. */
export function NewDeviceActions() {
  const actions = useContext(Actions)
  const entries = actions?.entries.filter((entry) => slotShows(entry.source.decl, { at: 'add' }))
  if (!actions || !entries?.length) return null
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {entries.map((entry) => (
        <Button
          key={entry.key}
          variant="secondary"
          size="sm"
          icon={<PaneIcon icon={entry.icon} />}
          onClick={() => actions.show(entry, 'add')}
        >
          {entry.label}
        </Button>
      ))}
    </div>
  )
}
