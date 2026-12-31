import { create } from 'zustand'
import { useAccountStore } from '@renderer/stores/account'
import { readJson, writeJson } from '@renderer/lib/storage'

type Section = 'recent' | 'favorites'
export type ResourceFilter = Section | 'all'
interface Lists {
  recent: string[]
  favorites: string[]
}
const empty: Lists = { recent: [], favorites: [] }
const useLists = create<Record<string, Lists>>(() => ({}))
function load(key: string): Lists {
  const stored = readJson<Lists>(key, empty)
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 200) : []
  return { recent: list(stored?.recent), favorites: list(stored?.favorites) }
}

export function useResources(library: string) {
  const account = useAccountStore((s) =>
    s.status?.state === 'signed-in' ? s.status.account.id : 'local',
  )
  const key = ['kettu', 'video', 'resources', account, library].join('.')
  const stored = useLists((s) => s[key])
  const lists = stored ?? load(key)
  function update(section: Section, id: string) {
    const current = useLists.getState()[key] ?? lists
    const rest = current[section].filter((value) => value !== id)
    const remove = section === 'favorites' && current[section].includes(id)
    const items = remove ? rest : [id, ...rest].slice(0, section === 'recent' ? 24 : 200)
    const next = { ...current, [section]: items }
    useLists.setState({ [key]: next })
    writeJson(key, next)
  }
  return {
    ...lists,
    toggle: (id: string) => update('favorites', id),
    remember: (id: string) => update('recent', id),
    filter<T extends { id: string }>(items: T[], section: ResourceFilter) {
      if (section === 'all') return items
      const ids = lists[section]
      return items
        .filter((item) => ids.includes(item.id))
        .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    },
  }
}
