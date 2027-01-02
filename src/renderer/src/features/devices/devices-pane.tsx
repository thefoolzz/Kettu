import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowExpand01Icon,
  Camera01Icon,
  Cursor02Icon,
  GridViewIcon,
  LinkSquare02Icon,
  MessageAdd01Icon,
  Moon02Icon,
  MoreHorizontalIcon,
  RecordIcon,
  RefreshIcon,
  ShutDownIcon,
  SmartPhone01Icon,
  StopIcon,
  Sun03Icon,
  Unlink01Icon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { emitAppEvent } from '@renderer/app/events'
import { currentComposerTarget } from '@renderer/features/files/mention-lines'
import { surfaceMention } from '@renderer/features/session/composer/chips'
import { newSessionDraftId } from '@renderer/features/session/composer/drafts'
import { findPane } from '@renderer/features/split/layout'
import { useBotsStore, useSessionBotWorkReadOnly } from '@renderer/stores/bots'
import { resolveBotHomeHost } from '@shared/new-session-targets'
import { SESSION_DEVICE_LIMIT, type DeviceInfo } from '@shared/device-host'
import { Button } from '@renderer/components/affect/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@renderer/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { PaneBody, PaneIcon, PanelButton } from '@renderer/features/shell/panel-button'
import { popOutKind, popOutTab } from '@renderer/features/shell/pop-out'
import { isWeb } from '@renderer/lib/platform'
import {
  closeDevice,
  controlDevice,
  deviceOwner,
  devicesOf,
  loadDevices,
  pressDeviceButton,
  seenDevices,
  selectDevice,
  shutDownDevice,
  useDevicePolling,
  useDevicesStore,
} from '@renderer/stores/devices'
import { useSessionsStore } from '@renderer/stores/sessions'
import { useAwayTabs } from '@renderer/stores/tab-windows'
import {
  isNewSessionPanel,
  newSessionPanelHost,
  panelSession,
  useViewStore,
} from '@renderer/stores/view'
import { useCapture } from './capture'
import { Elapsed } from './capture-tools'
import { saveScreenshot, startRecording, stopRecording } from './device-capture'
import {
  DeviceExtensionProvider,
  DeviceExtensions,
  DeviceMenuExtensions,
  NewDeviceActions,
} from './device-extensions'
import { DeviceRequest } from './device-request'
import { disconnectHint, isRunning, statusOf, systemOf } from './device-marks'
import { deviceButtons } from './device-menu'
import { AwayDevice, StandbyDevice } from './device-row'
import { HostSetup } from './device-setup'
import { DeviceNotice, DeviceShown } from './device-stage'
import { useDeviceAppearance } from './use-device-appearance'

/** Keep the distinguishing suffix visible when a long name is clipped. */
function DeviceName({ device, sessionId }: { device: DeviceInfo; sessionId: string }) {
  const { t } = useTranslation('devices')
  const { name } = device
  const stream = useDevicesStore((s) => s.streams[device.id])
  const opening = useDevicesStore((s) => s.opening[sessionId] === device.id)
  const status = statusOf(t, device, stream, opening)
  const suffix = name.match(/\s*\d+$/)?.[0] ?? ''
  return (
    <b
      title={[name, systemOf(device), status].filter(Boolean).join(' · ')}
      className="kp-device-name"
    >
      <span>{name.slice(0, name.length - suffix.length)}</span>
      {suffix}
    </b>
  )
}

/** Virtual phones belong to the desktop. Physical devices keep their session access. */
export function DevicesPane({ panel }: { panel: string }) {
  const { t } = useTranslation('devices')
  const sessionId = panelSession(panel)
  const readOnly = useSessionBotWorkReadOnly(sessionId)
  const devices = useDevicesStore((s) => s.devices)
  const loaded = useDevicesStore((s) => s.loaded)
  const error = useDevicesStore((s) => s.error)
  const localDraft = !isWeb && isNewSessionPanel(panel) && newSessionPanelHost(panel) === null
  const selectedId = useDevicesStore((s) => s.selected[panel])
  const away = useAwayTabs('devices')
  const held = devicesOf(devices, panel, readOnly)
  const docked = held.filter((device) => !away.has(device.id))
  const selected = docked.find((device) => device.id === selectedId) ?? docked[0] ?? null
  const recordingId = useDevicesStore((s) => s.recording?.deviceId)
  const [zoomed, setZoomed] = useState<string | null>(null)
  const visible = readOnly ? held : devices
  const full = held.length >= SESSION_DEVICE_LIMIT && visible.length > held.length
  const multiple = visible.length > 1
  const focused = multiple && !!zoomed && zoomed === selected?.id
  const grid = multiple && !focused
  if (zoomed && !focused) setZoomed(null)

  const focusDevice = (id: string | null) => {
    if (id) selectDevice(panel, id)
    setZoomed(id)
  }

  useDevicePolling(!readOnly && (!!sessionId || localDraft))

  useEffect(() => {
    if (sessionId) seenDevices(sessionId)
  }, [sessionId])

  let body: ReactNode
  if (!sessionId && !localDraft) {
    body = <DeviceNotice icon={SmartPhone01Icon} title={t('empty.noSession')} />
  } else if (!loaded) {
    body = <Skeleton className="m-3 flex-1" />
  } else if (error && devices.length === 0) {
    body = (
      <DeviceNotice icon={Alert02Icon} title={t('empty.failed')} text={error}>
        <Button
          variant="secondary"
          size="sm"
          icon={<PaneIcon icon={RefreshIcon} size={14} />}
          onClick={() => void loadDevices()}
        >
          {t('actions.retry')}
        </Button>
      </DeviceNotice>
    )
  } else if (!visible.length) {
    body = <NoDevice readOnly={readOnly} />
  } else {
    body = (
      <div className="kp-device-layout" data-grid={grid || undefined} data-count={visible.length}>
        {visible.map((device) => {
          const active = device.id === selected?.id
          // Keep the recording canvas mounted even while another device fills the pane.
          if (focused && !active && recordingId !== device.id) return null
          if (!docked.includes(device)) {
            return (
              <section key={device.id} className="kp-device-tile" aria-label={device.name}>
                <div className="kp-ctx kp-device-caption-row">
                  <div className="kp-device-caption">
                    <DeviceName device={device} sessionId={panel} />
                  </div>
                </div>
                {held.includes(device) ? (
                  <AwayDevice device={device} />
                ) : (
                  <StandbyDevice device={device} sessionId={panel} full={full} />
                )}
              </section>
            )
          }
          return (
            <DeviceTile
              key={device.leaseId ?? device.id}
              device={device}
              panel={panel}
              readOnly={readOnly}
              active={active}
              grid={grid}
              onExpand={multiple ? () => focusDevice(grid ? device.id : null) : undefined}
            />
          )
        })}
      </div>
    )
  }

  return (
    <DeviceExtensionProvider sessionId={readOnly ? null : panel}>
      <PaneBody
        data-devices-panel=""
        onKeyDownCapture={(event) => {
          if (
            !focused ||
            event.key !== 'Escape' ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229 ||
            !event.currentTarget.contains(event.target as Node)
          )
            return
          event.preventDefault()
          event.stopPropagation()
          focusDevice(null)
        }}
      >
        {!readOnly && (
          <DeviceExtensions
            count={visible.length}
            full={full}
            connected={held.some((device) => device.platform === 'android' && isRunning(device))}
          />
        )}
        <div className="kp-body">
          {!readOnly && sessionId && <DeviceRequest sessionId={sessionId} />}
          {body}
        </div>
      </PaneBody>
    </DeviceExtensionProvider>
  )
}

function DeviceTile({
  device,
  panel,
  readOnly,
  active,
  grid,
  onExpand,
}: {
  device: DeviceInfo
  panel: string
  readOnly: boolean
  active: boolean
  grid: boolean
  onExpand?: () => void
}) {
  const { t } = useTranslation('devices')
  const tile = useRef<HTMLElement>(null)
  const sessionId = deviceOwner(device, panel)
  const selectedHere = useRef(false)
  const recording = useDevicesStore((s) => s.recording?.deviceId === device.id)
  const select = () => {
    if (active && !useDevicesStore.getState().opening[panel]) return
    selectedHere.current = !active
    selectDevice(panel, device.id)
  }
  useEffect(() => {
    // Reveal a device chosen from chat, without scrolling a phone under a finger mid-gesture.
    if (active && grid && !selectedHere.current) {
      tile.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    selectedHere.current = false
    const input = document.activeElement
    if (!active && input instanceof HTMLTextAreaElement && tile.current?.contains(input)) {
      input.blur()
    }
  }, [active, grid])

  return (
    <section
      ref={tile}
      className="kp-device-tile"
      data-selected={active || undefined}
      aria-label={device.name}
      hidden={!grid && !active}
      onPointerDownCapture={select}
      onFocusCapture={select}
    >
      <div className="kp-ctx kp-device-caption-row">
        {onExpand && (
          <PanelButton
            label={grid ? t('actions.focus', { name: device.name }) : t('actions.grid')}
            shortcut={grid ? undefined : 'Esc'}
            onClick={onExpand}
          >
            <PaneIcon icon={grid ? ArrowExpand01Icon : GridViewIcon} />
          </PanelButton>
        )}
        <div className="kp-device-caption" tabIndex={-1} onDoubleClick={onExpand}>
          {recording && <PaneIcon icon={RecordIcon} className="text-danger" size={12} />}
          <DeviceName device={device} sessionId={panel} />
        </div>
        <DeviceActions device={device} sessionId={sessionId} panel={panel} readOnly={readOnly} />
      </div>
      <DeviceShown device={device} sessionId={sessionId} readOnly={readOnly} />
    </section>
  )
}

function CaptureItems({ device, sessionId }: { device: DeviceInfo; sessionId: string }) {
  const { t } = useTranslation('devices')
  const { screenshot, record, since } = useCapture(device)
  return (
    <>
      <DropdownMenuItem
        disabled={!screenshot}
        onClick={() => void saveScreenshot(device, sessionId)}
      >
        <PaneIcon icon={Camera01Icon} size={16} />
        {t('actions.screenshot')}
      </DropdownMenuItem>
      {since !== null ? (
        <DropdownMenuItem onClick={stopRecording}>
          <PaneIcon icon={StopIcon} size={16} />
          {t('actions.stopDeviceRecording', { name: device.name })}
          <Elapsed since={since} />
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem disabled={!record} onClick={() => startRecording(device)}>
          <PaneIcon icon={RecordIcon} size={16} />
          {t('actions.record')}
        </DropdownMenuItem>
      )}
    </>
  )
}

function mentionDevice(panel: string, deviceId: string): void {
  const target = currentComposerTarget(panel)
  // New session keeps its previous project panel while the composer targets a Bot.
  const view =
    target && isNewSessionPanel(panel)
      ? findPane(useViewStore.getState().layout, target.paneId)?.view
      : null
  const botId = view?.kind === 'new' && !view.parentId ? view.botId : null
  if (botId && resolveBotHomeHost(botId, useBotsStore.getState().homes) !== null) return
  emitAppEvent({
    kind: 'mention-into-composer',
    draft: botId ? newSessionDraftId({ botId }) : (target?.draft ?? panel),
    mention: surfaceMention('device', deviceId),
  })
}

function DeviceActions({
  device,
  sessionId,
  panel,
  readOnly,
}: {
  device: DeviceInfo
  sessionId: string
  panel: string
  readOnly: boolean
}) {
  const { t } = useTranslation('devices')
  const { t: tc } = useTranslation('control')
  const running = isRunning(device)
  const agent = device.operator?.control.kind === 'agent'
  const { t: shell } = useTranslation('shell')
  const projectPath = useSessionsStore((s) => s.byId[panel]?.projectPath ?? null)
  const location = { panel, projectPath }
  const ownWindow = popOutKind(location, 'devices', device.id)
  const virtual = device.kind !== 'physical'
  const { appearance, onOpenChange, choose } = useDeviceAppearance({
    deviceId: device.id,
    sessionId,
    running,
  })

  return (
    <DropdownMenu onOpenChange={readOnly ? undefined : onOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-label={t('actions.manageDevice', {
                    action: t('actions.more'),
                    name: device.name,
                  })}
                  className="kp-tool app-region-no-drag"
                />
              }
            />
          }
        >
          <PaneIcon icon={MoreHorizontalIcon} />
        </TooltipTrigger>
        <TooltipContent>{t('actions.more')}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-60">
        <CaptureItems device={device} sessionId={sessionId} />
        {ownWindow && (
          <DropdownMenuItem onClick={() => popOutTab(location, ownWindow, device.id)}>
            <PaneIcon icon={LinkSquare02Icon} size={16} />
            {shell('tabWindow.open')}
          </DropdownMenuItem>
        )}
        {!readOnly && (
          <>
            <DropdownMenuSeparator />
            {agent && (
              <DropdownMenuItem
                onClick={() => controlDevice('devices.takeOver', device.id, sessionId)}
              >
                <PaneIcon icon={Cursor02Icon} size={16} />
                {tc('actions.takeOver')}
              </DropdownMenuItem>
            )}
            <DeviceMenuExtensions device={device} />
            <DropdownMenuItem onClick={() => mentionDevice(panel, device.id)}>
              <PaneIcon icon={MessageAdd01Icon} size={16} />
              {shell('surfaces.reference')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <PaneIcon icon={SmartPhone01Icon} size={16} />
                {t('buttons.label')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {deviceButtons(device.platform)
                  .flat()
                  .map(({ button, icon }) => (
                    <DropdownMenuItem
                      key={button}
                      disabled={agent || !running}
                      closeOnClick={button === 'lock'}
                      onClick={() => pressDeviceButton(sessionId, device.id, button)}
                    >
                      <PaneIcon icon={icon} size={16} />
                      {t(`buttons.${button}`)}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('more.appearance')}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={appearance ?? ''}
                onValueChange={(value) => {
                  if (value === 'light' || value === 'dark') choose(value)
                }}
              >
                <DropdownMenuRadioItem value="light" disabled={!appearance} closeOnClick={false}>
                  <PaneIcon icon={Sun03Icon} size={16} />
                  {t('more.light')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark" disabled={!appearance} closeOnClick={false}>
                  <PaneIcon icon={Moon02Icon} size={16} />
                  {t('more.dark')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="h-auto items-start py-1.5"
              onClick={() => void closeDevice(sessionId, device.id)}
            >
              <PaneIcon icon={Unlink01Icon} size={16} className="mt-0.5" />
              <span className="flex min-w-0 flex-col">
                <span>{t('more.disconnect')}</span>
                <span className="text-small text-tertiary">{disconnectHint(t, device)}</span>
              </span>
            </DropdownMenuItem>
            {virtual && (
              <DropdownMenuItem
                variant="destructive"
                disabled={device.state === 'shutdown'}
                onClick={() => void shutDownDevice(sessionId, device.id)}
              >
                <PaneIcon icon={ShutDownIcon} size={16} />
                {t('more.shutDown')}
              </DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NoDevice({ readOnly }: { readOnly: boolean }) {
  const { t } = useTranslation('devices')
  const environment = useDevicesStore((s) => s.environment)
  if (readOnly) return <DeviceNotice icon={SmartPhone01Icon} title={t('picker.none')} />
  if (environment && !environment.ios && !environment.android) {
    return (
      <div className="kp-device-scroll">
        <HostSetup environment={environment} />
      </div>
    )
  }
  return (
    <div className="kp-device-center">
      <DeviceNotice icon={SmartPhone01Icon} title={t('picker.none')} text={t('picker.noneHint')} />
      <NewDeviceActions />
      {environment?.platform === 'darwin' && (!environment.ios || !environment.android) && (
        <Collapsible className="kp-device-extra">
          <CollapsibleTrigger className="kp-tool kp-tool--count">
            {environment.ios ? t('picker.setupAndroid') : t('picker.setupIos')}
            <PaneIcon icon={ArrowDown01Icon} size={14} />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <HostSetup environment={environment} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}

export default DevicesPane
