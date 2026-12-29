import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { DEFAULT_IMAGE_CAPABILITIES } from '@shared/generated-image'
import { callImage, imageTools } from './image-tool'

const model = {
  id: 'paint',
  version: 3,
  capabilities: { ...DEFAULT_IMAGE_CAPABILITIES, edits: true },
}
const access = { origin: 'http://127.0.0.1', token: 'test', models: [model] }
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAC0lEQVR4nGNgQAcAABIAAXfx+gAAAAAASUVORK5CYII=',
  'base64',
)

it('restricts image editing to numbered inputs of the current session and editing models', async () => {
  const caller = { sessionId: 's1', project: tmpdir() }
  const plain = { ...access, models: [{ ...model, capabilities: DEFAULT_IMAGE_CAPABILITIES }] }
  expect(imageTools(plain)[0]?.inputSchema.properties).not.toHaveProperty('mask')
  expect(imageTools(access)[0]?.inputSchema.properties).toHaveProperty('mask')
  let reads = 0
  const read = async () => {
    reads++
    return null
  }
  const edit = { prompt: 'sky', image: 1 }
  for (const args of [
    { image: 'private.png' },
    { image: 'https://example.test/x' },
    { image: 0 },
    { image: [] },
    { image: [1, 1] },
    { mask: 2 },
    { image: 1, mask: 1 },
    { image: 1, mask: 'private.png' },
    { image: 1, n: 2 },
  ]) {
    expect(
      (await callImage(access, caller, { prompt: 'sky', ...args }, undefined, read)).isError,
    ).toBe(true)
  }
  expect((await callImage(plain, caller, edit, undefined, read)).isError).toBe(true)
  expect(
    (await callImage(access, { ...caller, subagent: true }, edit, undefined, read)).isError,
  ).toBe(true)
  expect(reads).toBe(0)
  expect((await callImage(access, caller, edit, undefined, read)).isError).toBe(true)
  expect(reads).toBe(1)
})

it('keeps only valid receipt ids on failed image responses without replaying the request', async () => {
  const id = 'R-' + 'a'.repeat(20)
  let count = 0
  const server = createServer((req, res) => {
    req.resume()
    count++
    res.writeHead(count === 2 ? 200 : 502, {
      'x-request-id': count === 3 ? 'private-header' : id,
      'content-type': 'image/png',
    })
    res.end('private-body')
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('No listener')
    const endpoint = { ...access, origin: 'http://127.0.0.1:' + addr.port }
    for (const valid of [true, true, false]) {
      const result = await callImage(
        endpoint,
        { sessionId: 's1', project: tmpdir() },
        { prompt: 'sky' },
      )
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result)).not.toMatch(/private-|chargedCny/)
      expect(JSON.stringify(result.content).includes(id)).toBe(valid)
    }
    expect(count).toBe(3)
  } finally {
    server.close()
  }
})

it('transfers only the requested images, uses a separate mask and saves a fresh file', async () => {
  const project = await mkdtemp(join(tmpdir(), 'kettu-edit-'))
  const requests: unknown[] = []
  const server = createServer(async (req, res) => {
    const body = []
    for await (const chunk of req) body.push(chunk)
    requests.push([
      req.url,
      req.headers['x-image-model'],
      JSON.parse(Buffer.concat(body).toString()),
    ])
    res.writeHead(200, {
      'content-type': 'image/png',
      'x-request-id': 'R-aaaaaaaaaaaaaaaaaaaa',
      'x-charged-micro-cny': '1300000',
    })
    res.end(png)
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('No listener')
    const reply = await callImage(
      { ...access, origin: 'http://127.0.0.1:' + addr.port },
      { sessionId: 's1', project },
      { prompt: 'blue', image: [1, 3], mask: 2 },
      undefined,
      async (session, indices) => {
        expect(session).toBe('s1')
        expect(indices).toEqual([1, 3, 2])
        return [png, png, png]
      },
    )
    const ref = { image_url: 'data:image/png;base64,' + png.toString('base64') }
    expect(requests).toEqual([
      [
        '/v1/tools/image/edit',
        'paint',
        expect.objectContaining({ model: 'paint', images: [ref, ref], mask: ref }),
      ],
    ])
    expect(reply.structuredContent).toMatchObject({
      operation: 'edit',
      model: 'paint',
      chargedCny: 1.3,
      width: 2,
      height: 2,
    })
    expect(await readFile(join(project, String(reply.structuredContent?.path)))).toEqual(png)
  } finally {
    server.close()
    await rm(project, { recursive: true, force: true })
  }
})
