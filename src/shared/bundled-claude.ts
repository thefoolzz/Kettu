import type { CatalogEntry } from './settings-catalog'

// The local desktop build selects the same runtime in main, the agent host and the renderer.
declare const __KETTU_BUNDLED_CLAUDE__: boolean
export const BUNDLED_CLAUDE =
  typeof __KETTU_BUNDLED_CLAUDE__ !== 'undefined' && __KETTU_BUNDLED_CLAUDE__

const hiddenSections = new Set(['account', 'sync', 'agents', 'harnesses', 'providers'])

export function visibleSettingsSection(section: string): boolean {
  return !BUNDLED_CLAUDE || !hiddenSections.has(section)
}

/** The agent's settings tools must offer only rows the desktop build can actually change or show. */
export function bundledSetting({ section, row }: CatalogEntry): boolean {
  if (!visibleSettingsSection(section)) return false
  if (section === 'remote') return row !== 'relay-push' && row !== 'relay-nodes'
  if (section === 'updates') return row === 'update' || row === 'auto-update-safe-extensions'
  return true
}
