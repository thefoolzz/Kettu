import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, realpath, rename, rm } from 'node:fs/promises'
import { dirname, join, isAbsolute, resolve } from 'node:path'
import { app, dialog, type BrowserWindow } from 'electron'
import { attachResource, builtInAudio, versionNumber, videoId, videoSources } from './sources'
import { startVideoWorker, videoBundle } from './render'
import { mediaUrl, type MediaType } from '@shared/media'
import { mediaToken } from '@shared/media-signatures'
import { sourceFrames, sourceLength } from '@shared/video/timing'
import { isSound, VIDEO_KEY } from '@shared/video'
import { openingVisual } from '@shared/video/scenes'
import { publicItem, type ResolvedMedia } from '@shared/video-library'
import {
  isPreviewTarget,
  type VideoInvokes,
  type VideoJob,
  type VideoSource,
} from '@shared/video-api'
import type { AgentHost } from '../agent-host'
import type { MediaGrants } from '../media'
import type { RenderTask } from './worker'
import { t } from '../i18n'
import { analyze, derivedFile } from './preview'

type Register = <K extends keyof VideoInvokes>(
  channel: K,
  arity: number,
  handler: (
    caller: { window: BrowserWindow | null },
    ...args: unknown[]
  ) => Promise<VideoInvokes[K]['result']>,
) => void

export function registerVideoIpc(
  handle: Register,
  host: Pick<AgentHost, 'artifactContent' | 'videoResources'>,
  grants: MediaGrants,
  dataPath: string,
) {
  const jobs = new Map<string, { state: VideoJob; cancel: () => void }>()
  const { lookup, documentAt, resolveAsset, project } = videoSources(host, dataPath)
  function url(file: string, mimeType: MediaType, name: string) {
    const token = mediaToken(randomBytes(16))
    grants.add({ token, path: file, mimeType, sessionId: null })
    return mediaUrl(token, name, Date.now())
  }
  function source(media: ResolvedMedia): VideoSource {
    return { ...publicItem(media), url: url(media.file, media.mime, media.name) }
  }
  function chooseMedia(window: BrowserWindow, multiple: boolean) {
    return dialog.showOpenDialog(window, {
      properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [
        {
          name: t('video.media'),
          extensions: [
            'mp4',
            'm4v',
            'mov',
            'webm',
            'mkv',
            'jpg',
            'jpeg',
            'png',
            'gif',
            'webp',
            'avif',
            'wav',
            'mp3',
            'm4a',
            'aac',
            'ogg',
            'flac',
          ],
        },
      ],
    })
  }
  handle('video:catalog', 1, async (_, refresh) => host.videoResources.catalog(refresh))
  handle('video:resource', 2, async (_, ref, slot) => {
    const item = await host.videoResources.file(ref, slot)
    return url(item.file, item.mime, item.name)
  })
  handle('video:attach', 2, async (_, raw, ref) =>
    source(await attachResource(host, dataPath, raw, ref)),
  )
  handle('video:usage', 2, async (_, ref, event) => host.videoResources.usage(ref, event))
  handle('video:relink', 2, async ({ window }, raw, key) => {
    if (!window || typeof key !== 'string' || !VIDEO_KEY.test(key))
      throw new Error('Invalid media request')
    const { id, library } = await lookup(raw)
    const picked = await chooseMedia(window, false)
    if (picked.canceled || !picked.filePaths.length) return null
    const { library: current } = await lookup(id)
    if (current.root !== library.root) throw new Error('Account changed')
    return source(await library.relink(id, key, picked.filePaths[0]))
  })
  handle('video:pick', 1, async ({ window }, raw) => {
    if (!window) throw new Error('Missing window')
    const { id, library } = await lookup(raw)
    const picked = await chooseMedia(window, true)
    if (picked.canceled) return []
    const items: VideoSource[] = []
    for (const file of picked.filePaths) items.push(source(await library.importFile(id, file)))
    return items
  })
  handle('video:drop', 2, async ({ window }, raw, files) => {
    if (
      !window ||
      !Array.isArray(files) ||
      !files.length ||
      files.length > 100 ||
      !files.every(
        (x) =>
          typeof x === 'string' &&
          x.length <= 32768 &&
          isAbsolute(x) &&
          !x.includes('\0') &&
          /\.(mp4|m4v|mov|webm|mkv|jpe?g|png|gif|webp|avif|wav|mp3|m4a|aac|ogg|flac)$/i.test(x),
      )
    )
      throw new Error('Invalid media drop')
    const { id, library } = await lookup(raw)
    const items: VideoSource[] = []
    for (const file of files)
      items.push(source(await library.importFile(id, await realpath(resolve(file)))))
    return items
  })
  // Browsing thumbnails never grants the project an original or starts a proxy encoder.
  async function posterUrl(original: string) {
    const poster = await derivedFile(original, '.jpg')
    return poster ? url(poster.file, poster.mime, 'cover.jpg') : null
  }
  handle('video:poster', 2, async (_, raw, key) => {
    if (typeof key !== 'string' || !VIDEO_KEY.test(key)) throw new Error('Invalid media key')
    const { library } = await lookup(raw)
    return posterUrl(library.managedFile(key))
  })
  handle('video:cover', 2, async (_, raw, v) => {
    const found = await documentAt(raw, versionNumber(v))
    const { id, library, doc } = found
    const visual = openingVisual(doc)
    // The viewer can composite a scene and its embedded footage at the settled frame.
    if (!visual?.asset) return null
    const asset = doc.assets.find((a) => a.id === visual.asset)
    if (!asset) return null
    const source = await resolveAsset(found, asset).catch(() => null)
    if (!source) return null
    if (source.managed) return posterUrl(source.file)
    if (source.kind === 'image') return url(source.file, source.mime, asset.name)
    const cover = await analyze({ ...source, coverAt: (visual.trim ?? 0) / doc.fps })
    if ((await lookup(id)).library.root !== library.root) return null
    return cover?.stills?.[0] ?? null
  })
  async function previewSource(raw: unknown, target: unknown) {
    if (typeof target === 'string' && VIDEO_KEY.test(target)) {
      const { id, library } = await lookup(raw)
      return { id, library, file: { ...(await library.resolve(id, target)), managed: true } }
    }
    if (!isPreviewTarget(target)) throw new Error('Invalid video preview')
    const found = await documentAt(raw, versionNumber(target.version))
    const asset = found.doc.assets.find((item) => item.id === target.asset)
    if (!asset) throw new Error('Missing video asset')
    return { id: found.id, library: found.library, file: await resolveAsset(found, asset) }
  }
  handle('video:preview', 2, async (_, raw, target) => {
    const { id, library, file } = await previewSource(raw, target)
    if (isPreviewTarget(target) && target.proxy) {
      if (file.kind !== 'video') throw new Error('Proxy requires a video')
      // Embedded files are immutable. Only store derived media in the account's library.
      const base = file.managed
        ? file.file
        : join(library.root, createHash('sha256').update(file.file).digest('hex') + '.preview')
      if (!file.managed) await mkdir(library.root, { recursive: true, mode: 0o700 })
      const result = await analyze({ ...file, proxyRequest: { base, action: target.proxy } })
      if (!result || (await lookup(id)).library.root !== library.root)
        throw new Error('Proxy unavailable')
      if (target.proxy === 'clear') return { peaks: [] }
      const proxy = await derivedFile(base, target.proxy === 'quarter' ? '.quarter.mp4' : '.mp4')
      if (!proxy) throw new Error('Invalid proxy')
      return { peaks: [], proxy: url(proxy.file, proxy.mime, 'proxy.mp4') }
    }
    const preview = await analyze(file)
    if (!preview) return { peaks: [] }
    const { library: current } = await lookup(id)
    if (current.root !== library.root) throw new Error('Account changed')
    const poster = file.managed && preview.poster ? await posterUrl(file.file) : preview.stills?.[0]
    return {
      peaks: preview.peaks,
      stills: preview.stills,
      ...(poster ? { poster } : {}),
      ...(file.kind === 'video' && file.size > 20 * 1024 * 1024 && { suggestProxy: true }),
    }
  })
  handle('video:library', 1, async (_, raw) => (await lookup(raw)).library.list())
  handle('video:levels', 3, async (_, raw, version, clip) => {
    if (typeof clip !== 'string' || clip.length > 80) throw new Error('Invalid clip')
    const found = await documentAt(raw, versionNumber(version))
    const { doc } = found
    const c = doc.clips.find((item) => item.id === clip && isSound(item.track))
    if (!c) throw new Error('Missing audio clip')
    const asset = doc.assets.find((a) => a.id === c.asset)
    const file = c.sound
      ? { ...(await builtInAudio(c.sound)), kind: 'audio' as const, managed: false }
      : asset
        ? await resolveAsset(found, asset)
        : null
    const frames = sourceLength(doc, c)
    if (!file || !frames) return null
    const offset = (c.trim ?? 0) % frames
    const length = sourceFrames(c)
    const measure =
      offset + length > frames
        ? { start: 0, duration: frames / doc.fps }
        : { start: offset / doc.fps, duration: length / doc.fps }
    const result = await analyze({ ...file, measure })
    if ((await lookup(found.id)).library.root !== found.library.root)
      throw new Error('Account changed')
    return result?.levels ?? null
  })
  handle('video:sound', 1, async (_, raw) => {
    const item = await builtInAudio(raw)
    return url(item.file, item.mime, item.id + '.ogg')
  })
  handle('video:reuse', 2, async (_, raw, key) => {
    if (typeof key !== 'string' || !VIDEO_KEY.test(key)) throw new Error('Invalid video media key')
    const { id, library } = await lookup(raw)
    return source(await library.reuse(id, key))
  })
  handle('video:sources', 2, async (_, raw, v) => {
    const { media } = await project(raw, versionNumber(v))
    return Object.fromEntries(
      media.map((item) => [item.id, url(item.file, item.mime as MediaType, item.id)]),
    )
  })
  handle('video:job', 2, async (_, raw, cancel) => {
    if (typeof cancel !== 'boolean') throw new Error('Invalid cancellation')
    const id = videoId(raw)
    const job = jobs.get(id)
    if (!job) return null
    await lookup(raw)
    if (cancel) job.cancel()
    return job.state
  })
  handle('video:render', 3, async ({ window }, raw, v, options) => {
    if (!window) throw new Error('Invalid video export')
    const version = versionNumber(v)
    const { id, doc, media, title, settings } = await project(raw, version, { export: options })
    if (!settings) throw new Error('Invalid video export')
    const { format } = settings
    const suffix = '.' + format
    if (jobs.get(id)?.state.status === 'running') return jobs.get(id)!.state
    const selected = await dialog.showSaveDialog(window, {
      defaultPath:
        title.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 80) +
        (format === 'png' ? '-' + settings.frame : '') +
        suffix,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    const dest = selected.filePath
    if (selected.canceled || !dest) return null
    if (!dest.toLowerCase().endsWith(suffix)) throw new Error(t('video.extension', { suffix }))
    await lookup(id, version)
    if (jobs.get(id)?.state.status === 'running') return jobs.get(id)!.state
    const output = join(dirname(dest), '.' + randomUUID() + suffix)
    const state: VideoJob = { version, status: 'running', progress: 0 }
    const worker = startVideoWorker()
    const task: RenderTask = {
      project: doc,
      media,
      bundle: videoBundle(),
      output,
      settings,
    }
    let startedAt = 0
    let settled = false
    let cancelling = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => cancel()
    const finish = async (done: boolean, reason?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      app.off('before-quit', stop)
      worker.kill()
      try {
        if (!done || cancelling) throw new Error()
        await rename(output, dest)
        state.progress = 100
        state.status = 'done'
      } catch {
        await rm(output, { force: true }).catch(() => {})
        state.status = cancelling ? 'cancelled' : 'failed'
        if (!cancelling) state.message = t(reason === 'browser' ? 'video.browser' : 'video.failed')
      }
    }
    const cancel = () => {
      if (cancelling || settled) return
      cancelling = true
      worker.postMessage('cancel')
      timer = setTimeout(() => void finish(false), 5000)
    }
    jobs.set(id, { state, cancel })
    app.once('before-quit', stop)
    worker.on('message', (message) => {
      if (message.done || message.error) void finish(Boolean(message.done), message.error)
      else if (
        Number.isInteger(message.progress) &&
        message.progress > state.progress &&
        message.progress < 100
      ) {
        state.progress = message.progress
        const now = Date.now()
        if (!startedAt) startedAt = now
        if (now - startedAt > 1500 && state.progress >= 3) {
          state.remainingSeconds = Math.ceil(
            ((now - startedAt) * (100 - state.progress)) / state.progress / 1000,
          )
        }
      }
    })
    worker.on('exit', () => void finish(false))
    worker.postMessage(task)
    return state
  })
}
