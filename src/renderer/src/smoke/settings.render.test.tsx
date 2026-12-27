import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CATALOG,
  presentRows,
  SETTINGS_SECTIONS,
  settingsPlace,
  type CatalogContext,
  type SettingId,
} from '@shared/settings-catalog'
import { applyLanguage } from '@renderer/lib/i18n'
import { creatorSetting } from '@shared/creator-settings'
import { creatorPages } from '@renderer/features/settings/creator-pages'
import { SettingsContent } from '@renderer/features/settings/settings-page'
import { useClientParts, useSettingsSections } from '@renderer/features/settings/pages'
import {
  openSettings,
  openSettingsItem,
  openSettingsRow,
  useViewStore,
  type SettingsPart,
} from '@renderer/stores/view'
import { mountGuard, seedStores, settle } from './fixtures'

afterEach(() => cleanup())

/** The ids of every Settings section, as the section list shows them. */
function SectionIds({ onIds }: { onIds: (ids: SettingsPart[]) => void }) {
  const { sections } = creatorPages(useSettingsSections(useClientParts()))
  onIds(sections.map((section) => section.id))
  return null
}

describe.each(['en', 'zh-CN'] as const)('Settings mounts every section (%s)', (locale) => {
  it('opens each section and legacy alias without a crash', async () => {
    applyLanguage(locale)
    seedStores()

    let ids: SettingsPart[] = []
    const probe = render(<SectionIds onIds={(found) => (ids = found)} />)
    probe.unmount()
    expect(ids.every((id) => SETTINGS_SECTIONS.some((section) => section === id))).toBe(true)

    // Opened as the section list opens one, starting from the first so no earlier run's choice
    // carries over.
    openSettings(ids[0])

    const guard = mountGuard()
    try {
      render(<SettingsContent />, guard.rootOptions)
      for (const id of ids) {
        act(() => openSettings(id))
        await settle()
        guard.expectNoCrash(`Settings › ${id}`)
      }
      for (const [alias, expectedSection, expectedRow] of [
        ['bots', 'workflows', 'bots-manage'],
        ['usage', 'storage', 'from-computer'],
      ] as const) {
        act(() => openSettings(alias))
        await settle()
        guard.expectNoCrash(`Settings alias › ${alias}`)
        expect(useViewStore.getState().settings.section).toBe(expectedSection)
        expect(document.querySelector(`[data-setting-row="${expectedRow}"]`)).not.toBeNull()
      }
      act(() => openSettingsRow('workflows', null, 'workflow-enabled'))
      await settle()
      guard.expectNoCrash('Settings > workflows')
      expect(useViewStore.getState().settings.section).toBe('workflows')
      for (const sub of [
        'always-allow-sites',
        'always-allow-devices',
        'always-allow-apps',
        'always-allow-artifacts',
        'always-allow-project-config',
      ] as const) {
        act(() => openSettingsItem('permissions', sub))
        await settle()
        guard.expectNoCrash(`Settings › permissions › ${sub}`)
      }
      act(() => openSettingsRow('appearance', null, 'font-prose'))
      await settle()
      expect(useViewStore.getState().settings.section).toBe('appearance')
      guard.expectNoCrash('Settings > text')
      act(() => openSettingsRow('hosts', null, 'relay-nodes'))
      await settle()
      expect(useViewStore.getState().settings.section).toBe('remote')
      act(() => openSettingsRow('browser', null, 'remembered-sites'))
      await settle()
      expect(useViewStore.getState().settings.section).toBe('permissions')
      expect(useViewStore.getState().settings.item).toBe('always-allow-sites')
    } finally {
      guard.restore()
    }
  })
})

describe.each(['en', 'zh-CN'] as const)(
  'Settings pages with select-or-type number fields (%s)',
  (locale) => {
    it('opens Appearance, Agents and Workflows and toggles their number-field menus without crashing', async () => {
      applyLanguage(locale)
      seedStores()
      openSettings('appearance')

      const guard = mountGuard()
      try {
        const view = render(<SettingsContent />, guard.rootOptions)
        const expectedBySection = [
          ['appearance', ['ui-size', 'zoom', 'text-size']],
          ['agents', ['started-working', 'started-reports', 'started-unarchived']],
          ['workflows', ['workflow-steps', 'bots-max-concurrent']],
        ] as const

        for (const [section, fieldIds] of expectedBySection) {
          act(() => openSettings(section))
          await settle()
          guard.expectNoCrash(`Settings › ${section}`)
          for (const fieldId of fieldIds) {
            const root = view.baseElement.querySelector(`[data-number-field="${fieldId}"]`)
            expect(root, `${section} › ${fieldId}`).not.toBeNull()
            const toggle = root!.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]')
            expect(toggle, `${section} › ${fieldId} chevron`).not.toBeNull()
            act(() => {
              fireEvent.click(toggle!)
            })
            await settle()
            const options = view.baseElement.querySelectorAll('[role="listbox"] [role="option"]')
            expect(options.length, `${section} › ${fieldId} options`).toBeGreaterThan(0)
            expect(options.length, `${section} › ${fieldId} max 10 presets`).toBeLessThanOrEqual(10)
            act(() => {
              fireEvent.click(toggle!)
            })
            await settle()
            guard.expectNoCrash(`Settings › ${section} › ${fieldId}`)
          }
        }
      } finally {
        guard.restore()
      }
    })
  },
)

/** Catalog rows the seeded computer does not list, since each waits for a state it is not in. */
const CONDITIONAL_ROWS: ReadonlySet<SettingId> = new Set<SettingId>([
  'general.auto-expand-depth',
  'general.marketplace-catalog',
  'conversation.restore-attachments-on-cancel',
  'devices.allowed-devices',
  'appearance.sidebar-remoteDesktop',
  'appearance.sidebar-plugin-pages',
  'appearance.toolbar-plugin-buttons',
  'account.plan',
  'account.devices',
  'account.storage',
  'account.points',
  'account.subscription',
  'hosts.auto-update-ssh-daemons',
  'hosts.relay-nodes',
  'browser.external-connection',
  'browser.isolate-tabs',
  'browser.idle-detach',
  'browser.remembered-sites',
  'computer-use.allow-remote-agent-automation',
  'computer-use.pause-on-use',
  'computer-use.stop-shortcut',
  'memory.entries',
  'sharing.kettu-storage',
  'sharing.cloudflare',
  'advanced.scratch-session-subdirs',
  // Name a whole list, whose rows are its items.
  'agents.agents',
  'harnesses.installed',
  'providers.discovered',
])

/** Sync and remote access list most of their rows only once they are on. */
const isConditional = (id: SettingId): boolean =>
  CONDITIONAL_ROWS.has(id) || id.startsWith('sync.') || id.startsWith('remote.')

/** Every row each section holds, those only search finds included. */
function SectionRows({ onRows }: { onRows: (rows: Set<string>) => void }) {
  const sections = useSettingsSections(useClientParts()).flat()
  onRows(new Set(sections.flatMap((s) => s.rows.map((row) => `${s.id}/${row.id}`))))
  return null
}

const SOURCES = import.meta.glob<string>('../{app,components,features,stores}/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const ROW_LINK =
  /open(?:Host)?SettingsRow\(\s*(?:[\w.]+,\s*)?'([\w-]+)',\s*null,\s*'([\w-]+)',?\s*\)/g

describe('Settings links', () => {
  it('point the catalog and every fixed link at a row its section has', () => {
    seedStores()
    let rows = new Set<string>()
    render(<SectionRows onRows={(found) => (rows = found)} />).unmount()

    const at = (section: string, row: string) =>
      `${settingsPlace(section as SettingsPart, null).section}/${row}`
    const ctx: CatalogContext = {
      platform: 'darwin',
      desktop: true,
      cloud: true,
      agents: [],
      harnesses: [],
      modes: {},
      plugins: [],
    }
    const lost = presentRows(ctx)
      .filter(({ id }) => creatorSetting(CATALOG[id]))
      .filter(({ id }) => !isConditional(id))
      .filter(({ id }) => !rows.has(at(CATALOG[id].section, CATALOG[id].row)))
      .map(({ id }) => id)
    expect(lost).toEqual([])

    const known = new Set([
      ...rows,
      ...(Object.keys(CATALOG) as SettingId[])
        .filter(isConditional)
        .map((id) => at(CATALOG[id].section, CATALOG[id].row)),
      // The catalog shortcut lives on General in the desktop app.
      'general/marketplace-catalog',
      // Drawn by the relay's card, once there are two relays to choose from.
      'remote/webhook-relay',
    ])
    const links = Object.entries(SOURCES).flatMap(([file, source]) =>
      [...source.matchAll(ROW_LINK)].map((match) => ({ file, target: at(match[1]!, match[2]!) })),
    )
    expect(links.length).toBeGreaterThan(10)
    expect(links.filter(({ target }) => !known.has(target))).toEqual([])
  })

  it('takes former places of moved rows to where they are now', async () => {
    seedStores()
    openSettings('general')
    const guard = mountGuard()
    try {
      render(<SettingsContent />, guard.rootOptions)
      for (const [from, row, section, item, shown] of [
        ['browser', 'proxy', 'advanced', null, 'browser-proxy'],
        ['workflows', 'workflow-custom-models', 'agents', 'codex', 'workflow-custom-models'],
        ['agents', 'workflow-custom-models', 'agents', 'codex', 'workflow-custom-models'],
        ['computer-use', 'no-allowed-apps', 'permissions', null, 'always-allow-apps'],
        ['permissions', 'page-permissions', 'permissions', null, 'always-allow-artifacts'],
      ] as const) {
        act(() => openSettingsRow(from, null, row))
        await settle()
        guard.expectNoCrash(`Settings link › ${from} › ${row}`)
        expect(useViewStore.getState().settings).toMatchObject({ section, item })
        expect(document.querySelector(`[data-setting-row="${shown}"]`), row).not.toBeNull()
      }
    } finally {
      guard.restore()
    }
  })
})
