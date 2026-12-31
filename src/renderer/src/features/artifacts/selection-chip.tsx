import { Cancel01Icon, Cursor01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import type { PaneSelection } from '@renderer/stores/artifacts'
import { VideoChip } from './video/reference-chip'
import { anchorLabel } from './anchors'

/** What is picked in the artifact beside the thread, above the composer's text, until removed. */
export function SelectionChip({
  selection,
  onRemove,
}: {
  selection: PaneSelection
  onRemove: () => void
}) {
  const { t } = useTranslation('artifacts')
  if (selection.pictures) {
    const { names, reference, marks, ready, error } = selection.pictures
    const picked = names.length > 1 ? t('pictures.count', { count: names.length }) : names[0]
    const guide = reference && t('pictures.reference', { names: reference })
    const caption = [picked, marks && t('pictures.marks', { count: marks }), guide]
      .filter(Boolean)
      .join(' · ')
    return (
      <div className="flex w-full min-w-0 pb-0.5">
        <span
          className="flex h-7 min-w-0 items-center gap-1.5 rounded-lg bg-subtle px-1 text-small text-secondary"
          title={error || [...names, guide].filter(Boolean).join(' · ')}
        >
          {ready ? (
            <img className="size-5 shrink-0 rounded-sm object-cover" src={ready.thumb} alt="" />
          ) : (
            !error && <Skeleton className="size-5 shrink-0" />
          )}
          {error ? (
            <span role="alert" className="truncate text-danger">
              {error}
            </span>
          ) : (
            <span className="truncate tabular">{caption}</span>
          )}
          <button
            type="button"
            className="flex size-5 shrink-0 items-center justify-center rounded-md text-tertiary focus-ring hover:bg-hover hover:text-secondary"
            aria-label={t('selection.remove', { label: caption })}
            onClick={() => {
              if (selection.artifactId) setViewerState(selection.artifactId, { selection: [] })
              onRemove()
            }}
          >
            <HugeiconsIcon aria-hidden icon={Cancel01Icon} strokeWidth={1.9} className="size-3.5" />
          </button>
        </span>
      </div>
    )
  }
  if (selection.video) return <VideoChip item={selection.video} remove={onRemove} />
  const more = selection.others?.length ?? 0
  const { anchor } = selection
  // Asking about the whole artifact names it alone.
  const whole = more === 0 && anchor.page === null && anchor.tag === null
  const label = whole
    ? selection.title
    : t('selection.label', {
        title: selection.title,
        anchor: more > 0 ? `${anchorLabel(anchor)} +${more}` : anchorLabel(anchor),
      })
  const tooltip =
    more > 0
      ? [anchor, ...(selection.others ?? [])].map((item) => anchorLabel(item)).join(', ')
      : label
  return (
    <div className="flex w-full min-w-0 animate-in pb-0.5 fade-in animation-duration-(--duration-fast)">
      <span
        title={tooltip}
        className="flex h-6.5 min-w-0 items-center gap-1.5 rounded-lg bg-subtle pr-0.5 pl-2 text-small text-secondary"
      >
        <HugeiconsIcon
          aria-hidden
          icon={Cursor01Icon}
          strokeWidth={1.9}
          className="size-3.25 shrink-0 text-tertiary"
        />
        <span className="min-w-0 truncate">{label}</span>
        <button
          type="button"
          aria-label={t('selection.remove', { label })}
          onClick={onRemove}
          className="flex size-5.5 shrink-0 items-center justify-center rounded-md text-tertiary outline-none transition-colors duration-(--duration-fast) hover:bg-hover hover:text-secondary focus-ring"
        >
          <HugeiconsIcon aria-hidden icon={Cancel01Icon} strokeWidth={1.9} className="size-3.5" />
        </button>
      </span>
    </div>
  )
}
