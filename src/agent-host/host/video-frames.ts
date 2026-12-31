import { randomUUID } from 'node:crypto'
import type { HostToMain } from '@shared/host-control'
import { FRAME_TIMEOUT_MS, type VideoFrameResult } from '@shared/video/frames'
import type { InspectFrames } from '../artifacts/video-frames'

/** A control-channel reply can outlive a cancelled tool or an account change. */
export class VideoFrameRequests {
  private readonly pending = new Map<string, (result: VideoFrameResult) => void>()
  constructor(private readonly send: (message: HostToMain) => void) {}

  readonly render: InspectFrames = (request, signal) => {
    if (signal?.aborted) return Promise.resolve({ error: 'cancelled' })
    if (this.pending.size) return Promise.resolve({ error: 'busy' })
    const requestId = randomUUID()
    return new Promise((resolve) => {
      const cancel = () => this.cancel(requestId, 'cancelled')
      const timer = setTimeout(() => this.cancel(requestId, 'timeout'), FRAME_TIMEOUT_MS)
      this.pending.set(requestId, (result) => {
        this.pending.delete(requestId)
        clearTimeout(timer)
        signal?.removeEventListener('abort', cancel)
        resolve(result)
      })
      signal?.addEventListener('abort', cancel, { once: true })
      this.send({ type: 'host:video-frames', requestId, request })
    })
  }

  finish(requestId: string, result: VideoFrameResult) {
    this.pending.get(requestId)?.(result)
  }

  private cancel(requestId: string, error: 'cancelled' | 'timeout') {
    this.finish(requestId, { error })
    this.send({ type: 'host:video-frames-cancel', requestId })
  }

  abortAll() {
    for (const id of this.pending.keys()) this.cancel(id, 'cancelled')
  }
}
