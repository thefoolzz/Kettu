import { visibleSettingsSection } from './bundled-claude'
import type { CatalogEntry } from './settings-catalog'
import { sectionOfPart, type SettingsPart, type SettingsSection } from './settings-places'

// The daemon also imports SettingsStore. Only the Electron build runs the local workbench.
declare const __KETTU_CREATOR_DESKTOP__: boolean
export const CREATOR_DESKTOP =
  typeof __KETTU_CREATOR_DESKTOP__ !== 'undefined' && __KETTU_CREATOR_DESKTOP__

export const CREATOR_GROUPS = [
  ['general', 'appearance', 'conversation', 'media-accounts', 'account', 'hosts'],
  ['roles', 'memory', 'remote'],
  ['permissions', 'storage', 'about'],
] as const satisfies readonly (readonly SettingsSection[])[]

export const CREATOR_SECTIONS: readonly SettingsSection[] = CREATOR_GROUPS.flat()

// Keep the original routes for direct links, scoped reads and unsaved editor drafts.
export const CREATOR_PARENT: Partial<Record<SettingsSection, SettingsSection>> = {
  notifications: 'general',
  shortcuts: 'general',
  advanced: 'general',
  layout: 'appearance',
  workflows: 'conversation',
  agents: 'roles',
  providers: 'roles',
  harnesses: 'roles',
  browser: 'permissions',
  artifacts: 'permissions',
}

const hostTranslationRows = new Set([
  'thinking-translation-model',
  'auto-translate-thoughts',
  'localize-upstream-titles',
])

const omitted: Partial<Record<SettingsPart, readonly string[]>> = {
  general: ['auto-resume-after-update'],
  appearance: [
    'font-code',
    'font-code-cjk',
    'code-size',
    'code-ligatures',
    'effort-style',
    'effort-glow',
    'effort-translated',
  ],
  layout: ['toolbar-terminal'],
  conversation: [
    'code-block-wrap',
    'code-block-expand',
    'auto-expand-tools',
    'auto-expand-depth',
    'auto-collapse-after-turn',
  ],
  shortcuts: ['shortcut-toggleTerminal'],
  notifications: ['prompt-cache-drop-notice', 'prompt-cache-expiry-notice', 'updates'],
  advanced: ['report', 'record-steps', 'debug-mode'],
  workflows: ['workflow-auto', 'workflow-default-step-agent'],
  storage: ['scratch-session-subdirs'],
}

/** The desktop page, its search and the assistant's settings tools share the same exclusions. */
export function creatorSetting({ section, row }: CatalogEntry, remote = false): boolean {
  if (section === 'marketplace') return true
  const page = sectionOfPart(section)
  if (!visibleSettingsSection(page)) return false
  if (page === 'about') return false
  if (page === 'updates') return row === 'auto-update-safe-extensions'
  if (page === 'artifacts') return row === 'document-project-files' || row === 'published-empty'
  if (page === 'storage' && row.startsWith('migration-')) return false
  if (!CREATOR_SECTIONS.includes(page) && !CREATOR_PARENT[page]) return false
  if (!remote && page === 'conversation' && hostTranslationRows.has(row)) return false
  return !omitted[page]?.includes(row)
}
