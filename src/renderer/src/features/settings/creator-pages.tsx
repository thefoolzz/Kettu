import { Icon } from '@renderer/components/affect/app-shell'
import { openSettings } from '@renderer/stores/view'
import { CREATOR_GROUPS, CREATOR_PARENT, creatorSetting } from '@shared/creator-settings'
import { CATALOG, type SettingsSection } from '@shared/settings-catalog'
import type { RowDef, SectionDef } from './model'
import { ItemLine, ItemRow } from './rows'

function link(page: SectionDef): RowDef {
  const open = () => openSettings(page.id)
  return {
    id: `page-${page.id}`,
    setting: page.rows[0]!.setting,
    item: { name: page.title, description: page.description },
    group: { id: 'subpages', label: page.title, unlabeled: true },
    layout: 'custom',
    open,
    render: () => (
      <ItemRow
        item={page.id}
        label={page.title}
        tile={<Icon icon={page.icon} size={18} />}
        name={page.title}
        onOpen={open}
      >
        <ItemLine wrap>{page.description}</ItemLine>
      </ItemRow>
    ),
  }
}

/** Keep nested pages mounted on their own routes: several load data only while active. */
export function creatorPages(all: SectionDef[][]) {
  const source = all.flat()
  const pages = new Map<SettingsSection, SectionDef>()
  for (const section of source) {
    const id = section.id as SettingsSection
    const rows = section.rows.filter((row) => {
      if (!creatorSetting(CATALOG[row.setting])) return false
      if (id === 'artifacts' && row.id === 'published-empty') return false
      if (id === 'hosts' && !row.open) return false
      return true
    })
    pages.set(id, { ...section, rows })
  }
  const about = pages.get('about')!
  about.rows.push(...pages.get('updates')!.rows)
  const groups = CREATOR_GROUPS.map((ids) => ids.map((id) => pages.get(id)!))
  const sections = groups.flat()
  for (const [child, parent] of Object.entries(CREATOR_PARENT)) {
    const page = pages.get(child as SettingsSection)!
    if (!page.rows.length) continue
    pages.get(parent)!.rows.push(link(page))
    sections.push(page)
  }
  return { sections, groups }
}
