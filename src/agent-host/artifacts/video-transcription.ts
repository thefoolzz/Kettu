import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import type { EnvironmentService } from '../shell-env'
import { parseVideo, type VideoClip } from '@shared/video'
import { VideoLibrary } from '@shared/video-library'
import { sourceFrames } from '@shared/video/timing'
import { invalidParams } from '../errors'
import type { ArtifactStore } from './store'
import { callSpeech } from './speech-tools'

export async function extractSpeech(
  file: string,
  folder: string,
  clip: VideoClip,
  fps: number,
  signal: AbortSignal,
  environment: Pick<EnvironmentService, 'ready' | 'agentEnv'>,
) {
  await environment.ready()
  signal.throwIfAborted()
  const env = environment.agentEnv() as NodeJS.ProcessEnv
  const { RenderInternals } = await import('@remotion/renderer')
  const binary = RenderInternals.getExecutablePath({
    type: 'ffmpeg',
    binariesDirectory: null,
    indent: false,
    logLevel: 'error',
  }).replace(/app\.asar([/\\])/, 'app.asar.unpacked$1')
  const cwd = dirname(binary)
  const name = 'voice.wav'
  await new Promise<void>((resolve, reject) =>
    execFile(
      binary,
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-threads',
        '1',
        '-protocol_whitelist',
        'file',
        '-format_whitelist',
        'wav,ogg,mp3,flac,aac,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm',
        '-ss',
        String((clip.trim ?? 0) / fps),
        '-i',
        file,
        '-t',
        String(sourceFrames(clip) / fps),
        '-vn',
        '-map',
        '0:a:0',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-f',
        'wav',
        join(folder, name),
      ],
      {
        cwd,
        signal,
        windowsHide: true,
        timeout: 60000,
        env: process.platform === 'darwin' ? { ...env, DYLD_LIBRARY_PATH: cwd } : env,
      },
      (error) => (error ? reject(error) : resolve()),
    ),
  )
  return name
}

export async function transcribeVideo(
  deps: {
    store: ArtifactStore
    root: string
    env: Pick<EnvironmentService, 'ready' | 'agentEnv'>
    speech: () => Parameters<typeof callSpeech>[0]
  },
  input: { id: string; version: number; clip: string },
  signal: AbortSignal,
) {
  const { store } = deps
  const account = store.account()
  const found = await store.get(input.id)
  const entry = found.files.find((f) => f.path === 'video.json')
  if (
    !entry ||
    found.type?.name !== 'video' ||
    found.artifact.head !== input.version ||
    found.artifact.deletedAt !== null
  )
    throw invalidParams('The video changed')
  const project = parseVideo((await store.bytes(found, entry)).toString('utf8'))
  const target = project.clips.find((c) => c.id === input.clip)
  const asset = project.assets.find((a) => a.id === target?.asset)
  if (
    !target ||
    !asset ||
    asset.kind === 'image' ||
    target.loop ||
    sourceFrames(target) > 120 * project.fps ||
    project.locked.includes('subtitle') ||
    (target.shot && project.lockedShots?.includes(target.shot)) ||
    !deps.speech()?.asr
  )
    throw invalidParams('Select up to 120 seconds of recorded speech')
  const library = new VideoLibrary(deps.root, found.artifact.ownerAccountId)
  await mkdir(library.root, { recursive: true, mode: 0o700 })
  const folder = await mkdtemp(join(library.root, 'caption-'))
  try {
    let file: string
    if (asset.key) file = (await library.resolve(input.id, asset.key)).file
    else {
      const media = found.files.find((f) => f.path === asset.path)
      if (!media) throw invalidParams('Missing speech source')
      file = join(folder, 'source')
      await writeFile(file, await store.bytes(found, media), { flag: 'wx', mode: 0o600 })
    }
    const path = await extractSpeech(file, folder, target, project.fps, signal, deps.env).catch(
      () => {
        throw invalidParams('Cannot extract speech from the selected clip')
      },
    )
    const latest = await store.get(input.id)
    if (
      signal.aborted ||
      store.account() !== account ||
      latest.artifact.deletedAt !== null ||
      latest.artifact.head !== input.version
    )
      throw invalidParams('The video changed')
    const response = await callSpeech(
      deps.speech(),
      { sessionId: found.artifact.sessionId, project: folder },
      'transcribe_audio',
      { path },
      signal,
    )
    const first = response.content[0]
    if (response.isError || first?.type !== 'text' || account !== store.account() || signal.aborted)
      throw invalidParams('Speech recognition failed')
    const { transcript } = JSON.parse(first.text)
    if (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 12000)
      throw invalidParams('No usable speech returned')
    return { transcript: transcript.trim() }
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
