import { useRef, useLayoutEffect, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { DragDropProvider, type DragEndEvent } from '@dnd-kit/react'
import { isSortable, useSortable } from '@dnd-kit/react/sortable'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { TextIcon, ArrowUp01Icon, ArrowDown01Icon, Link01Icon } from '@hugeicons/core-free-icons'
import { clipLocked, videoTime, type VideoAsset, type VideoClip } from '@shared/video'
import { add, end, moveShot, shots } from '@shared/video/operations'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { GlideList } from '@renderer/components/glide-list'
import { tabSensors } from '@renderer/components/tab-sensors'
import { useInView } from '../use-in-view'
import { SceneArtwork } from './scene-artwork'
import { Tool } from './controls'
import { useWorkspace } from './context'

export function ShotThumbnail({
  asset,
  scene,
  index,
  trim,
}: {
  asset?: VideoAsset
  scene?: VideoClip['scene']
  index: number
  trim: number
}) {
  const { doc, posters, sources, stills } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const box = useRef<HTMLSpanElement>(null)
  const visible = useInView(box)
  const frames = asset && stills[asset.id]
  const poster =
    frames && asset.frames
      ? frames[Math.min(frames.length - 1, Math.floor((trim / asset.frames) * frames.length))]
      : asset && posters[asset.id]
  const source = asset && sources[asset.id]
  // A visible shot can show its video while the host samples the filmstrip.
  return (
    <span className="kv-thumb" ref={box}>
      {scene ? (
        visible && <SceneArtwork scene={scene} />
      ) : poster ? (
        <img loading="lazy" src={poster} draggable={false} alt="" />
      ) : source && asset?.kind === 'video' ? (
        visible && (
          <video
            aria-hidden="true"
            muted
            playsInline
            preload="metadata"
            src={source + '#t=' + trim / doc.fps}
          />
        )
      ) : (
        t(asset ? 'missing' : 'missingShot')
      )}
      <span>{String(index + 1).padStart(2, '0')}</span>
    </span>
  )
}

function SortableShot({
  children,
  content,
  select,
  index,
  id,
  disabled,
  active,
}: {
  children: ReactNode
  content: ReactNode
  select: () => void
  index: number
  id: string
  disabled: boolean
  active: boolean
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { ref, handleRef, isDragging } = useSortable({ id, index, disabled })
  return (
    <div
      ref={ref}
      className="kv-shot"
      data-active={active || undefined}
      data-dragging={isDragging || undefined}
      data-sortable={!disabled || undefined}
      title={disabled ? undefined : t('sortShot')}
    >
      <button
        ref={handleRef}
        type="button"
        className="flex w-full min-w-0 flex-col gap-1 rounded-lg text-left focus-ring"
        aria-pressed={active}
        onClick={select}
      >
        {content}
      </button>
      {children}
    </div>
  )
}

export function ShotList({
  newScript,

  historyControls,
}: {
  newScript: () => void

  historyControls: ReactNode
}) {
  const { doc, selected, apply, select, play } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const list = shots(doc)
  const assets = new Map(doc.assets.map((asset) => [asset.id, asset]))
  const layers = new Map<string, VideoClip[]>()
  for (const clip of doc.clips) {
    if (!clip.shot || clip.track === 'main') continue
    const group = layers.get(clip.shot) ?? []
    group.push(clip)
    layers.set(clip.shot, group)
  }
  const area = useRef<HTMLElement>(null)
  const selectedIndex = useStore(play.store, ({ frame }) =>
    list.findLastIndex((s) => s.start <= frame && frame < s.end),
  )
  useLayoutEffect(() => {
    area.current
      ?.querySelector('.kv-shot[data-active]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected?.shot, selectedIndex])
  function reorder(event: DragEndEvent) {
    const source = event.operation.source
    if (event.canceled || !isSortable(source)) return
    const { initialIndex, index } = source
    const shot = list[initialIndex]?.first
    if (!shot?.shot || initialIndex === index) return
    apply(moveShot(doc, shot.shot, index - initialIndex), shot.id)
  }
  function card(c: VideoClip, index: number, through: number, pieces: number) {
    const a = c.asset ? assets.get(c.asset) : undefined
    const linked = layers.get(c.shot!) ?? []
    const cross = linked.some((x) => x.start < c.start || end(x) > through)
    return (
      <SortableShot
        key={c.id}
        index={index}
        id={c.id}
        disabled={list.length < 2 || clipLocked(doc, c)}
        active={index === selectedIndex}
        select={() => select(c)}
        content={
          <>
            <ShotThumbnail scene={c.scene} asset={a} index={index} trim={c.trim ?? 0} />
            <span className="w-full truncate tabular-nums">
              {t('shotName', { n: index + 1 })} · {videoTime(c.start, doc.fps).slice(0, -3)}
            </span>
            <b className="w-full truncate font-medium">
              {c.scene?.title || c.prompt || a?.name || t(c.scene?.kind ?? 'blank')}
            </b>
            <span className="w-full truncate text-muted-foreground">
              {c.narration || t('silent')}
            </span>
          </>
        }
      >
        <div className="kv-heading" data-kc-action="">
          <span className="flex-1 truncate tabular-nums" title={t('pieces', { count: pieces })}>
            {((through - c.start) / doc.fps).toFixed(1)}s
          </span>
          {!!linked.length && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="xs" />}
                aria-label={t('linked') + ' ' + linked.length}
                className={cross ? 'text-warning' : 'text-secondary'}
                title={cross ? t('overrun') : t('linked')}
              >
                <HugeiconsIcon icon={Link01Icon} strokeWidth={1.9} size={14} />
                <span className="tabular-nums">{linked.length}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="max-w-72">
                {linked.map((item) => (
                  <DropdownMenuItem
                    key={item.id}
                    className={item.id === selected?.id ? 'bg-selected' : undefined}
                    onClick={() => select(item)}
                  >
                    <span className="shrink-0">{t(`tracks.${item.track}`)}</span>
                    <span className="min-w-0 flex-1 truncate text-secondary">
                      {item.scene?.title ||
                        item.text ||
                        (item.asset && assets.get(item.asset)?.name)}
                    </span>
                    <span className="shrink-0 text-small text-secondary tabular-nums">
                      {videoTime(item.start, doc.fps)}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Tool
            icon={ArrowUp01Icon}
            label={t('earlier')}
            disabled={!index || clipLocked(doc, c)}
            action={() => apply(moveShot(doc, c.shot!, -1), c.id)}
          />
          <Tool
            icon={ArrowDown01Icon}
            label={t('later')}
            disabled={index === list.length - 1 || clipLocked(doc, c)}
            action={() => apply(moveShot(doc, c.shot!, 1), c.id)}
          />
        </div>
      </SortableShot>
    )
  }
  return (
    <aside className="kv-shots" ref={area}>
      <div className="kv-heading">
        <b>{t('story')}</b>
        <span className="flex-1 text-secondary tabular-nums">{list.length}</span>
        {historyControls}
        <Tool
          icon={TextIcon}
          action={newScript}
          label={t('script')}
          disabled={doc.locked.includes('main')}
        />
      </div>
      <DragDropProvider sensors={tabSensors} onDragEnd={reorder}>
        <GlideList rows=".kv-shot" className="kv-story-list">
          {list.map((s, i) => card(s.first, i, s.end, s.pieces))}
        </GlideList>
      </DragDropProvider>
      <Button
        className="w-full"
        variant="outline"
        size="sm"
        disabled={doc.locked.includes('main')}
        onClick={() => {
          const next = add(doc, 'main', Math.max(0, ...list.map((x) => x.end)))
          apply(next, next.clips.at(-1)?.id)
        }}
      >
        {t('newShot')}
      </Button>
    </aside>
  )
}
