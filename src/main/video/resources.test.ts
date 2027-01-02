import { createHash } from 'node:crypto'
import { mkdtemp, realpath, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resourceRef, type SoundResource } from '@shared/video/catalog'
import { VideoLibrary } from '@shared/video-library'
import { VideoResources } from './resources'

it('verifies video resources before granting media and scopes offline copies to the service and account', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'catalog-')))
  try {
    const media = await readFile('resources/video-audio/fast-swipe.ogg')
    const digest = createHash('sha256').update(media).digest('hex')
    const item: SoundResource = {
      id: 'asset-' + 'a'.repeat(20),
      kind: 'sfx',
      version: 2,
      name: 'Wind',
      nameZh: '',
      category: 'nature',
      collection: 'new',
      tags: [],
      rank: 0,
      premium: true,
      rights: 'Kettu',
      params: { seconds: 0.32 },
      files: { audio: { id: 'b'.repeat(32), bytes: media.length, digest, mime: 'audio/ogg' } },
    }
    const ref = resourceRef(item)
    const id = 'art_' + 'A'.repeat(26)
    const library = new VideoLibrary(root, 'first')
    let owner: string | null = 'first'
    let enabled = true
    let available = true
    let corrupt = true
    let expired = false
    let calls = 0
    const create = (base = 'https://example.test') =>
      new VideoResources(
        root,
        {
          base,
          account: () => ({ withAccessToken: async (run) => run('member') }),
          async fetch(url, init) {
            calls++
            if (!available) throw new Error('offline')
            expect(init?.redirect).toBe('error')
            expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member')
            if (url.endsWith('/api/video-assets')) {
              return Response.json({
                resources: [item],
                memberUntil: expired ? 1 : Date.now() + 60000,
              })
            }
            return new Response(corrupt ? Buffer.alloc(media.length) : media)
          },
        },
        () => owner,
        () => enabled,
      )
    const client = create()
    await expect(client.catalog(true)).resolves.toMatchObject({ resources: [item] })
    await expect(client.file({ ...ref, id: '../file' }, 'audio')).rejects.toThrow()
    await expect(client.file({ ...ref, version: 1 }, 'audio')).rejects.toThrow()
    await expect(client.file(ref, 'unknown')).rejects.toThrow()
    await expect(client.file(ref, 'audio')).rejects.toThrow()
    corrupt = false
    const copy = await client.file(ref, 'audio')
    expect(await readFile(copy.file)).toEqual(media)
    available = false
    const offline = create()
    expect((await offline.catalog(false)).resources).toEqual([item])
    const stored = await offline.attach(id, library, ref)
    expect(stored.hash).toBe(digest)
    const unavailable = { source: 'unavailable', resources: [] }
    expect(await create('https://other.test').catalog(false)).toEqual(unavailable)
    await writeFile(copy.file, Buffer.alloc(media.length))
    await expect(offline.file(ref, 'audio')).rejects.toThrow()
    expect(await readFile((await library.resolve(id, stored.key)).file)).toEqual(media)
    owner = 'second'
    expect(await offline.catalog(false)).toEqual(unavailable)
    owner = 'first'
    available = true
    expired = true
    expect((await client.catalog(true)).resources).toEqual([])
    const before = calls
    enabled = false
    expect((await client.catalog(true)).source).toBe('bundled')
    await expect(client.file(ref, 'audio')).rejects.toThrow()
    expect(calls).toBe(before)
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
