import { setImmediate } from 'node:timers/promises'
import { ARTIFACT_ID } from '@shared/artifacts'
import type { WorkLibrary, WorkResult } from '@shared/cloud-works'
import type { ArtifactBrief } from '@shared/host-control'
import type { WorkLinkStatus } from '@shared/sharing'
import type { SharingDeps } from './index'

/** Only project link state onto this account's own local artifacts. Never broadcast its library. */
async function matchLinks(
  owner: string,
  library: WorkLibrary,
  artifacts: readonly ArtifactBrief[],
  sourceFor: (owner: string, id: string) => string,
): Promise<WorkLinkStatus[]> {
  const bySource = new Map(
    library.works.filter((work) => work.link).map((work) => [work.source, work.link]),
  )
  const links: WorkLinkStatus[] = []
  let scanned = 0
  for (const { id, ownerAccountId } of artifacts) {
    if (!bySource.size) break
    if (++scanned % 256 === 0) await setImmediate()
    if (!ARTIFACT_ID.test(id) || (ownerAccountId && ownerAccountId !== owner)) continue
    const source = sourceFor(owner, id)
    const link = bySource.get(source)
    if (!link) continue
    bySource.delete(source)
    links.push({
      id,
      link: link.id,
      version: link.version,
      access: link.access,
      active: library.sharing && !(library.codeOnly && link.access === 'public'),
    })
  }
  return links
}

export class WorkLinks {
  private seq = 0
  private applied = 0
  private snapshot?: { owner: string; origin: string; links: WorkLinkStatus[] }

  constructor(private readonly deps: SharingDeps) {}

  clear(): void {
    this.applied = ++this.seq
    this.snapshot = undefined
  }

  current(): WorkLinkStatus[] | undefined {
    const found = this.snapshot
    return found?.links.length &&
      found.owner === this.deps.kettu.account()?.id &&
      found.origin === this.deps.kettu.workOrigin?.()
      ? found.links
      : undefined
  }

  async run(
    request: unknown,
    changed: (owner: string, library: WorkLibrary) => void,
    known?: ArtifactBrief[],
  ): Promise<WorkResult> {
    const seq = ++this.seq
    const owner = this.deps.kettu.account()?.id
    const origin = this.deps.kettu.workOrigin?.()
    const current = () =>
      owner === this.deps.kettu.account()?.id && origin === this.deps.kettu.workOrigin?.()
    const { workRequest, sourceFor } = await import('./work-client')
    if (!current()) return { error: 'other_account' }
    const result = await workRequest(this.deps, request)
    if (!('library' in result) || !owner || !origin) return result
    const { library } = result
    const artifacts = library.works.some((work) => work.link)
      ? (known ?? (await this.deps.host.artifacts().catch(() => null)))
      : []
    const links = artifacts && (await matchLinks(owner, library, artifacts, sourceFor))
    if (!current()) return { error: 'other_account' }
    if (seq > this.applied) {
      this.applied = seq
      if (links) this.snapshot = { owner, origin, links }
      changed(owner, library)
    }
    return result
  }
}
