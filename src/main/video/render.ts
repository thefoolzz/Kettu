import { join } from 'node:path'
import { app, utilityProcess } from 'electron'
import { validImages, FRAME_TIMEOUT_MS, type VideoFrameResult } from '@shared/video/frames'
import type { HostToMain, MainToHost } from '@shared/host-control'
import type { AgentHost } from '../agent-host'
import { videoSources, versionNumber } from './sources'
import type { RenderTask } from './worker'

export function startVideoWorker() {
  return utilityProcess.fork(join(app.getAppPath(), 'out/main/video-worker.js'), [], {
    serviceName: 'Kettu Video',
  })
}
export function videoBundle() {
  const base = app.isPackaged ? join(process.resourcesPath, 'app.asar.unpacked') : app.getAppPath()
  return join(base, 'out/video')
}

type FrameMessage = Extract<HostToMain, { type: 'host:video-frames' | 'host:video-frames-cancel' }>

export class VideoFrameJobs {
  private job?: { id: string; controller: AbortController }

  cancel() {
    this.job?.controller.abort()
  }

  async receive(
    host: Pick<AgentHost, 'artifactContent'>,
    message: FrameMessage,
    send: (answer: MainToHost) => void,
  ) {
    const { requestId } = message
    if (typeof requestId !== 'string' || !requestId || requestId.length > 80) return
    if (message.type === 'host:video-frames-cancel') {
      if (this.job?.id === requestId) this.cancel()
      return
    }
    const reply = (result: VideoFrameResult) =>
      send({ type: 'host:video-frames-result', requestId, result })
    if (this.job) return reply({ error: 'busy' })
    const controller = new AbortController()
    this.job = { id: requestId, controller }
    const timer = setTimeout(() => controller.abort(), FRAME_TIMEOUT_MS)
    try {
      const { request } = message
      const { project } = videoSources(host, app.getPath('userData'))
      const { doc, media } = await project(
        request.id,
        versionNumber(request.version),
        request,
        controller.signal,
      )
      controller.signal.throwIfAborted()
      const result = await renderFrames(
        {
          project: doc,
          media,
          frames: request.frames,
          bundle: videoBundle(),
        },
        controller.signal,
      )
      if (!controller.signal.aborted) reply(result)
    } catch {
      if (!controller.signal.aborted) reply({ error: 'failed' })
    } finally {
      clearTimeout(timer)
      this.job = undefined
    }
  }
}

function renderFrames(task: RenderTask & { frames: number[] }, signal: AbortSignal) {
  return new Promise<VideoFrameResult>((resolve) => {
    const worker = startVideoWorker()
    let timer: ReturnType<typeof setTimeout> | undefined
    let done = false
    const finish = (result: VideoFrameResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      worker.kill()
      resolve(result)
    }
    const cancel = () => {
      worker.postMessage('cancel')
      timer = setTimeout(() => finish({ error: 'cancelled' }), 5000)
    }
    signal.addEventListener('abort', cancel, { once: true })
    worker.on('exit', () => finish({ error: 'failed' }))
    worker.on('message', (message) => {
      if (validImages(message?.images, task.frames.length)) finish({ images: message.images })
      else finish({ error: message?.error === 'browser' ? 'browser' : 'failed' })
    })
    worker.postMessage(task)
  })
}
