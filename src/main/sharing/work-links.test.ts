import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { Sharing } from './index'

it('limits work link status to local artifacts owned by the current account and reader', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'work-links-'))
  const account = { id: 'a', email: 'a@example.test' }
  let owner: typeof account | null = account
  let origin = 'https://reader.example.test'
  const id = 'art_' + 'A'.repeat(26)
  let artifactOwner = 'a'
  const revision = '1'.repeat(32)
  const source = createHash('sha256')
    .update(JSON.stringify([account.id, id]))
    .digest('hex')
  const link = {
    id: 'abcdefghij',
    title: 'Public title',
    url: 'https://abcdefghij.reader.example.test/',
    version: 2,
    revision,
    generation: 1,
    access: 'code',
    publishId: 'private',
    bytes: 10,
    createdAt: 1,
  }
  const work = {
    id: '2'.repeat(32),
    source,
    title: 'Private title',
    type: 'article',
    version: 3,
    revision,
    bytes: 11,
    updated: 2,
    link,
  }
  const library = {
    origin,
    works: [work],
    sharing: true,
    codeOnly: false,
    uploadsPaused: false,
    usage: { bytes: 11, limit: 100 },
  }
  try {
    const sharing = await Sharing.load({
      userDataPath: dir,
      contentDir: dir,
      kettu: {
        base: 'https://account.example.test',
        account: () => owner,
        workOrigin: () => origin,
        withToken: (call) => call('token'),
      },
      host: {
        content: async () => ({ kind: 'not_found' }),
        artifacts: async () => [
          {
            id,
            version: 3,
            createdAt: 1,
            updatedAt: 2,
            deleted: false,
            ownerAccountId: artifactOwner,
          },
        ],
      },
      fetch: async () => Response.json(library),
      cipher: { encrypt: async (text) => text, decrypt: async (text) => text },
      encryptionAvailable: async () => true,
      plainText: () => false,
    })
    await sharing.works({ action: 'list' })
    expect(sharing.status().workLinks).toEqual([
      { id, link: link.id, version: 2, access: 'code', active: true },
    ])
    owner = null
    expect(sharing.status().workLinks).toBeUndefined()
    owner = { id: 'b', email: 'b@example.test' }
    expect(sharing.status().workLinks).toBeUndefined()
    owner = account
    origin = 'https://another.example.test'
    expect(sharing.status().workLinks).toBeUndefined()
    origin = library.origin
    artifactOwner = 'b'
    await sharing.works({ action: 'list' })
    expect(sharing.status().workLinks).toBeUndefined()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
