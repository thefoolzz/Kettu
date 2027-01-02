import { useMemo, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import {
  Add01Icon,
  AlertCircleIcon,
  ScissorIcon,
  Copy01Icon,
  Delete02Icon,
  MagnetIcon,
  ArrangeIcon,
  MinusSignIcon,
  TextIcon,
  SubtitleIcon,
  VolumeOffIcon,
  TextCreationIcon,
  Link01Icon,
  Bookmark01Icon,
  Layers01Icon,
} from '@hugeicons/core-free-icons'
import { MediaRange } from '@renderer/components/media-range'
import { HugeiconsIcon } from '@hugeicons/react'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { videoIssues } from '@shared/video/diagnostics'
import { clipLocked, videoTime, type VideoClip } from '@shared/video'
import { addText, detach, duplicate, end, split } from '@shared/video/operations'
import { toggleMarker, originalAudio, reattach } from './state/clip-selection'
import { useWorkspace } from './context'
import { SceneMenu } from './scene-controls'
import { Tool } from './controls'
import type { createTimelineView } from './state/transport'

function TimelineIssues() {
  const { doc, play, select } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const issues = useMemo(() => videoIssues(doc), [doc])
  if (!issues.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={t('timelineIssues')}
        title={t('timelineIssues')}
      >
        <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={1.9} className="size-4 text-warning" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {issues.map((issue, i) => (
          <DropdownMenuItem
            key={i}
            onClick={() => {
              play.pause()
              select(
                doc.clips.find((c) => c.id === issue.clips.at(-1)),
                true,
              )
              play.seek(doc, issue.start)
            }}
          >
            <span className="flex-1">{t(issue.kind)}</span>
            <span className="text-small text-secondary tabular-nums">
              {videoTime(issue.start, doc.fps)} – {videoTime(issue.end, doc.fps)}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Cut({
  clip,
  disabled,
  action,
}: {
  clip?: VideoClip
  disabled: boolean
  action: () => void
}) {
  const { play } = useWorkspace()
  const outside = useStore(
    play.store,
    ({ frame }) => !clip || frame <= clip.start || frame >= end(clip),
  )
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <Tool icon={ScissorIcon} label={t('split')} action={action} disabled={disabled || outside} />
  )
}

export function TimelineTools({
  historyControls,
  script,
  settings,
  shotCount,
  setZoom,
  fit,
}: {
  historyControls: ReactNode
  script: () => void
  settings: ReturnType<typeof createTimelineView>
  shotCount: number
  setZoom: (zoom: number) => void
  fit: () => void
}) {
  const { doc, selected: c, play, apply, change, clips } = useWorkspace()
  const original = c && originalAudio(doc, c)
  const multiple = clips.ids.size > 1
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const zoom = useStore(settings, (s) => s.zoom)
  const magnetic = useStore(settings, (s) => s.magnetic)
  const snap = useStore(settings, (s) => s.snap)
  const locked = !c || clipLocked(doc, c)
  const insertText = (track: 'title' | 'subtitle') => {
    const next = addText(doc, track, play.frame(), t(`tracks.${track}`))
    apply(next, next.clips.at(-1)!.id)
  }
  return (
    <div className="kv-tools">
      {historyControls}
      <i />
      <Cut
        disabled={locked}
        clip={c}
        action={() => {
          if (c) {
            const next = split(doc, c, play.frame())
            apply(next, next.clips.at(-1)?.id)
          }
        }}
      />
      <Tool
        icon={Copy01Icon}
        label={t('duplicate')}
        disabled={locked}
        action={() => {
          if (c) {
            const next = duplicate(doc, c)
            apply(next, next.clips.at(-1)?.id)
          }
        }}
      />
      <Tool
        icon={Delete02Icon}
        label={
          multiple
            ? t('removeClips', { count: clips.ids.size })
            : t(magnetic && c?.track === 'main' ? 'magneticDelete' : 'delete')
        }
        disabled={locked || clips.locked}
        action={() => clips.remove(magnetic)}
      />
      {multiple ? (
        <Tool
          icon={Layers01Icon}
          label={t(clips.grouped ? 'ungroupClips' : 'groupClips')}
          active={clips.grouped}
          disabled={clips.locked}
          action={clips.group}
        />
      ) : original ? (
        <Tool
          icon={Link01Icon}
          label={t('restoreSound')}
          disabled={locked || clipLocked(doc, original)}
          action={() => c && apply(reattach(doc, c, original), original.id)}
        />
      ) : (
        <Tool
          icon={VolumeOffIcon}
          label={t('detach')}
          disabled={
            locked ||
            !c?.asset ||
            doc.assets.find((a) => a.id === c.asset)?.kind !== 'video' ||
            c.muted ||
            doc.locked.includes('voice') ||
            c.track === 'voice'
          }
          action={() => {
            if (!c) return
            const next = detach(doc, c)
            apply(next, next.clips.at(-1)?.id)
          }}
        />
      )}
      <Tool
        icon={Bookmark01Icon}
        label={t('toggleMarker')}
        disabled={!doc.clips.length}
        action={() => apply(toggleMarker(doc, play.frame()))}
      />
      <i />
      <Tool
        icon={TextIcon}
        label={t('addTitle')}
        disabled={doc.locked.includes('title')}
        action={() => insertText('title')}
      />
      <Tool
        icon={SubtitleIcon}
        label={t('addSubtitle')}
        disabled={doc.locked.includes('subtitle')}
        action={() => insertText('subtitle')}
      />
      <SceneMenu />
      <Tool
        icon={TextCreationIcon}
        label={t('script')}
        action={script}
        disabled={doc.locked.includes('main')}
      />
      {c && c.track !== 'main' && (
        <Tool
          icon={Link01Icon}
          label={t('follow')}
          disabled={locked}
          active={!!c.shot}
          action={() =>
            change({
              shot: c.shot
                ? undefined
                : doc.clips.find(
                    (x) => x.track === 'main' && x.start <= c.start && c.start < end(x),
                  )?.shot,
            })
          }
        />
      )}
      <div className="kv-zoom">
        <TimelineIssues />
        <span className="kv-shot-count text-secondary tabular-nums">
          {t('shotCount', { count: shotCount })}
        </span>
        <Tool
          icon={ArrangeIcon}
          label={t('magnetic')}
          active={magnetic}
          action={() => settings.setState({ magnetic: !magnetic })}
        />
        <Tool
          icon={MagnetIcon}
          label={t('snap')}
          active={snap}
          action={() => settings.setState({ snap: !snap })}
        />
        <Tool
          icon={MinusSignIcon}
          label={t('out')}
          disabled={zoom <= 0.25}
          action={() => setZoom(zoom / 2)}
        />
        <MediaRange
          className="kv-zoom-range"
          min={-2}
          max={5}
          step={0.1}
          value={Math.log2(zoom)}
          aria-label={t('zoomTimeline')}
          aria-valuetext={Math.round(zoom * 100) + '%'}
          onChange={(event) => setZoom(2 ** event.currentTarget.valueAsNumber)}
        />
        <Tool
          icon={Add01Icon}
          label={t('in')}
          disabled={zoom >= 32}
          action={() => setZoom(zoom * 2)}
        />
        <button
          type="button"
          className="min-w-10 rounded-md text-small text-secondary tabular-nums focus-ring"
          onClick={fit}
          title={t('fitTimeline')}
          aria-label={t('fitTimeline')}
        >
          {zoom === 1 ? t('fitShort') : Math.round(zoom * 100) + '%'}
        </button>
      </div>
    </div>
  )
}
