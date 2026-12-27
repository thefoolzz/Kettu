/** The name the snapshot lists a model under; `src/agent-host/providers/public-model-data.ts` has a copy. */
export function modelFactKey(id: string): string {
  const name = id.trim().toLowerCase().split('/').filter(Boolean).pop() ?? ''
  return name
    .replace(/:(?:free|beta|thinking|online|nitro|extended|exacto)$/, '')
    .replace(/-\d{8}$/, '')
    .replace(/-\d{4}-\d{2}-\d{2}$/, '')
}

export function publicLimit(limits: ReadonlyMap<string, number>, id: string): number | null {
  const key = modelFactKey(id)
  // Services write a version as `4-5` or `4.5`.
  return (
    limits.get(key) ??
    limits.get(key.replace(/(\d)-(?=\d(?:-|$))/g, '$1.')) ??
    limits.get(key.replace(/(\d)\.(?=\d)/g, '$1-')) ??
    null
  )
}
