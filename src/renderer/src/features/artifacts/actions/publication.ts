import { useMemo, useSyncExternalStore } from 'react'
import { CLOUDFLARE_FREE_WORKERS, shownAccess, type SharingStatus } from '@shared/sharing'
import { i18n } from '@renderer/lib/i18n'
import { hostScope, LOCAL_SCOPE } from '@renderer/stores/host-scope'
import { artifactSharing } from '../artifact-host'

/** Private and suspended copies need management, but have no live audience. */
export function publicationAccess(
  status: SharingStatus | null,
  id: string,
): 'code' | 'public' | null {
  if (!status) return null
  const sent = status.unanswered?.find((entry) => entry.id === id && !entry.unmatched)
  const work = status.workLinks?.find((entry) => entry.id === id && entry.active)
  let access = work?.access ?? (sent?.access === 'private' ? null : (sent?.access ?? null))
  for (const page of status.published) {
    if (page.id !== id) continue
    const audience = shownAccess(page)
    if (audience === 'public') return audience
    if (audience === 'code') access ??= audience
  }
  return access
}

/** Only subscribe to the hosts in the current filter, and only while filtering by audience. */
export function usePublishedFilter(enabled: boolean, hosts: readonly (string | null)[]) {
  const source = useMemo(() => publicationSource(enabled, hosts), [enabled, hosts])
  return useSyncExternalStore(source.subscribe, source.snapshot)
}

function publicationSource(enabled: boolean, hosts: readonly (string | null)[]) {
  const stores = enabled
    ? hosts.map((id) => (id === null ? LOCAL_SCOPE : hostScope(id)).sharing.useSharingStore)
    : []
  let previous: (SharingStatus | null)[] = []
  let ids = new Set<string>()
  function snapshot() {
    const statuses = stores.map((store) => store.getState().status)
    if (statuses.some((status, index) => previous[index] !== status)) {
      previous = statuses
      ids = new Set()
      for (const status of statuses) {
        if (!status) continue
        for (const page of status.published) if (shownAccess(page) !== 'private') ids.add(page.id)
        for (const link of status.workLinks ?? []) if (link.active) ids.add(link.id)
        for (const sent of status.unanswered ?? [])
          if (!sent.unmatched && sent.access !== 'private') ids.add(sent.id)
      }
    }
    return ids
  }
  function subscribe(listener: () => void) {
    const off = stores.map((store) => store.subscribe(listener))
    return () => off.forEach((stop) => stop())
  }
  return { subscribe, snapshot }
}

/** A cloud reading copy survives revoking its link. A legacy published page has its own endpoint. */
export async function stopArtifactSharing(id: string): Promise<void> {
  const sharing = artifactSharing(id)
  const status = sharing.useSharingStore.getState().status
  const link = status?.workLinks?.find((entry) => entry.id === id)
  if (link && status) {
    const result = await sharing.works({ action: 'stop', link: link.link })
    if (
      !('library' in result) ||
      result.library.works.some((work) => work.link?.id === link.link)
    ) {
      throw new Error(i18n.t('artifacts:share.failures.failed'))
    }
    if (
      !status.published.some((page) => page.id === id) &&
      !status.unanswered?.some((sent) => sent.id === id && !sent.unmatched)
    )
      return
  }
  const result = await sharing.unpublish(id)
  if ('failed' in result) {
    throw new Error(
      i18n.t(`artifacts:share.failures.${result.failed}`, { count: CLOUDFLARE_FREE_WORKERS }),
    )
  }
}
