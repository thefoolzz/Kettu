import {
  CLOUD_DIGEST,
  CLOUD_ID,
  CLOUD_TYPES,
  CLOUD_ASSET,
  SNAPSHOT_ENTRY,
  SNAPSHOT_VIEWER,
  BLOCK_KINDS,
  type CloudType,
  type CloudManifest,
  type WorkSnapshot,
  type SnapshotBlock,
} from '@shared/cloud-works'
import { VERSION_FILES, DISK_FILE_BYTES, VERSION_BYTES } from '@shared/artifact-files'
import { check, int, object, Fault, str } from '../database'
import { fingerprint } from './storage'

export const SNAPSHOT_LIMIT = 4 * 1024 * 1024
export function id(value: unknown) {
  check(typeof value === 'string' && CLOUD_ID.test(value))
  return value
}

export function manifestOf(body: Record<string, unknown>): CloudManifest {
  const { files, viewer, type, source, work, expected } = body
  check(typeof source === 'string' && CLOUD_DIGEST.test(source))
  check(CLOUD_TYPES.some((t) => t === type) && viewer === SNAPSHOT_VIEWER, 'unsupported', 422)
  check(Array.isArray(files) && files.length > 0)
  check(files.length <= VERSION_FILES, 'page_too_large', 413)
  let total = 0
  const paths = new Set<string>()
  const checked = files.map((entry, index) => {
    const { path, digest, bytes } = object(entry)
    check(
      typeof path === 'string' &&
        (index === 0 ? path === SNAPSHOT_ENTRY : CLOUD_ASSET.test(path)) &&
        !paths.has(path),
    )
    paths.add(path)
    check(typeof digest === 'string' && CLOUD_DIGEST.test(digest))
    check(typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0)
    total += bytes
    check(
      bytes <= (index === 0 ? SNAPSHOT_LIMIT : DISK_FILE_BYTES) && total <= VERSION_BYTES,
      'page_too_large',
      413,
    )
    return { path, digest, bytes }
  })
  return {
    source,
    viewer,
    type: type as CloudType,
    version: int(body.version, 1, Number.MAX_SAFE_INTEGER),
    files: checked,
    ...(work === undefined && expected === undefined
      ? {}
      : { work: id(work), expected: id(expected) }),
  }
}

export function readSnapshot(bytes: Buffer, files: readonly { path: string }[]): WorkSnapshot {
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new Fault('invalid')
  }
  const page = object(raw)
  const title = str(page.title, 512)
  check(Array.isArray(page.blocks) && page.blocks.length > 0 && page.blocks.length <= 20000)
  const paths = new Set(files.slice(1).map((f) => f.path))
  const used = new Set<string>()
  const blocks = page.blocks.map((entry): SnapshotBlock => {
    const { kind, text, path } = object(entry)
    check(typeof text === 'string' && BLOCK_KINDS.some((k) => k === kind))
    if (kind === 'image') {
      check(typeof path === 'string' && paths.has(path) && CLOUD_ASSET.test(path))
      used.add(path)
      return { kind, path, text }
    }
    return { kind: kind as Exclude<SnapshotBlock['kind'], 'image'>, text }
  })
  check(used.size === paths.size)
  return { title, blocks }
}

const prefixes: Record<string, string> = {
  png: '89504e470d0a1a0a',
  jpg: 'ffd8ff',
  gif: '47494638',
  webp: '52494646',
}
export function verifyFile(bytes: Buffer, manifest: CloudManifest, position: number) {
  const file = manifest.files[position]
  check(file && file.bytes === bytes.length && file.digest === fingerprint(bytes), 'invalid_file')
  if (position === 0) return readSnapshot(bytes, manifest.files).title
  const ext = file.path.split('.').pop()!
  check(
    bytes.subarray(0, 12).toString('hex').startsWith(prefixes[ext]!) &&
      (ext !== 'webp' || bytes.toString('ascii', 8, 12) === 'WEBP'),
    'invalid_file',
  )
  return null
}
