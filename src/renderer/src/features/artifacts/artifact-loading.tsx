import { useTranslation } from 'react-i18next'
import { ASK_ARTIFACT_KINDS } from '@shared/artifact-types'
import { Skeleton } from '@renderer/components/ui/skeleton'

/** Keep the shell occupied on a cold import, including direct links without a card. */
export function ArtifactLoading({ library = false }: { library?: boolean }) {
  const { t } = useTranslation('artifacts')
  return (
    <div
      role="status"
      aria-label={t(library ? 'page.loading' : 'viewer.loading')}
      data-artifact-loading={library ? 'library' : 'viewer'}
      className="flex h-full min-h-0 flex-1 flex-col gap-4 overflow-hidden p-4 motion-safe:animate-in motion-safe:fade-in motion-safe:animation-duration-(--duration-fast)"
    >
      <Skeleton className="h-5 w-1/5 shrink-0" />
      {library ? (
        <div className="ui-as-page @container flex flex-col gap-4">
          <Skeleton className="h-4 w-2/3" />
          <div className="grid grid-cols-1 gap-3 @sm:grid-cols-2 @2xl:grid-cols-3">
            {ASK_ARTIFACT_KINDS.map((kind) => (
              <Skeleton key={kind} className="h-12" />
            ))}
          </div>
        </div>
      ) : (
        <Skeleton className="m-auto aspect-video w-1/2 rounded-card" />
      )}
    </div>
  )
}

/** A preview keeps its exact box while the thumbnail renderer is busy. */
export function ThumbnailSkeleton() {
  return <Skeleton render={<span />} aria-hidden className="k-th k-th--loading" />
}
