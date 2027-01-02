import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { publicItem, VideoLibrary } from '@shared/video-library'
import { parseVideo } from '@shared/video'
import type { VideoModels } from '@shared/video-api'
import type { EnvironmentService } from '../shell-env'
import type { Handlers } from '../rpc'
import { HostError, invalidParams } from '../errors'
import { generateWithProvider, videoProvider, type MediaProviders } from './video-provider'
import { callImage } from './image-tool'
import { callSpeech } from './speech-tools'
import { transcribeVideo } from './video-transcription'
import type { ArtifactStore } from './store'

export function videoMedia(deps: {
  store: ArtifactStore
  env: Pick<EnvironmentService, 'ready' | 'agentEnv'>
  providers: MediaProviders
  root: string
  image: () => Parameters<typeof callImage>[0]
  speech: () => Parameters<typeof callSpeech>[0]
}): Pick<
  Handlers,
  | 'artifacts.videoModels'
  | 'artifacts.generateVideoMedia'
  | 'artifacts.stopVideoMedia'
  | 'artifacts.transcribeVideo'
> {
  const { store } = deps
  const active = new Map<string, AbortController>()
  const catalog = (): VideoModels => ({
    images: (deps.image()?.models ?? []).map((m) => ({ id: m.id, price: m.priceMicroCny ?? null })),
    speech: !!deps.speech()?.tts,
    transcription: !!deps.speech()?.asr,
    providers: deps.providers.list().flatMap((p) => videoProvider(p) ?? []),
  })
  function local(device: unknown) {
    if (device) throw new HostError('forbidden', 'Video generation requires a desktop window')
  }
  return {
    'artifacts.videoModels': (_, ctx) => {
      local(ctx.device)
      return catalog()
    },
    'artifacts.transcribeVideo': async (input, ctx) => {
      local(ctx.device)
      const key = input.id + ':' + input.clip
      if (active.has(key)) throw invalidParams('A media request is already in progress')
      const controller = new AbortController()
      active.set(key, controller)
      try {
        return await transcribeVideo(deps, input, controller.signal)
      } finally {
        active.delete(key)
      }
    },
    'artifacts.stopVideoMedia': async ({ id, clip }, ctx) => {
      local(ctx.device)
      await store.reaches(id)
      active.get(id + ':' + clip)?.abort()
    },
    'artifacts.generateVideoMedia': async (input, ctx) => {
      local(ctx.device)
      const { id, clip, version } = input
      const { artifact, type, files, ...rest } = await store.get(id)
      if (type?.name !== 'video' || artifact.head !== version || artifact.deletedAt !== null)
        throw invalidParams('The video changed')
      const entry = files.find((f) => f.path === 'video.json')
      if (!entry) throw invalidParams('Invalid video')
      const video = parseVideo(
        (await store.bytes({ artifact, type, files, ...rest }, entry)).toString('utf8'),
      )
      const target = video.clips.find((c) => c.id === clip && c.track === 'main')
      if (
        !target ||
        (target.shot && video.lockedShots?.includes(target.shot)) ||
        video.locked.includes(input.kind === 'image' ? 'main' : 'voice')
      )
        throw invalidParams('Missing or locked shot')
      const text = (input.kind === 'image' ? target.prompt : target.narration)?.trim()
      if (!text) throw invalidParams('Add a prompt or narration first')
      const key = id + ':' + clip
      if (active.has(key)) throw invalidParams('Generation already in progress')
      const controller = new AbortController()
      const library = new VideoLibrary(deps.root, artifact.ownerAccountId)
      const account = store.account()
      active.set(key, controller)
      let folder: string | undefined
      try {
        await mkdir(library.root, { recursive: true, mode: 0o700 })
        folder = await mkdtemp(join(library.root, 'candidate-'))
        if (store.account() !== account) throw invalidParams('Account changed')
        let result: { path: string; requestId?: string }
        if (input.provider !== undefined) {
          try {
            result = await generateWithProvider(
              deps.providers,
              input,
              text,
              folder,
              controller.signal,
            )
          } catch (error) {
            if (error instanceof HostError) throw error
            throw invalidParams('Media request failed. Check the provider before retrying.')
          }
        } else {
          const caller = { sessionId: artifact.sessionId, project: folder }
          const image = deps.image()
          if (
            input.kind === 'image' &&
            !image?.models.some(
              (m) => m.id === input.model && (m.priceMicroCny ?? null) === input.price,
            )
          )
            throw invalidParams('Model or price changed')
          const answer =
            input.kind === 'image'
              ? await callImage(
                  image,
                  caller,
                  { prompt: text, model: input.model },
                  controller.signal,
                )
              : await callSpeech(
                  deps.speech(),
                  caller,
                  'synthesize_speech',
                  { text, voice: input.voice },
                  controller.signal,
                )
          const part = answer.content[0]
          if (part?.type !== 'text' || answer.isError)
            throw invalidParams(part?.type === 'text' ? part.text : 'Generation failed')
          result = JSON.parse(part.text)
        }
        if (!result.path || basename(result.path) !== result.path)
          throw invalidParams('Invalid generation output')
        const item = await library.importFile(id, join(folder, result.path), result.requestId)
        if (store.account() !== account) throw invalidParams('Account changed')
        return publicItem(item)
      } finally {
        active.delete(key)
        if (folder) await rm(folder, { recursive: true, force: true })
      }
    },
  }
}
