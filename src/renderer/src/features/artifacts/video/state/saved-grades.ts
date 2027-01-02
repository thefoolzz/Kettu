import { create } from 'zustand'
import { isGrade, type Grade } from '@shared/video/visual-catalog'
import { useAccountStore } from '@renderer/stores/account'
import { readJson, writeJson } from '@renderer/lib/storage'
interface SavedGrade {
  name: string
  grade: Grade
}
const useGrades = create<Record<string, SavedGrade[]>>(() => ({}))
export function useSavedGrades() {
  const account = useAccountStore((s) =>
    s.status?.state === 'signed-in' ? s.status.account.id : 'local',
  )
  const key = 'kettu.video.filters.' + account
  const current = useGrades((s) => s[key])
  const data = current ?? readJson<SavedGrade[]>(key, [])
  const entries = Array.isArray(data)
    ? data
        .filter(
          (item) => typeof item?.name === 'string' && item.name.length <= 32 && isGrade(item.grade),
        )
        .slice(0, 32)
    : []
  function save(name: string, grade?: Grade) {
    const next = entries.filter((item) => item.name !== name)
    if (grade) next.unshift({ name, grade })
    useGrades.setState({ [key]: next.slice(0, 32) })
    writeJson(key, next.slice(0, 32))
  }
  return { entries, save }
}
