import { isWebPageFile } from '@shared/artifact-files'
import { CANVAS_LIMITS, PAGE_MAX, PAGE_MIN } from '@shared/canvas-doc'
import type { PresentationPlan, PresentationTarget } from '@shared/artifact-presentation'

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid presentation')
}

function label(value: unknown): string {
  check(typeof value === 'string' && value.length <= 1024)
  return value
}

function place(value: number, low = 1): number {
  check(Number.isSafeInteger(value) && value >= low && value <= 9999)
  return value
}

function targetOf(target: PresentationTarget): PresentationTarget {
  check(target && typeof target === 'object')
  switch (target.kind) {
    case 'file':
      check(typeof target.file === 'string' && isWebPageFile(target.file))
      return { kind: 'file', file: target.file }
    case 'legacy':
      return { kind: 'legacy', group: place(target.group, 0), index: place(target.index) }
    case 'slide':
      return { kind: 'slide', number: place(target.number) }
    case 'diagram':
      return { kind: 'diagram', page: label(target.page) }
    default:
      throw new Error('Invalid presentation target')
  }
}

export function parsePresentation(raw: unknown): PresentationPlan {
  check(raw && typeof raw === 'object')
  const { version, start, sheets, title, reduceMotion } = raw as PresentationPlan
  check(Number.isSafeInteger(version) && version > 0 && typeof reduceMotion === 'boolean')
  check(Array.isArray(sheets) && sheets.length && sheets.length <= CANVAS_LIMITS.pages)
  const keys = new Set<string>()
  const checked = sheets.map((sheet) => {
    check(sheet && typeof sheet === 'object')
    const { key, width, height, name, group, groupName, target } = sheet
    check(label(key) && !keys.has(key))
    keys.add(key)
    check(
      [width, height].every(
        (side) => Number.isFinite(side) && side >= PAGE_MIN && side <= PAGE_MAX,
      ),
    )
    return {
      key,
      width,
      height,
      name: label(name),
      group: label(group),
      groupName: label(groupName),
      target: targetOf(target),
    }
  })
  check(keys.has(start))
  return { version, start, title: label(title), reduceMotion, sheets: checked }
}
