import { isOutOfReach } from '@renderer/lib/covered'
import { type PaneSelection, useArtifactsStore } from '@renderer/stores/artifacts'
import { artifactShown, useViewStore } from '@renderer/stores/view'

// The composers on the page that take what is picked in an artifact beside them. A session's side
// panel may show an artifact while its composer does not: the panel covers it, or the session is
// archived. What is asked then needs a place of its own.

const composers = new Map<string, Set<() => Element | null>>()

/** Notes the composer of a session for as long as it is there; ends with the function returned. */
export function noteComposer(sessionId: string, element: () => Element | null): () => void {
  const of = composers.get(sessionId) ?? new Set()
  composers.set(sessionId, of.add(element))
  return () => {
    of.delete(element)
    if (of.size === 0 && composers.get(sessionId) === of) composers.delete(sessionId)
  }
}

/** Whether a composer of the session is on the page and not under something that covers it. */
export function composerInSight(sessionId: string): boolean {
  return [...(composers.get(sessionId) ?? [])].some((element) => {
    const at = element()
    return !!at?.isConnected && !isOutOfReach(at)
  })
}

/** An explicit video request can fold its tab away to make room for the composer. */
export function keepsVideoQuote(picked: PaneSelection, view = useViewStore.getState()): boolean {
  const panel = picked.sessionId
  return (
    !picked.pictures &&
    !!picked.video?.inChat &&
    !view.sidePane[panel] &&
    view.sideLast[panel] === 'artifact' &&
    view.sideDoc[panel] === 'artifact:' + picked.artifactId
  )
}

export function usePaneSelection(panel: string) {
  const picked = useArtifactsStore((s) =>
    s.paneSelection?.sessionId === panel ? s.paneSelection : null,
  )
  const available = useViewStore((s) => {
    if (!picked) return false
    const { artifactId } = picked
    return artifactId === null || artifactShown(s, panel, artifactId) || keepsVideoQuote(picked, s)
  })
  return available ? picked : null
}
