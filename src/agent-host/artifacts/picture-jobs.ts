import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import {
  IMAGE_EDIT_BYTES,
  IMAGE_EDIT_COUNT,
  generatedImageInfo,
  imageOptions,
  validEditMask,
} from '@shared/generated-image'
import { CANVAS_FILE, parseCanvasDoc } from '@shared/canvas-doc'
import { frameActions } from '@shared/canvas-actions'
import { pictureAsset } from '@shared/artifact-pictures'
import { MICRO_CNY_PER_YUAN } from '@shared/model-billing'
import {
  pendingPicture,
  type FrameSource,
  type PictureCommand,
  type PictureInput,
  type PictureJob,
  type PictureStatus,
} from '@shared/picture-jobs'
import { ATTACHMENT_LIMIT } from '@shared/attachments'
import type { TurnReceipts } from '@shared/turn-receipts'
import { HostError, invalidParams } from '../errors'
import { writeFileAtomic } from '../storage'
import type { Handlers } from '../rpc'
import { callImage } from './image-tool'
import type { ArtifactStore } from './store'

type Start = Extract<PictureCommand, { op: 'start' | 'repeat' }>
interface Dependencies {
  writeJobs?: typeof writeFileAtomic
  root: string
  store: ArtifactStore
  project: (sessionId: string) => string
  keep: (sessionId: string) => Promise<void>
  access: () => Parameters<typeof callImage>[0]
  receipts: (sessionId: string, from: number, through: number) => Promise<TurnReceipts | null>
}
interface Queue {
  dir: string
  account: string | null
  sessionId: string
  jobs: PictureJob[]
  published: PictureJob[]
  writing: Promise<void>
  submitting: Promise<void>
}
const newId = () => randomUUID().replaceAll('-', '')
const validId = /^[a-f0-9]{32}$/
const gone = () => new HostError('not_found', 'The picture or its source is no longer available.')
const invalid = () => invalidParams('Check the model, image dimensions, mask and input size.')

function folder(q: Queue, job: PictureJob) {
  if (!validId.test(job.job)) throw gone()
  return join(q.dir, job.job)
}
// Only top-level job fields change. A reply must not advance while a later save is pending.
function snapshot(jobs: PictureJob[]) {
  return jobs.map((job) => ({ ...job }))
}
async function result(q: Queue, job: PictureJob) {
  const dir = folder(q, job)
  const file = (await readdir(dir)).find((f) => /^image-[a-f0-9-]+\.png$/.test(f))
  if (!file) throw gone()
  const data = await readFile(join(dir, file))
  const info = generatedImageInfo(data)
  if (
    !info ||
    info.mime !== 'image/png' ||
    (job.size !== 'auto' && job.size !== info.width + 'x' + info.height)
  )
    throw gone()
  return { data, info }
}
async function load(dir: string, sessionId: string, account: string | null): Promise<Queue> {
  let jobs: PictureJob[] = []
  try {
    jobs = JSON.parse(await readFile(join(dir, 'jobs.json'), 'utf8')) as PictureJob[]
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  const queue: Queue = {
    dir,
    sessionId,
    account,
    jobs,
    published: [],
    writing: Promise.resolve(),
    submitting: Promise.resolve(),
  }
  for (const job of jobs.filter(pendingPicture)) {
    if (job.state === 'queued') {
      job.state = 'stopped'
      continue
    }
    // Never replay an interrupted paid request. Its PNG may already be on disk.
    try {
      const { info } = await result(queue, job)
      Object.assign(job, { state: 'done', width: info.width, height: info.height })
    } catch {
      job.state = 'uncertain'
    }
  }
  queue.published = snapshot(jobs)
  return queue
}

async function layers(q: Queue, job: PictureJob): Promise<PictureInput[]> {
  const dir = folder(q, job)
  const part = async (name: string) => Uint8Array.from(await readFile(join(dir, name))).buffer
  return Promise.all(
    job.inputs.map(async ({ guides, ...input }, index) => ({
      ...input,
      ...(index === 0 && job.masked && { mask: await part('mask') }),
      ...(index === 0 && job.padded && { padded: await part('padded') }),
      ...(guides && {
        guides: await Promise.all(
          Array.from({ length: guides }, (_, i) => part('guide-' + index + '-' + i)),
        ),
      }),
    })),
  )
}
async function saveLayers(dir: string, inputs: PictureInput[]) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const put = (name: string, bytes: ArrayBuffer) =>
    writeFile(join(dir, name), new Uint8Array(bytes), { flag: 'wx', mode: 0o600 })
  for (const [index, input] of inputs.entries()) {
    if (input.mask) await put('mask', input.mask)
    if (input.padded) await put('padded', input.padded)
    for (const [i, g] of (input.guides ?? []).entries()) await put('guide-' + index + '-' + i, g)
  }
}

function split(inputs: PictureInput[], combine: boolean) {
  const targets = inputs.filter((i) => i.role === 'target')
  const refs = inputs.filter((i) => i.role !== 'target')
  if (combine || !targets.length) return [{ inputs: [...targets, ...refs], target: undefined }]
  return targets.map((item) => ({ inputs: [item, ...refs], target: item.source }))
}
const roleHints = {
  target: 'source',
  subject:
    'subject reference. Preserve identity, proportions and distinctive details across outputs',
  style: 'style reference. Match texture, lighting and rendering technique only',
  composition: 'composition reference. Use its framing, layout and depth only',
  palette: 'palette reference. Sample its colors only',
}
function options(job: PictureJob) {
  const hints = job.inputs.flatMap((i, index) => [
    'Image ' + (index + 1) + ': ' + roleHints[i.role] + '.',
    i.hint,
  ])
  return {
    prompt: [job.prompt, ...hints].filter(Boolean).join('\n'),
    model: job.model,
    size: job.size,
    quality: job.quality,
    output_format: 'png',
    ...(job.transparent && { background: 'transparent' }),
  }
}

/** A desktop action has its own explicit image grant. Only the host resolves board revisions. */
export function pictureJobs(deps: Dependencies): Handlers['artifacts.pictureJobs'] {
  const writeJobs = deps.writeJobs ?? writeFileAtomic
  function save(queue: Queue) {
    const jobs = snapshot(queue.jobs)
    const write = queue.writing.then(async () => {
      await writeJobs(join(queue.dir, 'jobs.json'), JSON.stringify(jobs))
      queue.published = jobs
    })
    queue.writing = write.catch(() => {})
    return write
  }
  const queues = new Map<string, Promise<Queue>>()
  const controllers = new Map<string, AbortController>()
  const waiting: (() => Promise<void>)[] = []
  let running = 0
  function drain() {
    while (running < 2 && waiting.length) {
      running++
      void waiting.shift()!().finally(() => {
        running--
        drain()
      })
    }
  }
  function check(q: Queue) {
    if (deps.store.account() !== q.account) throw gone()
    return deps.project(q.sessionId)
  }
  async function source(q: Queue, frame: FrameSource, target = false) {
    const found = await deps.store.get(frame.id, { version: frame.version, project: check(q) })
    deps.store.refuseDeleted(found)
    const entry = found.files.find((f) => f.path === CANVAS_FILE)
    if (found.artifact.sessionId !== q.sessionId || !entry) throw gone()
    // Undo can retain a full picture pair after the frame left this version.
    const doc = parseCanvasDoc((await deps.store.bytes(found, entry)).toString('utf8'))
    const page = doc.pages.find((p) => p.id === frame.frame)
    if (!page || (target && !frameActions(page, { session: true }).generate)) throw gone()
    const asset = pictureAsset(page)
    const file = found.files.find((f) => f.path === asset && f.hash === frame.hash)
    if (!file || !found.files.some((f) => f.path === page.file)) throw gone()
    return deps.store.bytes(found, file)
  }
  function access(q: Queue, job: PictureJob) {
    check(q)
    const grant = deps.access()
    const model = grant?.models.find((m) => m.id === job.model && m.version === job.modelVersion)
    if (
      !grant ||
      !model ||
      (!model.capabilities.edits && job.inputs.length) ||
      !imageOptions(options(job), model.capabilities)
    )
      throw invalid()
    return grant
  }
  async function prepare(q: Queue, inputs: PictureInput[], size: string) {
    const files: Buffer[] = []
    for (const input of inputs) {
      const data = await source(q, input.source, input.role === 'target')
      if (input.padded) {
        const padded = generatedImageInfo(new Uint8Array(input.padded))
        const original = generatedImageInfo(data)
        if (
          !padded ||
          !original ||
          size !== padded.width + 'x' + padded.height ||
          padded.width < original.width ||
          padded.height < original.height
        )
          throw invalid()
      }
      files.push(input.padded ? Buffer.from(input.padded) : data)
    }
    for (const input of inputs) for (const data of input.guides ?? []) files.push(Buffer.from(data))
    if (files.length > IMAGE_EDIT_COUNT) throw invalid()
    const mask = inputs[0]?.mask
    if (mask) {
      const info = generatedImageInfo(files[0]!)
      if (!info || !validEditMask(new Uint8Array(mask), info)) throw invalid()
      files.push(Buffer.from(mask))
    }
    if (
      files.length > ATTACHMENT_LIMIT ||
      files.reduce((n, f) => n + f.length, 0) > IMAGE_EDIT_BYTES
    )
      throw invalid()
    return files
  }
  async function run(q: Queue, job: PictureJob) {
    if (job.state !== 'queued') return
    const control = new AbortController()
    controllers.set(job.job, control)
    try {
      const files = await prepare(q, await layers(q, job), job.size)
      if (control.signal.aborted) return
      job.state = 'running'
      await save(q)
      const count = files.length - Number(job.masked)
      const response = await callImage(
        access(q, job),
        { sessionId: q.sessionId, project: folder(q, job) },
        {
          ...options(job),
          ...(count && { image: Array.from({ length: count }, (_, i) => i + 1) }),
          ...(job.masked && { mask: count + 1 }),
        },
        control.signal,
        async () => files,
        {
          id: job.job,
          receipt: (id) => {
            job.receipt = id
            void save(q).catch(() => {})
          },
        },
      )
      const out = response.structuredContent
      if (!out || response.isError) {
        const first = response.content[0]
        const error = first?.type === 'text' ? first.text : ''
        job.error = error
        job.state = error.includes('Do not retry automatically') ? 'uncertain' : 'failed'
      } else {
        job.state = 'done'
        if (typeof out.chargedCny === 'number') job.charged = out.chargedCny
        if (typeof out.width === 'number') job.width = out.width
        if (typeof out.height === 'number') job.height = out.height
      }
    } catch (e) {
      job.state = 'failed'
      job.error = e instanceof HostError ? e.message : gone().message
    } finally {
      controllers.delete(job.job)
      await save(q).catch(() => {
        job.error = 'Could not save the latest result status.'
        // Keep the result accessible with a warning even if its metadata could not be saved.
        q.published = q.published.map((item) => (item.job === job.job ? { ...job } : item))
      })
    }
  }
  async function start(q: Queue, input: Start, previous?: PictureJob) {
    if (q.jobs.some((j) => j.request === input.request)) return
    const groups =
      input.op === 'start'
        ? split(input.inputs, input.combine)
        : [{ inputs: await layers(q, previous!), target: previous!.target }]
    const jobs: PictureJob[] = []
    try {
      for (const { inputs, target } of groups) {
        const group = previous?.group ?? newId()
        const offset = q.jobs.filter((j) => j.group === group).length
        await prepare(q, inputs, input.size)
        for (let i = 0; i < input.count; i++) {
          const job: PictureJob = {
            job: newId(),
            request: input.request,
            group,
            slot: offset + i,
            started: Date.now(),
            state: 'queued',
            target,
            model: input.model,
            modelVersion: input.modelVersion,
            quality: input.quality,
            ...(input.transparent && { transparent: true }),
            size: input.size,
            count: input.count,
            prompt: input.prompt,
            masked: !!inputs[0]?.mask,
            padded: !!inputs[0]?.padded,
            inputs: inputs.map(({ role, source, hint, guides }) => ({
              role,
              source,
              hint,
              guides: guides?.length ?? 0,
            })),
          }
          access(q, job)
          jobs.push(job)
          await saveLayers(folder(q, job), inputs)
        }
      }
      check(q)
      await deps.keep(q.sessionId)
      check(q)
      q.jobs.push(...jobs)
      await save(q)
    } catch (e) {
      q.jobs = q.jobs.filter((j) => j.request !== input.request)
      await Promise.allSettled(
        jobs.map((job) => rm(folder(q, job), { recursive: true, force: true })),
      )
      throw e
    }
    for (const job of jobs) waiting.push(() => run(q, job))
    drain()
  }
  return async (input, { device }): Promise<PictureStatus> => {
    if (device) throw new HostError('forbidden', 'Desktop only')
    if (input.op === 'catalog') return { jobs: [], models: deps.access()?.models ?? [] }
    const { sessionId } = input
    deps.project(sessionId)
    const account = deps.store.account()
    const scope = createHash('sha256').update(JSON.stringify(account)).digest('hex')
    const dir = join(deps.root, 'generated-images', sessionId, scope)
    let queue = queues.get(dir)
    if (!queue) {
      queue = load(dir, sessionId, account).catch((error) => {
        queues.delete(dir)
        throw error
      })
      queues.set(dir, queue)
    }
    const q = await queue
    check(q)
    const job = 'job' in input ? q.jobs.find((j) => j.job === input.job) : undefined
    if ('job' in input && !job) throw gone()
    if (input.op === 'start' || input.op === 'repeat') {
      // Serialize admission, including duplicate ids and slot allocation for simultaneous repeats.
      const submit = q.submitting.then(() => start(q, input, job))
      q.submitting = submit.catch(() => {})
      await submit
    } else if (job) {
      if (input.op === 'stop' && pendingPicture(job)) {
        controllers.get(job.job)?.abort()
        if (job.state === 'queued') job.state = 'stopped'
        await save(q)
      } else if (input.op === 'link') {
        if (job.state !== 'done') throw gone()
        await source(q, input.source)
        job.linked = input.source
        await save(q)
      } else if (input.op === 'receipt' && job.receipt) {
        const receipts = await deps.receipts(sessionId, job.started - 60000, Date.now())
        const row = receipts?.calls.find((c) => c.id === job.receipt && c.model === job.model)
        if (row && row.state !== 'uncertain' && row.state !== 'reserved') {
          job.charged = row.chargedMicroCny / MICRO_CNY_PER_YUAN
          if (job.state === 'uncertain' && row.state !== 'settled') job.state = 'failed'
          await save(q)
        }
      } else if (input.op === 'read') {
        const data =
          input.part === 'image'
            ? (await result(q, job)).data
            : await readFile(join(folder(q, job), input.part))
        check(q)
        return { jobs: [], models: [], data: Uint8Array.from(data).buffer }
      }
    }
    check(q)
    return { jobs: q.published, models: deps.access()?.models ?? [] }
  }
}
