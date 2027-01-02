// Node only. Media lives once per account, apart from the versioned JSON and the web reader.
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import {
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { ARTIFACT_ID } from './artifacts'
import { avType, imageType } from './media-signatures'
import { VIDEO_KEY } from './video'
import type { LibraryItem } from './video-api'
import type { MediaType } from './media'

interface Stored extends LibraryItem {
  mime: MediaType
  size: number
  hash: string
}
export interface ResolvedMedia extends Stored {
  file: string
}

async function regular(file: string): Promise<string> {
  const path = await realpath(file)
  if (path !== file || !(await stat(path)).isFile()) throw new Error('Missing video source')
  return path
}

export async function videoFileType(file: string, name: string) {
  const handle = await open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || !info.size) throw new Error('Invalid media file')
    const head = Buffer.alloc(65536)
    const { bytesRead } = await handle.read(head, 0, head.length, 0)
    const bytes = head.subarray(0, bytesRead)
    const image = imageType(bytes)
    const type = image ? { kind: 'image' as const, mimeType: image } : avType(bytes, name)
    if (!type) throw new Error('Unsupported media type')
    return { kind: type.kind, mime: type.mimeType, size: info.size }
  } finally {
    await handle.close()
  }
}

export function publicItem({ key, name, kind, receipt }: LibraryItem): LibraryItem {
  return { key, name, kind, ...(receipt ? { receipt } : {}) }
}

export class VideoLibrary {
  readonly root: string
  constructor(data: string, owner: string | null) {
    this.root = join(
      data,
      'video-media',
      createHash('sha256').update(JSON.stringify(owner)).digest('hex'),
    )
  }
  private grantPath(id: string, key: string): string {
    if (!ARTIFACT_ID.test(id) || !VIDEO_KEY.test(key)) throw new Error('Invalid video media id')
    return join(this.root, 'grants', id, key)
  }
  private async metadata(key: string): Promise<Stored> {
    if (!VIDEO_KEY.test(key)) throw new Error('Invalid media key')
    const file = await regular(join(this.root, key + '.json'))
    const item = JSON.parse(await readFile(file, 'utf8')) as Stored
    if (
      item.key !== key ||
      typeof item.name !== 'string' ||
      !Number.isSafeInteger(item.size) ||
      !/^[a-f0-9]{64}$/.test(item.hash) ||
      item.hash.slice(0, 32) !== key
    )
      throw new Error('Invalid video media record')
    return item
  }
  async list(): Promise<LibraryItem[]> {
    const names = await readdir(this.root).catch(() => [])
    const items: LibraryItem[] = []
    for (const name of names) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue
      const item = await this.metadata(name.slice(0, 32)).catch(() => null)
      if (item) items.push(publicItem(item))
    }
    return items
  }
  managedFile(key: string): string {
    if (!VIDEO_KEY.test(key)) throw new Error('Invalid media key')
    return join(this.root, key + '.media')
  }
  async resolve(id: string, key: string): Promise<ResolvedMedia> {
    await regular(this.grantPath(id, key))
    const item = await this.metadata(key)
    const file = await regular(this.managedFile(key))
    const actual = await videoFileType(file, item.name)
    if (item.size !== actual.size || item.mime !== actual.mime || item.kind !== actual.kind)
      throw new Error('Video source changed')
    return { ...item, file }
  }
  async reuse(id: string, key: string): Promise<ResolvedMedia> {
    const path = this.grantPath(id, key)
    await this.metadata(key)
    await mkdir(join(this.root, 'grants', id), { recursive: true, mode: 0o700 })
    await writeFile(path, '', { flag: 'wx', mode: 0o600 }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e
    })
    return this.resolve(id, key)
  }
  async relink(id: string, key: string, source: string) {
    await regular(this.grantPath(id, key))
    const expected = await this.metadata(key)
    return this.store(id, source, undefined, expected.hash)
  }
  async importFile(id: string, source: string, receipt?: string) {
    return this.store(id, source, receipt)
  }
  async importAudio(id: string, source: string, digest: string, title: string) {
    return this.store(id, source, undefined, digest, title)
  }
  private async store(
    id: string,
    source: string,
    receipt?: string,
    expectedHash?: string,
    title?: string,
  ): Promise<ResolvedMedia> {
    if (!ARTIFACT_ID.test(id)) throw new Error('Invalid video id')
    const name = title
      ? title + '.' + basename(source).split('.').at(-1)
      : basename(source).slice(-256)
    const type = await videoFileType(source, name)
    if (title && type.kind !== 'audio') throw new Error('Invalid audio resource')
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    const temp = join(this.root, randomUUID() + '.part')
    const file = await open(source, 'r')
    try {
      const hash = createHash('sha256')
      const stream = file.createReadStream({ autoClose: false, end: type.size - 1 })
      stream.on('data', (chunk) => hash.update(chunk))
      await pipeline(stream, createWriteStream(temp, { flags: 'wx', mode: 0o600 }))
      const digest = hash.digest('hex')
      if (expectedHash && digest !== expectedHash) throw new Error('Original does not match')
      const key = digest.slice(0, 32)
      if ((await stat(temp)).size !== type.size) throw new Error('Source changed during import')
      const previous = await this.metadata(key).catch(() => null)
      if (previous && previous.hash !== digest) throw new Error('Video media key collision')
      const item: Stored = previous
        ? { ...previous, ...(receipt ? { receipt } : {}) }
        : { key, name, hash: digest, ...type, ...(receipt ? { receipt } : {}) }
      await rename(temp, this.managedFile(key))
      await writeFile(temp, JSON.stringify(item), { flag: 'wx', mode: 0o600 })
      await rename(temp, join(this.root, key + '.json'))
      return await this.reuse(id, key)
    } finally {
      await file.close()
      await rm(temp, { force: true })
    }
  }
}
