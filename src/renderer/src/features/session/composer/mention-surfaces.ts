// The terminals, browser tabs and devices of a session's side panel that a message can mention,
// from the stores that hold each. Browser tabs prefer this desktop window's own live tabs and fall
// back to tabs reported to the session's agent host so web and remote desktop clients can list and
// reference pages seamlessly.

import { useEffect, useMemo } from 'react'
import { isDraftBrowserSession, type BrowserTab, type SessionBrowserTab } from '@shared/browser'
import { DESKTOP_DEVICES } from '@shared/device-host'
import { isRunning } from '@renderer/features/devices/device-marks'
import { useBrowserStore } from '@renderer/stores/browser'
import { devicesOf, loadDevices, useDevicesStore } from '@renderer/stores/devices'
import { hostOfPath } from '@renderer/lib/host-paths'
import { isWeb } from '@renderer/lib/platform'
import { useSessionsStore } from '@renderer/stores/sessions'
import {
  ensureSessionBrowserTabs,
  loadSessionBrowserTabs,
  useSessionBrowserTabsStore,
} from '@renderer/stores/session-browser-tabs'
import { mentionTerminalsOf, useTerminalsStore } from '@renderer/stores/terminals'
import { newSessionPanelHost, panelBrowserSession, panelSession } from '@renderer/stores/view'
import { surfaceMention, type MentionItem, type MentionSurfaces } from './chips'

/** A browser tab row offered in the composer's `@` mention popover. */
export interface BrowserTabMentionRow {
  browserTab: true
  id: string
  name: string
  url: string | null
  active: boolean
  /** The token inserted after `@`, e.g. `page:t1`. */
  mention: string
}

export interface DeviceMentionRow extends MentionItem {
  device: true
  mention: string
}

export type SurfaceMentionRow = BrowserTabMentionRow | DeviceMentionRow

type ListedBrowserTab = Pick<BrowserTab | SessionBrowserTab, 'id' | 'title' | 'url'> & {
  active: boolean
}

/**
 * Resolves the browser tabs to show and mention for a session: local Electron tabs when this
 * window holds any for the session, otherwise tabs reported to the session's agent host.
 */
export function effectiveBrowserTabs(
  local: { tabs: readonly BrowserTab[]; selected: string | null } | undefined,
  reported: readonly SessionBrowserTab[] | undefined,
): ListedBrowserTab[] {
  if (local && local.tabs.length > 0) {
    return local.tabs.map((tab) => ({
      id: tab.id,
      title: tab.title,
      url: tab.url,
      active: tab.id === local.selected,
    }))
  }
  return (reported ?? []).map((tab) => ({
    id: tab.id,
    title: tab.title,
    url: tab.url,
    active: tab.active,
  }))
}

function browserTabsOf(browserSessionId: string | null): ListedBrowserTab[] {
  if (!browserSessionId) return []
  return effectiveBrowserTabs(
    useBrowserStore.getState().bySession[browserSessionId],
    isDraftBrowserSession(browserSessionId)
      ? undefined
      : useSessionBrowserTabsStore.getState().bySession[browserSessionId],
  )
}

function pagesOf(browserSessionId: string | null): MentionItem[] {
  return browserTabsOf(browserSessionId).map((tab) => ({
    id: tab.id,
    name: tab.title || tab.url || tab.id,
  }))
}

function localPanel(panel: string | null, projectPath?: string | null): string | null {
  if (!panel || (projectPath && hostOfPath(projectPath)) || newSessionPanelHost(panel)) return null
  return panelBrowserSession(panel)
}

/** Before the first turn, only a local Bot (null host) can reference desktop phones. */
export function botDraftDevices(hostId: string | null): readonly MentionItem[] {
  return hostId === null ? devicesOf(useDevicesStore.getState().devices, DESKTOP_DEVICES) : []
}

function useDeviceTarget(panel: string | null, botDraftHost?: string | null): string | null {
  const sessionId = panel ? panelSession(panel) : null
  return useSessionsStore((s) =>
    !panel && botDraftHost === null
      ? DESKTOP_DEVICES
      : localPanel(panel, sessionId ? s.byId[sessionId]?.projectPath : null),
  )
}

/** Filters a session's browser tabs for the composer `@` mention query. */
export function matchBrowserTabMentions(
  tabs: readonly ListedBrowserTab[],
  query: string,
): BrowserTabMentionRow[] {
  const needle = query.trim().toLowerCase()
  const rows: BrowserTabMentionRow[] = []
  for (const tab of tabs) {
    const name = tab.title || tab.url || tab.id
    const mention = surfaceMention('page', tab.id).slice(1)
    if (needle !== '') {
      const hay = `${name}\n${tab.url ?? ''}\n${mention}\npage browser tab`.toLowerCase()
      if (!hay.includes(needle)) continue
    }
    rows.push({
      browserTab: true,
      id: tab.id,
      name,
      url: tab.url,
      active: tab.active,
      mention,
    })
  }
  return rows
}

/** What a panel's session can mention now: its session's, or New session's terminals and browser pages. */
export function mentionSurfacesOf(panel: string | null): MentionSurfaces {
  const sessionId = panel ? panelSession(panel) : null
  const browserSessionId = panelBrowserSession(panel)
  const target = localPanel(
    panel,
    sessionId ? useSessionsStore.getState().byId[sessionId]?.projectPath : null,
  )
  return {
    terminal: mentionTerminalsOf(useTerminalsStore.getState().byId, panel),
    page: pagesOf(browserSessionId),
    device: target
      ? devicesOf(useDevicesStore.getState().devices, target).map(({ id, name }) => ({ id, name }))
      : [],
  }
}

/** `mentionSurfacesOf` as a hook, which changes only when what it lists changes. */
export function useMentionSurfaces(
  panel: string | null,
  botDraftHost?: string | null,
): MentionSurfaces {
  const sessionId = panel ? panelSession(panel) : null
  const browserSessionId = panelBrowserSession(panel)
  const terminals = useTerminalsStore((s) => JSON.stringify(mentionTerminalsOf(s.byId, panel)))
  const localPages = useBrowserStore((s) =>
    JSON.stringify(
      browserSessionId
        ? (s.bySession[browserSessionId]?.tabs ?? []).map((tab) => [
            tab.id,
            tab.title || tab.url || tab.id,
          ])
        : [],
    ),
  )
  const reportedPages = useSessionBrowserTabsStore((s) =>
    JSON.stringify(
      sessionId
        ? (s.bySession[sessionId] ?? []).map((tab) => [tab.id, tab.title || tab.url || tab.id])
        : [],
    ),
  )
  const hasLocalPages = localPages !== '[]'
  useEffect(() => {
    if (sessionId && !hasLocalPages) ensureSessionBrowserTabs(sessionId)
  }, [sessionId, hasLocalPages])
  const target = useDeviceTarget(panel, botDraftHost)
  const devices = useDevicesStore((s) =>
    JSON.stringify(target ? devicesOf(s.devices, target).map((d) => [d.id, d.name]) : []),
  )
  return useMemo(() => {
    const items = (json: string) =>
      (JSON.parse(json) as [string, string][]).map(([id, name]) => ({ id, name }))
    return {
      terminal: JSON.parse(terminals) as MentionItem[],
      page: items(hasLocalPages ? localPages : reportedPages),
      device: items(devices),
    }
  }, [terminals, hasLocalPages, localPages, reportedPages, devices])
}

const NO_TAB_ROWS: BrowserTabMentionRow[] = []
const NO_DEVICE_ROWS: DeviceMentionRow[] = []

/** Connected phones in this session or on the local desktop, including background phones. */
export function useMentionDevices(
  panel: string | null,
  hostId: string | null,
  inBotChat: boolean,
  query: string | null,
): DeviceMentionRow[] {
  const target = useDeviceTarget(panel, inBotChat ? hostId : undefined)
  const active = query !== null && target !== null && hostId === null && !isWeb
  useEffect(() => {
    if (active && !useDevicesStore.getState().loaded) void loadDevices()
  }, [active])
  const key = useDevicesStore((s) => {
    if (!active) return ''
    return JSON.stringify(
      devicesOf(s.devices, target)
        .filter(isRunning)
        .map((d) => [d.id, d.name, d.model]),
    )
  })
  return useMemo(() => {
    if (!key || query === null) return NO_DEVICE_ROWS
    const needle = query.trim().toLowerCase()
    const rows: DeviceMentionRow[] = []
    for (const [id, name, model] of JSON.parse(key) as [string, string, string | null][]) {
      const mention = surfaceMention('device', id).slice(1)
      const hay = `${name}\n${model ?? ''}\n${mention}\nphone`.toLowerCase()
      if (hay.includes(needle)) rows.push({ device: true, id, name, mention })
    }
    return rows
  }, [key, query])
}

/**
 * The session's (or New session draft's) open browser tabs matching the current `@` mention query,
 * refreshing from the session's host when the picker opens without local desktop tabs.
 */
export function useMentionBrowserTabs(
  browserSessionId: string | null,
  query: string | null,
): BrowserTabMentionRow[] {
  const active = query !== null && browserSessionId !== null
  const isDraft = browserSessionId !== null && isDraftBrowserSession(browserSessionId)
  const localKey = useBrowserStore((s) => {
    if (!active) return ''
    const state = s.bySession[browserSessionId]
    if (!state || state.tabs.length === 0) return ''
    return JSON.stringify(
      state.tabs.map((tab) => [tab.id, tab.title, tab.url, tab.id === state.selected]),
    )
  })
  const reportedKey = useSessionBrowserTabsStore((s) => {
    if (!active || isDraft) return ''
    const tabs = s.bySession[browserSessionId]
    if (!tabs || tabs.length === 0) return ''
    return JSON.stringify(tabs.map((tab) => [tab.id, tab.title, tab.url, tab.active]))
  })
  const hasLocal = localKey !== ''
  useEffect(() => {
    if (active && !hasLocal && !isDraft) void loadSessionBrowserTabs(browserSessionId)
  }, [active, hasLocal, isDraft, browserSessionId])
  return useMemo(() => {
    if (!active || query === null) return NO_TAB_ROWS
    const key = hasLocal ? localKey : reportedKey
    if (!key) return NO_TAB_ROWS
    const tabs = (JSON.parse(key) as [string, string | null, string | null, boolean][]).map(
      ([id, title, url, isActive]) => ({ id, title, url, active: isActive }),
    )
    return matchBrowserTabMentions(tabs, query)
  }, [active, query, hasLocal, localKey, reportedKey])
}
