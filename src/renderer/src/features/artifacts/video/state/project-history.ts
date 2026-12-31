import { parseVideo, type VideoProject } from '@shared/video'
import { videoChangeProblem } from '@shared/video/edit'
import { host } from '@renderer/lib/host'
import { claimDrafts } from '@renderer/stores/artifact-drafts'
import { keepUnsaved, unsavedAt, dropUnsaved } from '@renderer/stores/artifact-unsaved'
import { CLIENT, trackEdits } from '../../viewer-edits'

async function readVideo(id: string, version: number) {
  const { bytes } = await host('artifacts.file', { id, version, path: 'video.json' })
  return parseVideo(new TextDecoder().decode(bytes))
}

type Status = 'saved' | 'saving' | 'recovered' | 'failed' | 'conflict'
export interface Snapshot {
  doc: VideoProject
  version: number
  undo: boolean
  redo: boolean
  status: Status
}
// Remember undo across a move between the library and the session pane. Always read the
// current version from the host before restoring either stack.
const undoHistory = new Map<
  string,
  { version: number; past: VideoProject[]; future: VideoProject[] }
>()
export class DocumentHistory {
  private state: Snapshot | null = null
  private listeners = new Set<() => void>()
  private past: VideoProject[] = []
  private future: VideoProject[] = []
  private timer?: ReturnType<typeof setTimeout>
  private saved: VideoProject | null = null
  private saving: Promise<boolean> | null = null
  // An unlock must reach disk before any subsequent edit to the unlocked content.
  private unlocks: VideoProject[] = []
  private group = ''
  private when = 0
  constructor(
    readonly id: string,
    readonly latest: boolean,
  ) {}
  read = () => this.state
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private publish(doc: VideoProject, version: number, status: Status) {
    this.state = { doc, version, status, undo: !!this.past.length, redo: !!this.future.length }
    for (const fn of this.listeners) fn()
  }
  async load(version: number, discard?: Snapshot) {
    const force = !!discard && discard === this.state
    if (!force && this.state && this.state.version >= version) return
    if (this.saving) await this.saving
    if (!force && this.state && this.state.version >= version) return
    const [doc] = await Promise.all([
      readVideo(this.id, version),
      this.latest ? claimDrafts(this.id) : null,
    ])
    // A discard only applies to the exact draft the user was looking at.
    if (force && this.state !== discard) return
    if (!force && this.state && this.state.version >= version) return
    if (!force && this.state && this.pending()) {
      this.publish(this.state.doc, this.state.version, 'conflict')
      return
    }
    const previous = this.state
    this.saved = doc
    this.unlocks = []
    this.group = ''
    const retained = this.latest && !force ? undoHistory.get(this.id) : null
    if (
      this.latest &&
      !force &&
      previous &&
      previous.version + 1 === version &&
      !videoChangeProblem(doc, previous.doc)
    ) {
      this.past = [...this.past.slice(-79), previous.doc]
      this.future = []
    } else {
      this.past = retained?.version === version ? [...retained.past] : []
      this.future = retained?.version === version ? [...retained.future] : []
    }
    if (force) dropUnsaved(this.id, 'video')
    const draft = this.latest ? unsavedAt(this.id, 'video') : null
    if (draft?.kind === 'video' && draft.text !== JSON.stringify(doc)) {
      const recovered = parseVideo(draft.text)
      if (draft.version === version) {
        this.past = [...this.past.slice(-79), doc]
        this.future = []
        this.publish(recovered, version, 'recovered')
      } else this.publish(recovered, draft.version, 'conflict')
    } else {
      if (draft) dropUnsaved(this.id, 'video')
      this.publish(doc, version, 'saved')
    }
  }
  /** A newly opened viewer can also undo the latest agent write. */
  async rememberAgentBase(version: number) {
    const current = this.state
    if (
      !this.latest ||
      version < 2 ||
      current?.version !== version ||
      current.undo ||
      current.status !== 'saved'
    )
      return
    const before = await readVideo(this.id, version - 1).catch(() => null)
    if (!before || this.state !== current || videoChangeProblem(current.doc, before)) return
    this.past = [before]
    this.publish(current.doc, version, 'saved')
  }
  commit(doc: VideoProject, group = '') {
    const current = this.state
    if (!current || !this.latest || doc === current.doc) return 'invalid'
    const problem = videoChangeProblem(current.doc, doc)
    if (problem) return problem
    const now = Date.now()
    if (!group || this.group !== group || now - this.when > 550)
      this.past = [...this.past.slice(-79), current.doc]
    this.group = group
    this.when = now
    this.future = []
    this.changed(doc)
    return null
  }
  step(redo = false) {
    const next = (redo ? this.future : this.past).pop()
    if (!next || !this.state) return
    if (redo) this.past.push(this.state.doc)
    else this.future.push(this.state.doc)
    this.group = ''
    this.changed(next)
  }
  private changed(doc: VideoProject) {
    const { version, status, doc: previous } = this.state!
    const unlocked =
      previous.locked.some((track) => !doc.locked.includes(track)) ||
      previous.lockedShots?.some((shot) => !doc.lockedShots?.includes(shot))
    const conflict = status === 'conflict'
    keepUnsaved(this.id, { kind: 'video', text: JSON.stringify(doc), version })
    this.publish(doc, version, conflict ? 'conflict' : 'saving')
    clearTimeout(this.timer)
    if (conflict) return
    if (unlocked) {
      this.unlocks.push(doc)
      void this.save()
    } else this.timer = setTimeout(() => void this.save(), 750)
  }
  pending = () => !!this.state && this.state.doc !== this.saved
  save = (): Promise<boolean> => {
    if (!this.latest || !this.state) return Promise.resolve(true)
    clearTimeout(this.timer)
    this.saving ??= this.flush().finally(() => {
      this.saving = null
    })
    return this.saving
  }
  private async flush(): Promise<boolean> {
    while (this.state && this.pending()) {
      if (this.state.status === 'conflict') return false
      const { version } = this.state
      const doc = this.unlocks[0] ?? this.state.doc
      this.publish(this.state.doc, version, 'saving')
      try {
        const result = await host('artifacts.writeVideo', {
          id: this.id,
          baseVersion: version,
          text: JSON.stringify(doc),
          client: CLIENT,
        })
        if (this.unlocks[0] === doc) this.unlocks.shift()
        this.saved = doc
        const next = this.state.doc
        const done = next === doc
        if (done) {
          this.unlocks = []
          dropUnsaved(this.id, 'video')
        } else
          keepUnsaved(this.id, {
            kind: 'video',
            text: JSON.stringify(next),
            version: result.version,
          })
        this.publish(next, result.version, done ? 'saved' : 'saving')
      } catch {
        const current = await host('artifacts.read', { id: this.id }).catch(() => null)
        this.publish(
          this.state.doc,
          version,
          current && current.version !== version ? 'conflict' : 'failed',
        )
        return false
      }
    }
    this.unlocks = []
    if (this.state?.status === 'saving') {
      dropUnsaved(this.id, 'video')
      this.publish(this.state.doc, this.state.version, 'saved')
    }
    return true
  }
  discard = () => {
    clearTimeout(this.timer)
    this.unlocks = []
    dropUnsaved(this.id, 'video')
    if (this.state && this.saved) this.publish(this.saved, this.state.version, 'saved')
  }
  leave = () => {
    clearTimeout(this.timer)
    if (!this.latest || !this.state) return
    const keep = () => {
      if (this.pending() || !this.state) return
      undoHistory.delete(this.id)
      undoHistory.set(this.id, {
        version: this.state.version,
        past: this.past,
        future: this.future,
      })
      if (undoHistory.size > 6) undoHistory.delete(undoHistory.keys().next().value!)
    }
    if (this.pending()) {
      const saving = this.save()
      trackEdits(this.id, saving)
      void saving.then(keep)
    } else keep()
  }
}
