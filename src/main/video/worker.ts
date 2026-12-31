import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import {
  makeCancelSignal,
  openBrowser,
  renderFrames,
  renderMedia,
  RenderInternals,
  selectComposition,
} from '@remotion/renderer'
import { parseRange } from '@shared/media'
import { videoLength, type VideoProject } from '@shared/video'
import { validFrames, MAX_FRAME_BASE64 } from '@shared/video/frames'

export type RenderTask = {
  project: VideoProject
  media: { id: string; file: string; mime: string; size: number }[]
  bundle: string
} & ({ output: string; quality: 'high' | 'standard' } | { frames: number[] })

async function browser() {
  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : process.platform === 'win32'
        ? [
            process.env.PROGRAMFILES,
            process.env['PROGRAMFILES(X86)'],
            process.env.LOCALAPPDATA,
          ].flatMap((root) =>
            root
              ? [
                  join(root, 'Google/Chrome/Application/chrome.exe'),
                  join(root, 'Microsoft/Edge/Application/msedge.exe'),
                ]
              : [],
          )
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/opt/google/chrome/chrome',
          ]
  for (const path of candidates)
    if (
      await access(path).then(
        () => true,
        () => false,
      )
    )
      return path
  throw new Error('browser')
}

// Chromium and the compositor get unpredictable, job-scoped URLs. No URL maps to a directory.
async function render(task: RenderTask) {
  const browserExecutable = await browser()
  const routes = new Map(task.media.map((m) => ['/' + randomBytes(24).toString('hex'), m]))
  const server = createServer((req, res) => {
    const source = routes.get(req.url ?? '')
    if (!source || !['HEAD', 'GET'].includes(req.method ?? '')) {
      res.writeHead(404).end()
      return
    }
    void (async () => {
      const { file, size, mime } = source
      if ((await realpath(file)) !== file || (await stat(file)).size !== size)
        throw new Error('Missing media')
      const range = parseRange(req.headers.range ?? null, size)
      if (range === 'unsatisfiable') {
        res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
        return
      }
      const { start, end } = range ?? { start: 0, end: size - 1 }
      res.writeHead(range ? 206 : 200, {
        'Content-Type': mime,
        'Content-Length': end - start + 1,
        'Access-Control-Allow-Origin': '*',
        'Accept-Ranges': 'bytes',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      await pipeline(createReadStream(file, { start, end }), res)
    })().catch(() => res.destroy())
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  let instance: Awaited<ReturnType<typeof openBrowser>> | undefined
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Media server unavailable')
    const sources = Object.fromEntries(
      [...routes].map(([route, source]) => [source.id, `http://127.0.0.1:${address.port}${route}`]),
    )
    const inputProps = { project: task.project, sources }
    instance = await openBrowser('chrome', { browserExecutable })
    const ffmpeg = RenderInternals.getExecutablePath({
      type: 'ffmpeg',
      binariesDirectory: null,
      indent: false,
      logLevel: 'error',
    })
    const options = {
      inputProps,
      serveUrl: task.bundle,
      browserExecutable,
      puppeteerInstance: instance,
      cancelSignal,
      binariesDirectory: dirname(ffmpeg.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1')),
    }
    const composition = await selectComposition({ ...options, id: 'KettuVideo' })
    const rendering = {
      ...options,
      composition,
      concurrency: 2,
      offthreadVideoThreads: 2,
      offthreadVideoCacheSizeInBytes: 256 * 1024 * 1024,
    }
    if ('frames' in task) {
      if (!validFrames(task.frames, videoLength(task.project))) throw new Error('Invalid frames')
      const images = new Map<number, string>()
      const result = await renderFrames({
        ...rendering,
        frames: [...task.frames].sort((a, b) => a - b),
        scale: 0.5,
        imageFormat: 'jpeg',
        jpegQuality: 88,
        outputDir: null,
        muted: true,
        onStart: () => {},
        onFrameUpdate: () => {},
        onFrameBuffer: (buffer, frame) => {
          const image = buffer.toString('base64')
          if (image.length > MAX_FRAME_BASE64) throw new Error('Frame too large')
          images.set(frame, image)
        },
      })
      result.cleanup()
      return task.frames.map((frame) => images.get(frame))
    }
    let percent = 0
    await renderMedia({
      ...rendering,
      codec: 'h264',
      outputLocation: task.output,
      crf: task.quality === 'high' ? 16 : 21,
      onProgress: ({ progress }) => {
        const next = Math.min(99, Math.floor(progress * 100))
        if (next > percent) {
          percent = next
          port.postMessage({ progress: percent })
        }
      },
    })
  } finally {
    server.close()
    server.closeAllConnections()
    await instance?.close({ silent: true })
  }
}

const port = process.parentPort
const { cancel, cancelSignal } = makeCancelSignal()
let started = false
port.on('message', ({ data }) => {
  if (data === 'cancel') {
    cancel()
    return
  }
  if (started) return
  started = true
  void render(data).then(
    (images) => port.postMessage(images ? { images } : { done: true }),
    (error) => {
      port.postMessage({
        error: error instanceof Error && error.message === 'browser' ? 'browser' : 'failed',
      })
    },
  )
})
