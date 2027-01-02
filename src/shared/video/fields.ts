export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function onlyKeys(value: Record<string, unknown>, ...keys: string[]) {
  return Object.keys(value).every((k) => keys.includes(k))
}
