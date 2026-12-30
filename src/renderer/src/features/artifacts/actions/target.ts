import type { ArtifactSummary } from '@shared/artifacts'
import type { MenuTarget } from '../menu-entries'
import { artifactKind } from '../model'
import type { ShownVersion } from '../use-artifact'
import type { BarProps } from '../viewer-bar'

/** A card and a sidebar row address the head, even when a viewer is reading an older version. */
export function artifactTarget(
  id: string,
  title: string,
  summary: ArtifactSummary | null | undefined,
): MenuTarget {
  return {
    id,
    title,
    version: summary?.version ?? 0,
    latest: true,
    versions: summary?.version ?? 0,
    files: summary?.files ?? 0,
    sessionId: summary?.sessionId ?? '',
    kind: summary ? artifactKind(summary) : 'web',
    project: summary?.project ?? '',
    scratch: summary?.scratch ?? false,
    deletedAt: summary?.deletedAt ?? null,
    type: summary?.type ?? null,
    officeFile: summary?.officeFile ?? null,
  }
}

/** The toolbar and overflow menu take the same version, sheet and HTML entry. */
export function viewerActions({
  id,
  title,
  summary,
  shown,
  head,
  latest,
  available,
  shares,
  sheet,
  pageFile,
}: {
  id: string
  title: string
  summary: ArtifactSummary | null | undefined
  shown: ShownVersion | null | undefined
  head: number | null
  latest: boolean
  available: boolean
  shares: boolean
  sheet?: number
  pageFile?: string
}): Pick<BarProps, 'share' | 'exporting'> & { menuTarget: MenuTarget | null } {
  const target = artifactTarget(id, title, summary)
  const current = {
    id,
    title,
    latest,
    version: shown?.version ?? target.version,
    files: shown?.files ?? target.files,
    sheet,
    pageFile,
  }
  const versions = head ?? target.versions
  const menuTarget = summary ? { ...target, ...current, versions } : null
  if (!shown || !available || target.deletedAt !== null) {
    return { menuTarget, share: null, exporting: null }
  }
  const canvas = shown.canvas !== null
  return {
    menuTarget,
    share: shares
      ? { id, title, shown: shown.version, head: head ?? shown.version, canvas, latest }
      : null,
    exporting: summary
      ? {
          ...current,
          type: summary.type,
          canvas,
          project: summary.scratch ? null : summary.project,
          projectFile: summary.projectFile ?? null,
          officeFile: summary.officeFile ?? null,
        }
      : null,
  }
}
