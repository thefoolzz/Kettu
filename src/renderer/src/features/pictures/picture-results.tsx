import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { mediaKindOfName } from '@shared/media'
import { SELECTED_IMAGES_HEADER } from '@shared/prompt-blocks'
import { useViewerState, type PictureQuery } from '@renderer/stores/artifact-viewer'
import { PICTURE_BATCH } from '@shared/artifact-pictures'
import type { ThreadState } from '@shared/thread'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { showsDrawn } from '@renderer/features/session/entries/row-pictures'
import { readPicture } from '@renderer/features/session/media/picture-source'
import { entryItems, type ViewerItem } from '@renderer/features/session/media/viewer-items'
import { useThreadsStore } from '@renderer/stores/threads'
import type { ViewerRequest } from '@renderer/stores/viewer'
import { Choice } from './picture-tools'

// A request boundary belongs to one user message. Never match an unrelated turn by image count.
function recent(thread: ThreadState | null | undefined, root: string | null, mark?: string) {
  const results: ViewerItem[] = []
  if (!thread) return results
  const { order, byId } = thread
  const start = mark
    ? order.findLastIndex((id) => {
        const entry = byId[id]
        return (
          entry?.kind === 'user' &&
          entry.content.some(
            (part) =>
              part.type === 'text' && part.text.includes(`${SELECTED_IMAGES_HEADER}\n${mark}\n`),
          )
        )
      })
    : -1
  if (mark && start < 0) return results
  const seen = new Set<string>()
  let cursor = 0
  for (
    let i = mark ? start + 1 : order.length - 1;
    i >= 0 && i < order.length && results.length < PICTURE_BATCH;
    i += mark ? 1 : -1
  ) {
    const entry = byId[order[i]!]
    if (!entry) continue
    if (entry.kind === 'user') {
      if (mark) break
      cursor = results.length
      continue
    }
    if (entry.kind !== 'agent' && !(showsDrawn(entry) && entry.status === 'completed')) continue
    const items = entryItems(entry, root).filter(({ source }) => {
      if (source.kind === 'bytes')
        return source.media === 'image' && source.mimeType !== 'image/svg+xml'
      if (source.kind === 'file') {
        if (
          mediaKindOfName(source.path) !== 'image' ||
          /\.svg$/i.test(source.path) ||
          seen.has(source.path)
        )
          return false
        seen.add(source.path)
        return true
      }
      return source.kind === 'stored'
    })
    results.splice(
      mark ? results.length : cursor,
      0,
      ...items.slice(0, PICTURE_BATCH - results.length),
    )
  }
  return results
}

function Result({
  request,
  item,
  label,
  choose,
  disabled,
}: {
  request: ViewerRequest
  item: ViewerItem
  label: string
  choose: () => void
  disabled: boolean
}) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let url: string | undefined
    void readPicture({ ...request, source: item.source, name: item.name }).then(
      ({ media, mimeType }) => {
        if (!alive) return
        if (typeof media === 'string') setSrc(media)
        else {
          url = URL.createObjectURL(new Blob([new Uint8Array(media.bytes)], { type: mimeType }))
          setSrc(url)
        }
      },
      () => {
        if (alive) setSrc('')
      },
    )
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [item, request])
  if (src === null) return <Skeleton className="size-11 shrink-0" />
  if (!src) return null
  return (
    <Button
      size="icon"
      variant="quiet"
      className="size-12 shrink-0 p-0.5"
      aria-label={label}
      title={item.name || label}
      onClick={choose}
      disabled={disabled}
    >
      <img
        alt=""
        src={src}
        className="size-full rounded-md object-cover"
        onError={() => setSrc('')}
      />
    </Button>
  )
}

export function PictureResults({
  request,
  targets,
  current,
  compact,
  choose,
  disabled,
}: {
  request: ViewerRequest
  targets: ViewerItem[]
  current: ViewerItem
  compact?: boolean
  choose: (items: ViewerItem[], query?: PictureQuery) => void
  disabled: boolean
}) {
  const { t } = useTranslation('artifacts')
  const thread = useThreadsStore((s) => s.replicas[request.sessionId!]?.state)
  const source = current.source
  const queries = useViewerState(
    source.kind === 'picture' ? source.id : '',
    (s) => s.pictureQueries,
  )
  const query = queries?.get(current.key)
  const match = query?.sessionId === request.sessionId ? query : undefined
  const results = useMemo(
    () => recent(thread, request.projectPath, match?.mark),
    [thread, request.projectPath, match?.mark],
  )
  const order = match ? [...match.versions.keys()] : []
  const paired = match?.output === 'edit' && results.length === order.length
  const together =
    paired && targets.length > 1 && targets.every((target) => queries?.get(target.key) === match)
  const aligned = paired ? [results[order.indexOf(current.key)]!] : results
  if (!aligned.length && compact && !match)
    return (
      <span className="picture-hint px-1 text-hint text-secondary">
        {t('pictures.compareHint')}
      </span>
    )
  if (!aligned.length)
    return (
      <span className="px-2 text-meta text-muted-foreground">
        {t(match ? 'pictures.waitingResult' : 'pictures.noResults')}
      </span>
    )
  return (
    <>
      <span className="px-2 text-meta text-muted-foreground">
        {t(match ? 'pictures.resultMatch' : 'pictures.pickResult')}
      </span>
      <div className="picture-results flex max-w-full items-center gap-0.5 overflow-x-auto">
        {aligned.map((item, index) => (
          <Result
            key={item.key}
            request={request}
            item={item}
            label={t('pictures.result', { number: index + 1 })}
            choose={() => choose([item], match)}
            disabled={disabled}
          />
        ))}
      </div>
      {together && (
        <Choice
          disabled={disabled}
          onClick={() =>
            choose(
              targets.map((target) => results[order.indexOf(target.key)]!),
              match,
            )
          }
        >
          {t('pictures.compareAll', { count: targets.length })}
        </Choice>
      )}
    </>
  )
}
