import { useLayoutEffect, useState } from 'react'
import { ARTIFACT_ID } from '@shared/artifacts'
import { hostOfSessionKey } from '@shared/session-keys'
import { artifactHost } from '@renderer/lib/host'
import { onArtifactEvent } from '@renderer/stores/artifacts'
import { landArtifact } from '@renderer/stores/artifact-walk'
import { useConnectionStore } from '@renderer/stores/connection'
import { useHostsStore } from '@renderer/stores/hosts'
import { useSessionsStore } from '@renderer/stores/sessions'
import { openArtifactTab, shownLayoutSessions, useViewStore } from '@renderer/stores/view'
import { resolveSessionSidePanel } from './session-side-panel'

export interface PendingVideo {
  title: string
  dismiss: () => void
}

/** A live tool call owns the preview only while its conversation and tab stay in front. */
export function useVideoCreation(panel: string | null): PendingVideo | null {
  const [pending, setPending] = useState<PendingVideo | null>(null)
  const pane = useViewStore((s) => panel && s.sidePane[panel])
  const doc = useViewStore((s) => panel && s.sideDoc[panel])
  const covered = useViewStore((s) => s.settings.open)
  const owner = panel && hostOfSessionKey(panel)
  const local = useConnectionStore((s) => s.agentHost === 'connected')
  const online = useHostsStore((s) =>
    owner ? s.status?.hosts?.find((h) => h.id === owner)?.connection.state === 'online' : true,
  )
  useLayoutEffect(() => {
    if (!panel || !local || !online || covered) return
    let active: string | null = null
    const dismiss = () => {
      active = null
      setPending(null)
    }
    const off = onArtifactEvent((event, hostId) => {
      if (event.type !== 'artifacts.videoCreation') return
      if (hostOfSessionKey(event.sessionId) !== hostId) return
      const view = useViewStore.getState()
      if (view.main.kind === 'task') {
        const task = useSessionsStore.getState().byId[event.sessionId]?.task
        if (task?.taskId !== view.main.taskId) return
      } else if (!shownLayoutSessions(view).includes(event.sessionId)) return
      if (resolveSessionSidePanel(event.sessionId) !== panel) return
      if ('title' in event) {
        active = event.requestId
        if (!pane || pane === 'surfaces') setPending({ title: event.title, dismiss })
        return
      }
      if (event.requestId !== active) return
      dismiss()
      if (!event.id || !ARTIFACT_ID.test(event.id) || artifactHost(event.id) !== hostId) return
      landArtifact(panel, event.id, 'created')
      openArtifactTab(panel, event.id, { preview: true })
    })
    return () => {
      off()
      if (active) dismiss()
    }
  }, [panel, pane, doc, local, online, covered])
  return pending
}
