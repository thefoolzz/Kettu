import type { CatalogEntry } from './settings-catalog'

// All desktop builds share one catalog. Only the test package carries a separate CLI.
declare const __KETTU_CREATOR_DESKTOP__: boolean
export const BUNDLED_CLAUDE =
  typeof __KETTU_CREATOR_DESKTOP__ !== 'undefined' && __KETTU_CREATOR_DESKTOP__

declare const __KETTU_EMBEDDED_CLAUDE_CLI__: boolean
export const EMBEDDED_CLAUDE_CLI =
  typeof __KETTU_EMBEDDED_CLAUDE_CLI__ !== 'undefined' && __KETTU_EMBEDDED_CLAUDE_CLI__

const hiddenSections = new Set(['agents', 'harnesses', 'providers'])

export function visibleSettingsSection(section: string): boolean {
  return !BUNDLED_CLAUDE || !hiddenSections.has(section)
}

/** The agent's settings tools must offer only rows the desktop build can actually change or show. */
export function bundledSetting({ section, row }: CatalogEntry): boolean {
  if (!visibleSettingsSection(section)) return false
  if (section === 'updates') return row === 'update' || row === 'auto-update-safe-extensions'
  return true
}
