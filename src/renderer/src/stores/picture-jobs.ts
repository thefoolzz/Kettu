import { randomId } from '@shared/random-id'
import { create } from 'zustand'
import { useEffect } from 'react'
import {
  pendingPicture,
  type FrameSource,
  type PictureCommand,
  type PictureJob,
  type PictureStatus,
} from '@shared/picture-jobs'
import { host, errorMessage } from '@renderer/lib/host'
import { toast } from '@renderer/components/ui/toast'
import { useSessionsStore } from './sessions'
import { openSessionWithArtifact } from './view'
import { setViewerState } from './artifact-viewer'

interface Studio extends PictureStatus {
  mode?: string
  review?: string
  follow?: string
}
const empty: Studio = { models: [], jobs: [] }
const useStudio = create<Record<string, Studio>>(() => ({}))
export function updateStudio(id: string, patch: Partial<Studio>) {
  useStudio.setState((state) => ({ [id]: { ...(state[id] ?? empty), ...patch } }))
}
export function enablePictures(id: string, mark: string) {
  if (
    useStudio
      .getState()
      [id]?.models.some((m) => m.capabilities.edits && m.capabilities.formats.includes('png'))
  )
    updateStudio(id, { mode: mark })
}
// Clearing a session retires its tracker, including any in-flight replies for that account.
const revisions = new Map<string, { current: symbol }>()
function beginRequest(id: string) {
  const revision = Symbol()
  const tracker = revisions.get(id) ?? { current: revision }
  tracker.current = revision
  revisions.set(id, tracker)
  return { tracker, revision }
}
export async function command(input: PictureCommand): Promise<PictureStatus> {
  const id = input.sessionId
  const { tracker, revision } = beginRequest(id)
  try {
    const status = await host('artifacts.pictureJobs', input)
    if (tracker === revisions.get(id)) {
      if (revision === tracker.current) updateStudio(id, status)
      // A focus refresh may have started after submission but read before admission.
      else if (input.op !== 'list' && input.op !== 'read')
        void command({ op: 'list', sessionId: id }).catch(() => {})
    }
    return status
  } catch (error) {
    // A lost reply can follow successful admission. Reconcile without repeating the charge.
    if ('request' in input && tracker === revisions.get(id)) {
      const status = await command({ op: 'list', sessionId: id }).catch(() => null)
      if (status?.jobs.some((job) => job.request === input.request)) return status
    }
    throw error
  }
}
const watchers = new Map<string, { users: number; timer?: number; refresh: () => Promise<void> }>()
export function clearPictureJobs(id?: string) {
  if (id) {
    revisions.delete(id)
    const next = { ...useStudio.getState() }
    delete next[id]
    useStudio.setState(next, true)
    return
  }
  revisions.clear()
  useStudio.setState({}, true)
  for (const watcher of watchers.values()) void watcher.refresh()
}
function watch(id: string, catalog: boolean) {
  let watcher = watchers.get(id)
  if (!watcher) {
    const refresh = async () => {
      try {
        if (catalog) {
          const { tracker, revision } = beginRequest(id)
          const status = await host('artifacts.pictureJobs', { op: 'catalog' })
          if (tracker === revisions.get(id) && tracker.current === revision)
            updateStudio(id, status)
        } else await command({ op: 'list', sessionId: id })
      } catch {
        return
      }
    }
    const current = { users: 0, timer: undefined as number | undefined, refresh }
    watchers.set(id, current)
    watcher = current
    void refresh()
    const tick = () => {
      if (current.timer || !useStudio.getState()[id]?.jobs.some(pendingPicture)) return
      current.timer = window.setTimeout(() => {
        void refresh().finally(() => {
          current.timer = undefined
          if (watchers.get(id) === current) tick()
        })
      }, 1100)
    }
    const off = useStudio.subscribe(tick)
    window.addEventListener('focus', refresh)
    cleanups.set(id, () => {
      off()
      window.clearTimeout(current.timer)
      window.removeEventListener('focus', refresh)
    })
  }
  watcher.users++
  return () => {
    if (!--watcher.users) {
      cleanups.get(id)?.()
      cleanups.delete(id)
      watchers.delete(id)
      if (catalog) clearPictureJobs(id)
    }
  }
}
const cleanups = new Map<string, () => void>()
export function usePictureJobs(id: string | null, catalog = false) {
  useEffect(() => (id ? watch(id, catalog) : undefined), [id, catalog])
  return useStudio((s) => (id ? (s[id] ?? empty) : empty))
}
export function requestId() {
  return randomId().replaceAll('-', '')
}
export function runPicture(task: Promise<unknown>) {
  void task.catch((e) => toast(errorMessage(e)))
}
export async function readJob(sessionId: string, job: string, part: 'image' | 'mask' | 'padded') {
  const { data } = await host('artifacts.pictureJobs', { sessionId, op: 'read', job, part })
  if (!data) throw new Error('Missing picture')
  return data
}
export function visitFrame(sessionId: string, source: FrameSource, review?: string) {
  const session = useSessionsStore.getState().byId[sessionId]
  if (!session) return
  updateStudio(sessionId, { review, follow: undefined })
  setViewerState(source.id, { selection: [source.frame], version: null, opened: null })
  openSessionWithArtifact(sessionId, session.projectPath, source.id)
}
export async function regenerate(sessionId: string, job: PictureJob) {
  const request = requestId()
  const { model, modelVersion, size, quality, prompt } = job
  await command({
    sessionId,
    op: 'repeat',
    job: job.job,
    model,
    modelVersion,
    transparent: job.transparent,
    prompt,
    size,
    quality,
    count: 1,
    request,
  })
  updateStudio(sessionId, { follow: request })
}
export function rememberPictureQuery(
  sent: import('./artifacts').PaneSelection | null,
  sessionId: string,
) {
  if (!sent?.artifactId || !sent.pictures?.versions.size) return
  const { id: mark, versions, output, masks } = sent.pictures
  setViewerState(sent.artifactId, (state) => {
    const pictureQueries = new Map(state.pictureQueries)
    const query = { sessionId, mark, versions, output, masks }
    for (const key of versions.keys()) pictureQueries.set(key, query)
    return { pictureQueries }
  })
}
