import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { IncomingMessage } from 'node:http'
import { avType, imageType } from '@shared/media-signatures'
import { findSound } from '@shared/video/audio-catalog'
import {
  isResourceBlob,
  isResourceFile,
  isVideoResource,
  RESOURCE_FILES,
  RESOURCE_MIME,
  RESOURCE_LIMIT,
  type ResourceBlob,
  type ResourceFile,
  type VideoResource,
} from '@shared/video/catalog'
import { check, Fault, object, type Database } from './database'
import {
  cloudStorage,
  configuredStore,
  fingerprint,
  identifier,
  verified,
  verifiedBytes,
  type ObjectStore,
} from './sharing/storage'

export function videoStore(env: NodeJS.ProcessEnv) {
  return configuredStore(
    {
      KETTU_WORKS_BUCKET: env.KETTU_VIDEO_BUCKET,
      KETTU_WORKS_ENDPOINT: env.KETTU_VIDEO_ENDPOINT,
      KETTU_WORKS_REGION: env.KETTU_VIDEO_REGION,
      KETTU_WORKS_ACCESS_FILE: env.KETTU_VIDEO_ACCESS_FILE,
      KETTU_WORKS_SECRET_FILE: env.KETTU_VIDEO_SECRET_FILE,
      KETTU_WORKS_DIR: env.KETTU_VIDEO_DIR,
    },
    'video-assets/',
  )
}

const DATA_LIMIT = 128 * 1024
type VideoUpload = { bytes: Buffer; blob: ResourceBlob }
export type Uploads = Partial<Record<ResourceFile, VideoUpload>>
export function upload(slot: ResourceFile, bytes: Buffer, name: string) {
  check(bytes.length >= 12 && bytes.length <= RESOURCE_LIMIT[slot], 'videoInvalidFile')
  const head = bytes.subarray(0, 65536)
  const type = slot === 'cover' ? imageType(head) : avType(head, name)?.mimeType
  const mime = RESOURCE_MIME[slot].find((allowed) => allowed === type)
  check(mime, 'videoInvalidFile')
  return {
    bytes,
    blob: { id: identifier(), bytes: bytes.length, digest: fingerprint(bytes), mime },
  }
}
export async function readVideoCommand(
  req: IncomingMessage,
  readBytes: (req: IncomingMessage, type: string, limit: number) => Promise<Buffer>,
) {
  const type = req.headers['content-type'] ?? ''
  const multipart = type.split(';')[0] === 'multipart/form-data'
  const limit =
    DATA_LIMIT + (multipart ? Object.values(RESOURCE_LIMIT).reduce((a, b) => a + b, 4096) : 0)
  const bytes = await readBytes(req, multipart ? 'multipart/form-data' : 'application/json', limit)
  const uploads: Uploads = {}
  try {
    let raw: unknown
    if (multipart) {
      const form = await new Response(bytes, { headers: { 'content-type': type } }).formData()
      for (const [slot, file] of form) {
        check(form.getAll(slot).length === 1)
        if (slot === 'data') {
          check(typeof file === 'string' && file.length <= DATA_LIMIT)
          raw = JSON.parse(file)
        } else {
          check(
            isResourceFile(slot) && typeof file !== 'string' && file.size <= RESOURCE_LIMIT[slot],
            'videoInvalidFile',
          )
          uploads[slot] = upload(slot, Buffer.from(await file.arrayBuffer()), file.name)
        }
      }
    } else raw = JSON.parse(bytes.toString())
    const body = object(raw)
    check(body.action === 'save' || !Object.keys(uploads).length)
    return { body, uploads }
  } catch (error) {
    if (error instanceof Fault) throw error
    throw new Fault('invalid')
  }
}

// A revision can retain its own files or upload replacements. Never take an object key on trust.
export function versionFiles(files: unknown, prior: VideoResource | undefined, uploads: Uploads) {
  const input = object(files)
  check(Object.keys(input).every(isResourceFile))
  const result: VideoResource['files'] = {}
  for (const slot of RESOURCE_FILES) {
    const original = prior?.files[slot]
    if (uploads[slot]) result[slot] = uploads[slot].blob
    else if (input[slot] !== undefined) {
      check(original && object(input[slot]).id === original.id, 'videoInvalidFile')
      result[slot] = original
    }
  }
  return result
}

export async function readVideoFile(
  db: Database,
  blob: ResourceBlob,
  store?: ObjectStore,
  legacy?: ObjectStore,
) {
  if (store) return verified(store, blob)
  const bytes = await db.bytes('SELECT data FROM video_asset_blobs WHERE digest=?', blob.digest)
  if (!bytes && legacy) return verified(legacy, blob)
  return verifiedBytes(blob, bytes)
}

function insertBlob(db: Database, digest: string, bytes: Buffer) {
  return db.run(
    'INSERT INTO video_asset_blobs(digest,data) VALUES(?,?::bytea) ON CONFLICT(digest) DO NOTHING',
    digest,
    bytes,
  )
}

export async function saveVideoFile(
  db: Database,
  file: VideoUpload,
  store: ObjectStore | undefined,
  staged: string[],
) {
  const { blob, bytes } = file
  if (store) {
    staged.push(blob.id)
    await store.put(blob.id, bytes)
  } else {
    await insertBlob(db, blob.digest, bytes)
  }
}

// The version manifests keep their opaque file IDs, including drafts and withdrawn revisions.
export function migrateVideoFiles(db: Database, directory: string, audio: string) {
  return db.library('video-assets', async () => {
    const legacy = cloudStorage({ directory })
    const files = await db.all<{ kind: string; id: string; slot: string; blob: ResourceBlob }>(
      `SELECT DISTINCT v.kind,v.id,f.key AS slot,f.value AS blob
       FROM video_asset_versions v, jsonb_each(v.item->'files') f
       WHERE NOT EXISTS (SELECT 1 FROM video_asset_blobs b WHERE b.digest=f.value->>'digest')`,
    )
    const copied = new Set<string>()
    const missing = new Set<string>()
    for (const { kind, id, slot, blob } of files) {
      check(isResourceFile(slot) && isResourceBlob(slot, blob), 'videoInvalidFile')
      if (copied.has(blob.digest)) continue
      let bytes: Buffer
      try {
        bytes = await legacy.get(blob.id)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        const sound = blob.bundled && findSound(id)
        if (!sound || sound.track !== kind) {
          // A later revision may reference the same bytes under another file ID.
          missing.add(blob.digest)
          continue
        }
        bytes = await readFile(join(audio, sound.id + '.ogg'))
      }
      await insertBlob(db, blob.digest, verifiedBytes(blob, bytes))
      copied.add(blob.digest)
      missing.delete(blob.digest)
    }
    check(!missing.size, 'videoFilesMissing')
    return copied.size
  })
}

export async function copyVideoFiles(
  db: Database,
  versions: unknown[],
  directory: string,
  options: { store?: ObjectStore; legacy?: ObjectStore; staged?: string[] },
) {
  const { legacy, staged } = options
  let { store } = options
  // A backup can run before schema initialization or between migration attempts.
  if (
    !store &&
    legacy &&
    !(await db.one("SELECT 1 WHERE to_regclass('video_asset_blobs') IS NOT NULL"))
  )
    store = legacy
  const copied = new Map<string, ResourceBlob>()
  const backup = cloudStorage({ directory: join(directory, 'video-assets') })
  for (const row of versions) {
    const { item, kind, id, version } = object(row)
    check(isVideoResource(item))
    check(item.kind === kind && item.id === id && item.version === version)
    for (const blob of Object.values(item.files)) {
      const original = blob.id
      const previous = copied.get(original)
      if (previous) {
        check(previous.digest === blob.digest && previous.bytes === blob.bytes, 'videoInvalidFile')
        blob.id = previous.id
        continue
      }
      if (staged) {
        const bytes = await verified(backup, blob)
        // External writes need fresh keys for cleanup. PostgreSQL rolls back with the versions.
        if (store) blob.id = identifier()
        await saveVideoFile(db, { blob, bytes }, store, staged)
      } else {
        await backup.put(original, await readVideoFile(db, blob, store, legacy))
      }
      copied.set(original, blob)
    }
  }
}
