import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { CLOUD_ID } from '@shared/cloud-works'
import { check, Fault, str } from '../database'

export const identifier = () => randomUUID().replaceAll('-', '')
export const fingerprint = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex')
export interface ObjectStore {
  get(id: string): Promise<Buffer>
  put(id: string, data: Buffer): Promise<void>
  remove(id: string): Promise<void>
}
interface S3Config {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}
interface Bucket {
  file(path: string): { arrayBuffer(): Promise<ArrayBuffer> }
  write(path: string, data: Uint8Array): Promise<number>
  delete(path: string): Promise<void>
}
function blobName(id: string) {
  check(CLOUD_ID.test(id), 'invalid_object')
  return 'objects/' + id.slice(0, 2) + '/' + id
}

export function cloudStorage(
  options: { directory: string } | { s3: S3Config },
  prefix = '',
): ObjectStore {
  const path = (id: string) => prefix + blobName(id)
  if ('directory' in options) {
    const root = options.directory
    return {
      get: (id) => readFile(join(root, path(id))),
      async put(id, data) {
        const dest = join(root, path(id))
        const temporary = dest + '.' + identifier() + '.tmp'
        await mkdir(dirname(dest), { recursive: true, mode: 0o700 })
        try {
          await writeFile(temporary, data, { mode: 0o600, flag: 'wx', flush: true })
          await rename(temporary, dest)
        } finally {
          await rm(temporary, { force: true })
        }
      },
      remove: (id) => rm(join(root, path(id)), { force: true }),
    }
  }
  const { Bun } = globalThis as typeof globalThis & {
    Bun: { S3Client: new (config: S3Config) => Bucket }
  }
  const client = new Bun.S3Client(options.s3)
  return {
    async get(id) {
      return Buffer.from(await client.file(path(id)).arrayBuffer())
    },
    async put(id, data) {
      await client.write(path(id), data)
    },
    async remove(id) {
      await client.delete(path(id))
    },
  }
}

export function trustedOrigin(value: unknown) {
  const url = new URL(str(value, 512))
  check(
    url.origin === value &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          (url.hostname === 'localhost' || url.hostname === '127.0.0.1'))),
    'invalid_origin',
  )
  return url
}

export async function configuredStore(
  env: NodeJS.ProcessEnv,
  prefix = '',
): Promise<ObjectStore | undefined> {
  if (env.KETTU_WORKS_BUCKET) {
    check(!env.KETTU_WORKS_DIR)
    const endpoint = trustedOrigin(env.KETTU_WORKS_ENDPOINT)
    check(endpoint.protocol === 'https:')
    const credential = async (path?: string) => str(await readFile(str(path, 4096), 'utf8'), 2048)
    return cloudStorage(
      {
        s3: {
          endpoint: endpoint.origin,
          region: env.KETTU_WORKS_REGION || 'us-east-1',
          bucket: str(env.KETTU_WORKS_BUCKET),
          accessKeyId: await credential(env.KETTU_WORKS_ACCESS_FILE),
          secretAccessKey: await credential(env.KETTU_WORKS_SECRET_FILE),
        },
      },
      prefix,
    )
  }
  if (env.KETTU_WORKS_DIR)
    return cloudStorage({ directory: str(env.KETTU_WORKS_DIR, 4096) }, prefix)
  return undefined
}

export interface StoredFile {
  id: string
  bytes: number
  digest: string
  path: string
}
export function verifiedBytes(file: Pick<StoredFile, 'bytes' | 'digest'>, bytes?: Buffer) {
  check(
    bytes && bytes.length === file.bytes && fingerprint(bytes) === file.digest,
    'unavailable',
    503,
  )
  return bytes
}
export async function verified(store: ObjectStore, file: Omit<StoredFile, 'path'>) {
  try {
    return verifiedBytes(file, await store.get(file.id))
  } catch {
    throw new Fault('unavailable', 503)
  }
}
