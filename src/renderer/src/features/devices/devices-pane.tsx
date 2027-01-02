import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { IconSvgElement } from '@hugeicons/react'
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowExpand01Icon,
  ArrowTurnBackwardIcon,
  Camera01Icon,
  Cursor02Icon,
  GridViewIcon,
  Home01Icon,
  MessageAdd01Icon,
  Moon02Icon,
  MoreHorizontalIcon,
  PlayIcon,
  RecordIcon,
  RefreshIcon,
  RotateClockwiseIcon,
  ShutDownIcon,
  SmartPhone01Icon,
  SquareIcon,
  SquareLock02Icon,
  StopIcon,
  Sun03Icon,
  Unlink01Icon,
  VolumeHighIcon,
  VolumeLowIcon,
} from '@hugeicons/core-free-icons'
import { AnimatePresence } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { emitAppEvent } from '@renderer/app/events'
import { currentComposerTarget } from '@renderer/features/files/mention-lines'
import { surfaceMention } from '@renderer/features/session/composer/chips'
import { newSessionDraftId } from '@renderer/features/session/composer/drafts'
import { findPane } from '@renderer/features/split/layout'
import { useBotsStore, useSessionBotWorkReadOnly } from '@renderer/stores/bots'
import { resolveBotHomeHost } from '@shared/new-session-targets'
import {
  DESKTOP_DEVICES,
  SESSION_DEVICE_LIMIT,
  type DeviceAppearance,
  type DeviceButton,
  type DeviceInfo,
} from '@shared/device-host'
import {
  canRecordDeviceVideo,
  canTakeDeviceScreenshot,
  DeviceAppearanceController,
} from '@shared/device-pane-state'
import { Button } from '@renderer/components/affect/button'
import { Badge } from '@renderer/components/ui/badge'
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@renderer/components/ui/empty'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { PillDock } from '@renderer/components/control/pill-dock'
import { SurfacePill } from '@renderer/components/control/surface-pill'
import { useControlAgent } from '@renderer/components/control/use-control-agent'
import { PaneBody, PaneIcon, PaneSpinner, PanelButton } from '@renderer/features/shell/panel-button'
import { errorMessage } from '@renderer/lib/host'
import { hostOfPath } from '@renderer/lib/host-paths'
import { isWeb } from '@renderer/lib/platform'
import { useSeconds } from '@renderer/lib/use-now'
import { cn } from '@renderer/lib/utils'
import { toast } from '@renderer/components/ui/toast'
import {
  closeDevice,
  controlDevice,
  devicesOf,
  loadDevices,
  openDevice,
  seenDevices,
  selectDevice,
  setDeviceStream,
  shutDownDevice,
  useDevicePolling,
  useDevicesStore,
} from '@renderer/stores/devices'
import { useSessionsStore } from '@renderer/stores/sessions'
import {
  isNewSessionPanel,
  newSessionPanelHost,
  panelSession,
  useViewStore,
} from '@renderer/stores/view'
import { canRecord, saveScreenshot, startRecording, stopRecording } from './device-capture'
import {
  DeviceExtensionProvider,
  DeviceExtensions,
  DeviceMenuExtensions,
  NewDeviceActions,
} from './device-extensions'
import { DeviceRequest } from './device-request'
import { DeviceScreen } from './device-screen'
import { isRunning, statusOf, systemOf } from './device-marks'
import { StandbyDevice } from './device-row'
import { DeviceSetup, HostSetup } from './device-setup'

const HARDWARE = [
  { button: 'back', icon: ArrowTurnBackwardIcon },
  { button: 'home', icon: Home01Icon },
  { button: 'recents', icon: SquareIcon },
  { button: 'rotate', icon: RotateClockwiseIcon },

  { button: 'volumeDown', icon: VolumeLowIcon },
  { button: 'volumeUp', icon: VolumeHighIcon },
  { button: 'lock', icon: SquareLock02Icon },
] as const

function press(device: DeviceInfo, sessionId: string, button: DeviceButton) {
  if (device.operator?.control.kind === 'agent' || !isRunning(device)) return
  void window.kettu.devices
    .request('devices.input', { deviceId: device.id, sessionId, input: { type: 'button', button } })
    .catch((error: unknown) => toast(errorMessage(error)))
}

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
  const held = readOnly
    ? devices.filter((device) => device.sessionId === panel)
    : devicesOf(devices, panel)
  const selected = held.find((device) => device.id === selectedId) ?? held[0] ?? null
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
    body = <Notice icon={SmartPhone01Icon} title={t('empty.noSession')} />
  } else if (!loaded) {
    body = <Skeleton className="m-3 flex-1" />
  } else if (error && devices.length === 0) {
    body = (
      <Notice icon={Alert02Icon} title={t('empty.failed')} text={error}>
        <Button
          variant="secondary"
          size="sm"
          icon={<PaneIcon icon={RefreshIcon} size={14} />}
          onClick={() => void loadDevices()}
        >
          {t('actions.retry')}
        </Button>
      </Notice>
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
          if (!held.includes(device)) {
            return (
              <section key={device.id} className="kp-device-tile" aria-label={device.name}>
                <div className="kp-ctx kp-device-caption-row">
                  <div className="kp-device-caption">
                    <DeviceName device={device} sessionId={panel} />
                  </div>
                </div>
                <StandbyDevice device={device} sessionId={panel} full={full} />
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
  const sessionId = device.desktop ? DESKTOP_DEVICES : panel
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
  useEffect(() => () => setDeviceStream(device.id, null), [device.id])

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
      <DeviceContent device={device} sessionId={sessionId} readOnly={readOnly} />
    </section>
  )
}

function DeviceContent({
  device,
  sessionId,
  readOnly,
}: {
  device: DeviceInfo
  sessionId: string
  readOnly: boolean
}) {
  const { t } = useTranslation('devices')
  const environment = useDevicesStore((s) => s.environment)
  const opening = useDevicesStore((s) => s.opening[sessionId])
  const stream = useDevicesStore((s) => s.streams[device.id])
  if (device.problems.length > 0) {
    return (
      <div className="kp-device-scroll">
        <DeviceSetup device={device} environment={environment} />
      </div>
    )
  }
  if (device.state === 'booting' || opening === device.id) {
    // The host refuses to stream a device until it has booted.
    return <Starting name={device.name} />
  }
  if (device.state === 'shutdown') {
    return (
      <Notice
        icon={ShutDownIcon}
        title={t('screen.shutdown', { name: device.name })}
        text={t('screen.shutdownHint')}
      >
        {!readOnly && (
          <Button
            variant="secondary"
            size="sm"
            icon={<PaneIcon icon={PlayIcon} size={14} />}
            onClick={() => void openDevice(sessionId, device.id)}
          >
            {t('actions.boot')}
          </Button>
        )}
      </Notice>
    )
  }
  if (device.state === 'unavailable') {
    return (
      <Notice
        icon={Unlink01Icon}
        title={t('screen.unavailable', { name: device.name })}
        text={t('screen.unavailableHint')}
      />
    )
  }
  if ((stream?.state === 'error' || stream?.state === 'stopped') && !stream.drawn) {
    return (
      <Notice
        icon={Alert02Icon}
        title={t('screen.failed', { name: device.name })}
        text={
          stream.error ? (
            <code className="kp-device-reason">{stream.error}</code>
          ) : (
            t('screen.error')
          )
        }
      >
        <Button
          variant="secondary"
          size="sm"
          icon={<PaneIcon icon={RefreshIcon} size={14} />}
          onClick={() => setDeviceStream(device.id, null)}
        >
          {t('actions.retry')}
        </Button>
      </Notice>
    )
  }
  return <Stage device={device} sessionId={sessionId} readOnly={readOnly} />
}

function CaptureItems({ device, sessionId }: { device: DeviceInfo; sessionId: string }) {
  const { t } = useTranslation('devices')
  const stream = useDevicesStore((s) => s.streams[device.id])
  const recording = useDevicesStore((s) => s.recording)
  const running = isRunning(device)
  return (
    <>
      <DropdownMenuItem
        disabled={!canTakeDeviceScreenshot(running, stream)}
        onClick={() => void saveScreenshot(device, sessionId)}
      >
        <PaneIcon icon={Camera01Icon} size={16} />
        {t('actions.screenshot')}
      </DropdownMenuItem>
      {recording?.deviceId === device.id ? (
        <DropdownMenuItem onClick={stopRecording}>
          <PaneIcon icon={StopIcon} size={16} />
          {t('actions.stopDeviceRecording', { name: device.name })}
          <Elapsed since={recording.since} />
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem
          disabled={!!recording || !canRecordDeviceVideo(running, stream, canRecord())}
          onClick={() => startRecording(device)}
        >
          <PaneIcon icon={RecordIcon} size={16} />
          {t('actions.record')}
        </DropdownMenuItem>
      )}
    </>
  )
}

function Notice({
  icon,
  media,
  title,
  text,
  children,
}: {
  icon?: IconSvgElement
  media?: ReactNode
  title: ReactNode
  text?: ReactNode
  children?: ReactNode
}) {
  return (
    <Empty className="kp-device-empty">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {media ?? (icon && <PaneIcon icon={icon} size={20} />)}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}

function Starting({ name }: { name: string | null }) {
  const { t } = useTranslation('devices')
  return (
    <Notice
      media={<PaneSpinner />}
      title={name ? t('empty.starting', { name }) : t('empty.opening')}
      text={t('empty.openingHint')}
    />
  )
}

/** How long the recording has run, in the recording menu. */
function Elapsed({ since }: { since: number }) {
  const { t } = useTranslation('devices')
  const seconds = Math.max(0, Math.floor((useSeconds() - since) / 1000))
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return (
    <Badge
      variant="error"
      role="timer"
      aria-label={t('capture.recording', { time })}
      className="kp-device-state mx-0.5 tabular-nums"
    >
      <span aria-hidden data-live="" />
      {time}
    </Badge>
  )
}

/** Each screen has its own takeover control, including when another device is selected. */
function Stage({
  device,
  sessionId,
  readOnly,
}: {
  device: DeviceInfo
  sessionId: string
  readOnly: boolean
}) {
  const { t: tc } = useTranslation('control')
  const operator = device.operator
  const control = operator?.control ?? null
  const agentId = useSessionsStore((s) =>
    operator?.sessionId ? (s.byId[operator.sessionId]?.agentId ?? null) : null,
  )
  const hostId = useSessionsStore((s) =>
    operator?.sessionId ? hostOfPath(s.byId[operator.sessionId]?.projectPath ?? '') : null,
  )
  const agent = useControlAgent(agentId, hostId)
  const agentName = agent?.name ?? operator?.agentName ?? tc('agent')
  const [nudge, setNudge] = useState(0)
  const held = () => setNudge((n) => n + 1)
  const takeOver = () => {
    if (!readOnly) controlDevice('devices.takeOver', device.id, sessionId)
  }
  const handBack = () => {
    if (!readOnly) controlDevice('devices.handBack', device.id, sessionId)
  }
  return (
    <div className="kp-stage">
      <DeviceScreen
        key={`${sessionId}:${device.id}`}
        device={device}
        sessionId={sessionId}
        control={control}
        agentName={agentName}
        readOnly={readOnly}
        onHeld={held}
        onTakeOver={takeOver}
      />
      <PillDock kind="device" className="kp-stage__pill">
        <AnimatePresence>
          {control && (
            <SurfacePill
              key="pill"
              control={control}
              agent={agent}
              agentName={agentName}
              scope={tc('scope.device')}
              nudge={nudge}
              readOnly={readOnly}
              onTakeOver={takeOver}
              onHandBack={handBack}
              // No step is asked on a device; Done hands it back all the same.
              onDone={handBack}
            />
          )}
        </AnimatePresence>
      </PillDock>
    </div>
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
  const deviceId = device.id
  const targetKey = `${sessionId ?? ''}:${deviceId ?? ''}:${running ? 1 : 0}`
  const defaultAppearance: DeviceAppearance | null | undefined =
    deviceId && sessionId && running ? undefined : null
  const [controller] = useState(
    () => new DeviceAppearanceController({ deviceId, sessionId, running }),
  )
  // Undefined until the host answers; null where it cannot tell or set it.
  const [appearanceState, setAppearanceState] = useState<{
    targetKey: string
    value: DeviceAppearance | null | undefined
  }>(() => ({ targetKey, value: controller.current() }))
  const appearance =
    appearanceState.targetKey === targetKey ? appearanceState.value : defaultAppearance
  const virtual = device.kind !== 'physical'

  useEffect(() => {
    controller.activate()
    return () => controller.dispose()
  }, [controller])

  useEffect(() => {
    controller.syncTarget({ deviceId, sessionId, running })
  }, [controller, deviceId, sessionId, running])

  const onOpenChange = (shown: boolean) => {
    controller.syncTarget({ deviceId, sessionId, running })
    const { changed, token } = controller.onMenuOpenChange(shown)
    if (changed) setAppearanceState({ targetKey, value: controller.current() })
    if (!token) return
    window.kettu.devices
      .request('devices.appearance', { deviceId: token.deviceId, sessionId: token.sessionId })
      .then((result) => {
        if (controller.resolveQuery(token, result.appearance)) {
          setAppearanceState({ targetKey, value: controller.current() })
        }
      })
      .catch(() => {
        if (controller.rejectQuery(token)) {
          setAppearanceState({ targetKey, value: controller.current() })
        }
      })
  }
  const choose = (next: DeviceAppearance): void => {
    controller.syncTarget({ deviceId, sessionId, running })
    const token = controller.beginSet(next)
    if (!token) return
    setAppearanceState({ targetKey, value: controller.current() })
    window.kettu.devices
      .request('devices.setAppearance', {
        deviceId: token.deviceId,
        sessionId: token.sessionId,
        appearance: next,
      })
      .catch((error: unknown) => {
        if (controller.rollbackSet(token)) {
          setAppearanceState({ targetKey, value: controller.current() })
        }
        toast(errorMessage(error))
      })
  }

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
                {HARDWARE.map(({ button, icon }) => {
                  if (device.platform === 'ios' && (button === 'back' || button === 'recents'))
                    return null
                  return (
                    <DropdownMenuItem
                      key={button}
                      disabled={agent || !running}
                      closeOnClick={button === 'lock'}
                      onClick={() => press(device, sessionId, button)}
                    >
                      <PaneIcon icon={icon} size={16} />
                      {t(`buttons.${button}`)}
                    </DropdownMenuItem>
                  )
                })}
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
                <span className={cn('text-small text-tertiary')}>
                  {device.bootedByHost && !device.desktop
                    ? t('more.disconnectShutsDown')
                    : virtual
                      ? t('more.disconnectStaysOn')
                      : t('more.disconnectStaysConnected')}
                </span>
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
  if (readOnly) return <Notice icon={SmartPhone01Icon} title={t('picker.none')} />
  if (environment && !environment.ios && !environment.android) {
    return (
      <div className="kp-device-scroll">
        <HostSetup environment={environment} />
      </div>
    )
  }
  return (
    <div className="kp-device-center">
      <Notice icon={SmartPhone01Icon} title={t('picker.none')} text={t('picker.noneHint')} />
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
