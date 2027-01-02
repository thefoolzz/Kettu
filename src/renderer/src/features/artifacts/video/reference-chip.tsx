import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { resourceName } from '@shared/video/catalog'
import { findSound } from '@shared/video/audio-catalog'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Cancel01Icon,
  PinIcon,
  PinOffIcon,
  Film01Icon,
  LayoutGridIcon,
} from '@hugeicons/core-free-icons'
import { videoTime } from '@shared/video'
import { SCENE_KINDS } from '@shared/video/scenes'
import { Button } from '@renderer/components/ui/button'
import { setPaneSelection } from '@renderer/stores/artifacts'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { openArtifactTab, useViewStore } from '@renderer/stores/view'
import { emitAppEvent } from '@renderer/app/events'
import type { VideoReference, VideoSelection } from './reference'

function useVideoLabel(item: VideoReference) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  function name(id?: string) {
    if (!id) return
    const scene = SCENE_KINDS.find((kind) => kind === id)
    if (scene) return t(scene)
    const films = resourceNames.filmNames as Record<string, string>
    return Object.hasOwn(films, id) ? films[id] : undefined
  }
  if ('operation' in item) {
    const op = item.operation
    const label = item.resourceName && resourceName(item.resourceName, i18n.language)
    if (op.op === 'animate') {
      const anim = op.set.enter ?? op.set.exit ?? op.set.cycle
      return [t('fxAnimation'), anim ? resourceNames.animations[anim.kind] : ''].join(' · ')
    }
    if (op.op === 'effect')
      return 'set' in op
        ? [t('effectsLibrary'), resourceNames.effects[op.set.kind]].join(' · ')
        : t('fxRemove')
    if (op.op === 'filter')
      return [t('filtersLibrary'), resourceNames.filters[op.preset]].join(' · ')
    if (op.op === 'set') return t('filtersLibrary')
    if (op.op === 'captions') return t('captionMake')
    if (op.op === 'sound') {
      const sound = findSound(op.sound)
      return [t('audioLibrary'), label || (sound && resourceNames.sounds[sound.id])]
        .filter(Boolean)
        .join(' · ')
    }
    if (op.op === 'transition')
      return [t('transitionLibrary'), resourceNames.cuts[op.set.transition]].join(' · ')
    if (op.op === 'preset')
      return [
        resourceNames.presetNames[op.preset],
        t(op.clip ? 'templateSelected' : 'templateAll'),
      ].join(' · ')
    const modes = {
      fit: 'templateCurrent',
      replace: 'templateReplace',
      overlay: 'templateOverlay',
      customize: 'templateCustomize',
      insert: 'templateInsert',
    } as const
    return [
      label || name(op.template.id) || t('templates'),
      t(modes[op.mode ?? 'insert']),
      item.focusedSlot === undefined ? null : t('shot', { n: item.focusedSlot + 1 }),
    ]
      .filter(Boolean)
      .join(' · ')
  }
  return [
    name(item.template?.id),
    item.number ? t('shot', { n: item.number }) : null,
    t(`tracks.${item.track}`),
    item.frame === undefined
      ? videoTime(item.start, item.fps) + ' – ' + videoTime(item.end, item.fps)
      : videoTime(item.frame, item.fps),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function SentVideoChip({ item }: { item: VideoReference }) {
  const label = useVideoLabel(item)
  return (
    <span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md bg-background/60 px-2 py-0.5 text-xs text-secondary shadow-card">
      <HugeiconsIcon
        icon={'operation' in item ? LayoutGridIcon : Film01Icon}
        size={14}
        strokeWidth={1.9}
        className="shrink-0"
      />
      <span title={label} className="truncate">
        {label}
      </span>
    </span>
  )
}

export function VideoChip({ item, remove }: { item: VideoSelection; remove: () => void }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const description = useVideoLabel(item)
  const label = item.pending ? t(item.pending) + ' · ' + description : description
  const folded = useViewStore((s) => !s.sidePane[item.panel])
  if (folded || 'operation' in item)
    return (
      <div className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-lg bg-subtle py-0.5 pr-1 pl-2 text-small text-secondary">
        <HugeiconsIcon
          icon={'operation' in item ? LayoutGridIcon : Film01Icon}
          size={14}
          strokeWidth={1.9}
          className="shrink-0"
        />
        {folded ? (
          <button
            type="button"
            title={label}
            className="truncate rounded-md tabular-nums hover:text-primary focus-ring"
            onClick={() => {
              setViewerState(item.id, { focusVideo: { panel: item.panel, target: 'editor' } })
              openArtifactTab(item.panel, item.id)
            }}
          >
            {label}
          </button>
        ) : (
          <span className="truncate" title={label}>
            {label}
          </span>
        )}
        <Button size="icon-xs" variant="ghost" aria-label={t('close')} onClick={remove}>
          <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.9} />
        </Button>
      </div>
    )
  return (
    <div className="flex w-fit max-w-full min-w-0 items-center gap-0.5 rounded-lg bg-subtle px-1 text-small text-secondary">
      <button
        type="button"
        title={label}
        className="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-1 tabular-nums focus-ring"
        onClick={() =>
          emitAppEvent({
            kind: 'seek-video-clip',
            panel: item.panel,
            id: item.id,
            clip: item.clip,
            offset: item.frame === undefined ? undefined : item.frame - item.start,
          })
        }
      >
        {item.thumb ? (
          <img src={item.thumb} alt="" className="h-7 w-11 shrink-0 rounded-sm object-cover" />
        ) : (
          <HugeiconsIcon icon={Film01Icon} size={14} strokeWidth={1.9} />
        )}
        <span className="truncate">{label}</span>
      </button>
      <Button
        size="icon-xs"
        variant="quiet"
        aria-label={t(item.pinned ? 'unpin' : 'pin')}
        aria-pressed={item.pinned}
        onClick={() =>
          emitAppEvent({
            kind: 'pin-video-clip',
            panel: item.panel,
            id: item.id,
            pinned: !item.pinned,
            clip: item.clip,
          })
        }
      >
        <HugeiconsIcon icon={item.pinned ? PinOffIcon : PinIcon} size={14} strokeWidth={1.9} />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        aria-label={t('close')}
        onClick={() => {
          emitAppEvent({
            kind: 'pin-video-clip',
            panel: item.panel,
            id: item.id,
            clip: item.clip,
            pinned: false,
          })
          remove()
        }}
      >
        <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.9} />
      </Button>
    </div>
  )
}
export function VideoDraftChip({ item }: { item: VideoSelection }) {
  return <VideoChip item={item} remove={() => setPaneSelection(null)} />
}
