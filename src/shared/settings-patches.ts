import type { SettingsPatch } from './settings'

/** Merges patches in order, the later winning key by key, lists, fonts and proxy configs replaced whole. */
export function mergePatches(patches: readonly SettingsPatch[]): SettingsPatch {
  const merged: Record<string, unknown> = {}
  for (const patch of patches) {
    for (const [section, value] of Object.entries(patch)) {
      const held = merged[section]
      merged[section] =
        isRecord(held) && isRecord(value) && section !== 'proxy'
          ? deepMerge(held, value, section)
          : value
    }
  }
  return merged as SettingsPatch
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function deepMerge(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  parentKey?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...a }
  for (const [key, value] of Object.entries(b)) {
    const held = out[key]
    // Discriminated union proxy configs must replace whole so switching modes leaves no stale fields.
    // The fonts too, or a font set back to the theme's would stay.
    const replaceWhole =
      (parentKey === 'browser' && key === 'proxy') ||
      (parentKey === 'appearance' && key === 'fonts') ||
      parentKey === 'agentProxies'
    out[key] =
      !replaceWhole && isRecord(held) && isRecord(value) ? deepMerge(held, value, key) : value
  }
  return out
}
