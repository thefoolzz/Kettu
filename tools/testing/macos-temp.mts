import { mkdtemp, rm } from 'node:fs/promises'
import type { TestProject } from 'vitest/node'

// macOS aliases /var to /private/var. Resolving the default temp path makes some
// socket names too long for sun_path. Give all workers and their children one short real path.
export default async function setup({ config }: TestProject) {
  const dir = await mkdtemp('/private/tmp/kettu-')
  config.env = { ...config.env, TMPDIR: dir }
  return () => rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
