import { create } from 'zustand'
import { useAccountStore } from '@renderer/stores/account'
import { readJson, writeJson } from '@renderer/lib/storage'
import { resourceRef, type VideoResource } from '@shared/video/catalog'
import { useWorkspace } from '../context'

type Section = 'recent' | 'favorites'
export type ResourceFilter = Section | 'all' | Exclude<VideoResource['collection'], 'standard'>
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
  const { catalogStatus } = useWorkspace()
  const account = useAccountStore((s) =>
    s.status?.state === 'signed-in' ? s.status.account.id : 'local',
  )
  const key = ['kettu', 'video', 'resources', account, library].join('.')
  const stored = useLists((s) => s[key])
  const lists = stored ?? load(key)
  function update(section: Section, item: string | VideoResource) {
    const id = typeof item === 'string' ? item : item.id
    const current = useLists.getState()[key] ?? lists
    const rest = current[section].filter((value) => value !== id)
    const remove = section === 'favorites' && current[section].includes(id)
    const items = remove ? rest : [id, ...rest].slice(0, section === 'recent' ? 24 : 200)
    const next = { ...current, [section]: items }
    useLists.setState({ [key]: next })
    writeJson(key, next)
    if (!remove && typeof item !== 'string' && catalogStatus === 'online') {
      void window.kettu.video
        ?.usage(resourceRef(item), section === 'recent' ? 'use' : 'favorite')
        .catch(() => {})
    }
  }
  return {
    ...lists,
    toggle: (item: string | VideoResource) => update('favorites', item),
    remember: (item: string | VideoResource) => update('recent', item),
    filter<T extends { id: string }>(items: T[], section: ResourceFilter) {
      if (section === 'all') return items
      if (section !== 'favorites' && section !== 'recent')
        return items.filter((item) => 'collection' in item && item.collection === section)
      const ids = lists[section]
      return items
        .filter((item) => ids.includes(item.id))
        .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    },
  }
}
