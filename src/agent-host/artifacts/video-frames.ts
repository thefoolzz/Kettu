import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { ARTIFACT_ID } from '@shared/artifacts'
import { parseVideo, videoLength, videoTime } from '@shared/video'
import { videoIssues } from '@shared/video/diagnostics'
import { activeTransitions, transitionSources } from '@shared/video/transitions'
import { end } from '@shared/video/timing'
import {
  MAX_INSPECTION_FRAMES,
  validFrames,
  validImages,
  type VideoFrameRequest,
  type VideoFrameResult,
} from '@shared/video/frames'
import type { ArtifactToolsDeps, Caller } from './tools'

export type InspectFrames = (
  request: VideoFrameRequest,
  signal?: AbortSignal,
) => Promise<VideoFrameResult>
export const INSPECT_FRAMES: Tool = {
  name: 'inspect_video_frames',
  title: 'Inspect video frames',
  description:
    'Return actual composited images and active clip ids from a saved video. Read video.json for its version and duration. Request 1-4 distinct zero-based frame numbers in viewing order. Use this to check cuts, captions, layout and motion.',
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', pattern: ARTIFACT_ID.source },
      version: { type: 'integer', minimum: 1 },
      frames: {
        type: 'array',
        items: { type: 'integer', minimum: 0 },
        minItems: 1,
        maxItems: MAX_INSPECTION_FRAMES,
        uniqueItems: true,
      },
    },
    required: ['id', 'version', 'frames'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
}
const reasons = {
  busy: 'Another inspection is running. Retry shortly.',
  cancelled: 'Frame inspection cancelled.',
  timeout: 'Frame inspection timed out. Retry with fewer frames.',
  browser: 'Local rendering requires an installed Chromium browser.',
  failed: 'Could not render the requested frames. Check the saved media and local renderer.',
}

export async function inspectVideoFrames(
  deps: ArtifactToolsDeps,
  caller: Caller,
  input: Record<string, unknown>,
  invalid: (message: string) => Error,
  signal?: AbortSignal,
): Promise<CallToolResult> {
  const { store, videoFrames } = deps
  const { id, version, frames } = input
  const turn = deps.runningTurn(caller.sessionId)
  if (!turn || caller.external || !videoFrames)
    throw invalid('Frame inspection requires a live desktop conversation.')
  if (
    typeof id !== 'string' ||
    !ARTIFACT_ID.test(id) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !validFrames(frames, 5184000)
  )
    throw invalid('Give a saved video id, version and 1-4 distinct integer frames.')
  const account = store.account()
  const check = () => {
    if (
      signal?.aborted ||
      account !== store.account() ||
      turn !== deps.runningTurn(caller.sessionId)
    )
      throw invalid('The conversation changed or the request was cancelled.')
  }
  check()
  const found = await store.get(id, { project: caller.project, version })
  const file = found.files.find((f) => f.path === 'video.json')
  if (found.type?.name !== 'video' || !file || found.version.version !== version)
    throw invalid('Expected a saved video version.')
  const project = parseVideo((await store.bytes(found, file)).toString('utf8'))
  const duration = videoLength(project)
  if (!duration || !validFrames(frames, duration))
    throw invalid('Frame outside video duration (' + duration + ' frames).')
  const { ownerAccountId } = found.artifact
  check()
  const response = await videoFrames({ id, version, ownerAccountId, frames }, signal)
  check()
  if ('error' in response) throw invalid(reasons[response.error])
  if (!validImages(response.images, frames.length)) throw invalid(reasons.failed)
  const current = await store.get(id, { project: caller.project, version })
  check()
  if (current.artifact.ownerAccountId !== ownerAccountId) throw invalid('The video owner changed.')
  const sources = transitionSources(project)
  const info = frames.map((frame) => {
    const active = project.clips.filter(
      (c) => !project.hidden?.includes(c.track) && c.start <= frame && frame < end(c),
    )
    const transitions = activeTransitions(sources, active, frame).map(({ clip, transition }) => ({
      from: transition.previous.id,
      to: clip.id,
      kind: transition.kind,
      direction: transition.direction,
      ease: transition.ease,
      intensity: transition.intensity,
      heldFrame: end(transition.previous) - 1,
      duration: transition.duration,
    }))
    return {
      frame,
      ...(transitions.length ? { transitions: transitions.slice(0, 100) } : {}),
      time: videoTime(frame, project.fps),
      clips: active.slice(0, 100).map((c) => c.id),
      shots: [...new Set(active.flatMap((c) => (c.shot ? [c.shot] : [])))].slice(0, 100),
      ...(active.length > 100 ? { more: active.length - 100 } : {}),
    }
  })
  const metadata = {
    id,
    version,
    head: current.artifact.head,
    duration,
    fps: project.fps,
    ratio: project.ratio,
    issues: videoIssues(project),
    ...(current.artifact.head === version && store.edits.has(id) ? { unsaved_edits: true } : {}),
  }
  const content: CallToolResult['content'] = [{ type: 'text', text: JSON.stringify(metadata) }]
  for (const [index, item] of info.entries()) {
    content.push(
      { type: 'text', text: JSON.stringify(item) },
      {
        type: 'image',
        mimeType: 'image/jpeg',
        data: response.images[index],
      },
    )
  }
  return { content, structuredContent: { ...metadata, frames: info } }
}
