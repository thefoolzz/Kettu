import { readFile, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { findSound, soundKey } from '@shared/video/audio-catalog'
import { ARTIFACT_ID } from '@shared/artifacts'
import { parseVideo, isSound, videoLength, type VideoAsset } from '@shared/video'
import { VideoLibrary, videoFileType } from '@shared/video-library'
import { validFrames, type VideoFrameRequest } from '@shared/video/frames'
import { activeTransitions, transitionSources } from '@shared/video/transitions'
import type { AgentHost } from '../agent-host'
import type { RenderTask } from './worker'
import { t } from '../i18n'
import type { PreviewInput } from './preview'

export function videoId(id: unknown): string {
  if (typeof id !== 'string' || !ARTIFACT_ID.test(id)) throw new Error('Invalid video id')
  return id
}
export async function builtInAudio(raw: unknown) {
  const sound = findSound(raw)
  if (!sound) throw new Error('Unknown audio resource')
  const dir = app.isPackaged ? process.resourcesPath : join(app.getAppPath(), 'resources')
  const file = await realpath(join(dir, 'video-audio', sound.id + '.ogg'))
  return { id: soundKey(sound.id), file, mime: 'audio/ogg' as const, size: (await stat(file)).size }
}
export function versionNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new Error('Invalid video version')
  return value
}

export function videoSources(host: Pick<AgentHost, 'artifactContent'>, dataPath: string) {
  async function lookup(raw: unknown, version: number | null = null) {
    const id = videoId(raw)
    const content = await host.artifactContent(id, version)
    if (
      content.kind !== 'found' ||
      content.type?.name !== 'video' ||
      (version !== null && content.version !== version)
    )
      throw new Error('Video not found')
    return { id, content, library: new VideoLibrary(dataPath, content.ownerAccountId ?? null) }
  }
  async function documentAt(raw: unknown, version: number) {
    const { id, content, library } = await lookup(raw, version)
    const entry = content.files.find((f) => f.path === 'video.json')
    if (!entry || entry.size > 5 * 1024 * 1024) throw new Error('Invalid video')
    const doc = parseVideo(await readFile(entry.file, 'utf8'))
    return { id, content, library, doc }
  }
  async function resolveAsset(
    { id, content, library, doc }: Awaited<ReturnType<typeof documentAt>>,
    asset: VideoAsset,
  ): Promise<PreviewInput> {
    const embedded = content.files.find((f) => f.path === asset.path)
    const item = asset.key
      ? await library.resolve(id, asset.key)
      : embedded
        ? {
            file: await realpath(embedded.file),
            ...(await videoFileType(embedded.file, embedded.path)),
          }
        : null
    if (!item || item.kind !== asset.kind) throw new Error('Invalid source')
    return {
      file: item.file,
      mime: item.mime,
      size: item.size,
      kind: item.kind,
      managed: !!asset.key,
      seconds: asset.frames ? asset.frames / doc.fps : undefined,
    }
  }
  async function project(
    raw: unknown,
    version: number,
    mode: 'preview' | 'export' | VideoFrameRequest = 'preview',
    signal?: AbortSignal,
  ) {
    const found = await documentAt(raw, version)
    const { id, content, doc } = found
    const request = typeof mode === 'object' ? mode : null
    if (
      request &&
      ((content.ownerAccountId ?? null) !== request.ownerAccountId ||
        !validFrames(request.frames, videoLength(doc)))
    )
      throw new Error('Invalid video inspection')
    const media: RenderTask['media'] = []
    const needed = new Set(
      doc.clips
        .filter(
          (c) =>
            !doc.hidden?.includes(c.track) &&
            (!request ||
              (!isSound(c.track) &&
                request.frames.some((f) => f >= c.start && f < c.start + c.duration))),
        )
        .map((c) => c.asset),
    )
    if (request) {
      const transitions = transitionSources(doc)
      for (const frame of request.frames) {
        for (const { transition } of activeTransitions(transitions, doc.clips, frame))
          needed.add(transition.previous.asset)
      }
    }
    for (const a of doc.assets) {
      signal?.throwIfAborted()
      if (mode !== 'preview' && !needed.has(a.id)) continue
      try {
        const item = await resolveAsset(found, a)
        media.push({ id: a.id, file: item.file, mime: item.mime, size: item.size })
      } catch {
        if (mode !== 'preview') throw new Error(t('video.missing', { name: a.name }))
      }
    }
    if (mode === 'export') {
      const sounds = new Set(
        doc.clips.filter((c) => c.sound && !doc.hidden?.includes(c.track)).map((c) => c.sound),
      )
      for (const sound of sounds) media.push(await builtInAudio(sound))
    }
    return { id, doc, media, title: content.title }
  }
  return { lookup, documentAt, resolveAsset, project }
}
