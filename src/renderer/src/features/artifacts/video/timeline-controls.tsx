import { useRef, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { TRACKS, clipLocked, videoTime, type VideoClip, type VideoTrack } from '@shared/video'
import { end, split, duplicate, clamp } from '@shared/video/operations'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@renderer/components/ui/context-menu'
import { useWorkspace } from './context'
import { canTransfer, transfer } from './state/clip-selection'
import type { createTimelineView } from './state/transport'

export function ClipMenu({
  clip,
  magnetic,
  children,
}: {
  clip: VideoClip
  magnetic: boolean
  children: ReactElement
}) {
  const { doc, select, apply, reference, play, clips } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const multi = clips.ids.has(clip.id) && clips.ids.size > 1
  const locked = clipLocked(doc, clip)
  const at = play.frame()
  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) return
        play.pause()
        if (!multi) select(clip, true)
      }}
    >
      <ContextMenuTrigger render={children} />
      <ContextMenuContent onPointerDown={(event) => event.stopPropagation()}>
        <ContextMenuItem onClick={() => reference(undefined, clip)}>
          {t('templateAIClip')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={locked || at <= clip.start || at >= end(clip)}
          onClick={() => {
            const next = split(doc, clip, play.frame())
            apply(next, next.clips.at(-1)?.id)
          }}
        >
          {t('split')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={locked}
          onClick={() => {
            const next = duplicate(doc, clip)
            apply(next, next.clips.at(-1)?.id)
          }}
        >
          {t('duplicate')}
        </ContextMenuItem>
        {multi ? (
          <ContextMenuItem disabled={clips.locked} onClick={clips.group}>
            {t(clips.grouped ? 'ungroupClips' : 'groupClips')}
          </ContextMenuItem>
        ) : (
          TRACKS.filter((track) => canTransfer(clip, track)).map((track) => (
            <ContextMenuItem
              key={track}
              disabled={locked || doc.locked.includes(track)}
              onClick={() => apply(transfer(doc, clip, track), clip.id)}
            >
              {t('moveToTrack', { name: t(`tracks.${track}`) })}
            </ContextMenuItem>
          ))
        )}
        <ContextMenuSeparator />
        <ContextMenuItem disabled={locked || clips.locked} onClick={() => clips.remove(magnetic)}>
          {multi
            ? t('removeClips', { count: clips.ids.size })
            : t(magnetic && clip.track === 'main' ? 'magneticDelete' : 'delete')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

export function ResizeTrack({
  track,
  settings,
}: {
  track: VideoTrack
  settings: ReturnType<typeof createTimelineView>
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const start = useRef({ y: 0, height: 0 })
  function resize(height?: number) {
    settings.setState(({ heights }) => ({ heights: { ...heights, [track]: height } }))
  }
  return (
    <div
      className="kv-track-resize"
      title={t('resizeTrack')}
      onDoubleClick={() => resize()}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { y: e.clientY, height: e.currentTarget.parentElement!.offsetHeight }
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const { y, height } = start.current
        resize(clamp(height + e.clientY - y, 28, Math.max(180, height * 2)))
      }}
    />
  )
}

export function Markers({
  scale,
  start,
  finish,
}: {
  scale: number
  start: number
  finish: number
}) {
  const { doc, play, apply } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return doc.markers
    ?.filter((frame) => frame >= start && frame <= finish)
    .map((frame) => {
      const label = t('goMarker', { time: videoTime(frame, doc.fps) })
      return (
        <button
          type="button"
          className="kv-marker focus-ring"
          aria-label={label}
          key={frame}
          title={label}
          style={{ left: frame * scale }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            play.pause()
            play.seek(doc, frame)
          }}
          onDoubleClick={() => apply({ ...doc, markers: doc.markers?.filter((n) => n !== frame) })}
        />
      )
    })
}
