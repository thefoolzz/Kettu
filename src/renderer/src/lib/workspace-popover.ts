import {
  createProjectScriptId,
  MAX_PROJECT_SCRIPTS,
  validateProjectScript,
  type ProjectScript,
  type ProjectScriptIcon,
} from '@shared/project-scripts'

export interface ProjectScriptDraft {
  id?: string
  name: string
  command: string
  icon?: ProjectScriptIcon
}

export type ProjectScriptMutationResult =
  { ok: true; scripts: ProjectScript[]; saved: ProjectScript } | { ok: false; reason: string }

/** 新增或编辑单条项目脚本（纯函数）：自动校验合法性、去重 ID 并守住最大数量上限。 */
export function upsertProjectScript(
  current: readonly ProjectScript[],
  draft: ProjectScriptDraft,
  generateId: () => string = createProjectScriptId,
): ProjectScriptMutationResult {
  const editingExisting = draft.id !== undefined && current.some((item) => item.id === draft.id)
  if (!editingExisting && current.length >= MAX_PROJECT_SCRIPTS) {
    return { ok: false, reason: `At most ${MAX_PROJECT_SCRIPTS} project scripts are supported` }
  }

  let id = draft.id
  if (!id) {
    const used = new Set(current.map((item) => item.id))
    do {
      id = generateId()
    } while (used.has(id))
  }

  const checked = validateProjectScript({
    id,
    name: draft.name,
    command: draft.command,
    ...(draft.icon ? { icon: draft.icon } : {}),
  })
  if (!checked.ok) return checked

  const saved = checked.script
  const next = editingExisting
    ? current.map((item) => (item.id === saved.id ? saved : item))
    : [...current, saved]
  return { ok: true, scripts: next, saved }
}

/** 从项目脚本列表中删除指定脚本（纯函数）。 */
export function removeProjectScript(
  current: readonly ProjectScript[],
  scriptId: string,
): ProjectScript[] {
  return current.filter((item) => item.id !== scriptId)
}

/** 上移或下移指定项目脚本（纯函数），越界或未命中时返回原顺序副本。 */
export function moveProjectScript(
  current: readonly ProjectScript[],
  scriptId: string,
  direction: 'up' | 'down',
): ProjectScript[] {
  const index = current.findIndex((item) => item.id === scriptId)
  if (index === -1) return [...current]
  const target = direction === 'up' ? index - 1 : index + 1
  if (target < 0 || target >= current.length) return [...current]
  const next = [...current]
  const [moved] = next.splice(index, 1)
  if (!moved) return [...current]
  next.splice(target, 0, moved)
  return next
}
