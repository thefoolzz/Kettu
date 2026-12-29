import { randomUUID } from 'node:crypto'
import { open, unlink } from 'node:fs/promises'
import path from 'node:path'

export const MEDIA_REQUEST_TIMEOUT_MS = 190_000

export async function saveMedia(
  folder: string,
  prefix: 'speech' | 'image',
  extension: string,
  bytes: Uint8Array,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const file = prefix + '-' + randomUUID() + '.' + extension
  const target = path.join(folder, file)
  const handle = await open(target, 'wx', 0o600)
  try {
    await handle.writeFile(bytes, { signal })
  } catch (error) {
    await unlink(target).catch(() => {})
    throw error
  } finally {
    await handle.close()
  }
  return file
}
