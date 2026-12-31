import { useEffect, useState, useSyncExternalStore } from 'react'
import { useViewerEdits } from '../viewer-edits'
import { useUnsaved } from '../unsaved'
import { DocumentHistory, type Snapshot } from './state/project-history'

export function useProject(id: string, version: number, latest: boolean, agentVersion?: number) {
  const [history] = useState(() => new DocumentHistory(id, latest))
  const state = useSyncExternalStore(history.subscribe, history.read)
  const [error, setError] = useState(false)
  const [attempt, retry] = useState<{ discard?: Snapshot }>({})
  useEffect(() => {
    let live = true
    void history.load(version, attempt.discard).then(
      () => live && setError(false),
      () => live && setError(true),
    )
    return () => {
      live = false
    }
  }, [history, version, attempt])
  useEffect(() => {
    if (agentVersion && agentVersion === state?.version && !state.undo)
      void history.rememberAgentBase(agentVersion)
  }, [history, agentVersion, state?.version, state?.undo])
  useEffect(() => history.leave, [history])
  useViewerEdits(id, history)
  const unsaved =
    state?.status === 'failed' || state?.status === 'conflict' || state?.status === 'recovered'
  useUnsaved(id, unsaved, {
    slot: 'video',
    save: history.save,
    discard: history.discard,
  })
  const reload = () => retry(state?.status === 'conflict' ? { discard: state } : {})
  return { history, state, error, reload }
}
