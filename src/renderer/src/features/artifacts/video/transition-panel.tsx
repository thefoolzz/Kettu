import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Delete02Icon } from '@hugeicons/core-free-icons'
import { useDraggable } from '@dnd-kit/react'
import { useTranslation } from 'react-i18next'
import { resourceName, resourceRef, type TransitionResource } from '@shared/video/catalog'
import { categoryName, matchesResource } from '@shared/video/catalog-defaults'
import { useStore } from 'zustand'
import { clipLocked, type VideoClip } from '@shared/video'
import { mainClips } from '@shared/video/timing'
import { curve } from '@shared/video/animation'
import { transitionWindow } from '@shared/video/transitions'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import day from '@renderer/assets/onboarding/scene-self-hosted-day.webp'
import night from '@renderer/assets/onboarding/scene-account-night.webp'
import { useInView } from '../use-in-view'
import { useWorkspace } from './context'
import { useCut } from './use-cut'
import type { ResourceFilter } from './state/resources'
import {
  ClipSample,
  Favorite,
  ResourceHeader,
  ResourcePreview,
  ResourceLoading,
} from './resource-controls'
import { useSampleTime } from './use-preview-timing'
import { Choice, Tool } from './controls'
import { transitionStyle } from './transition-style'
import './resources.css'

type CutSample = { before: ReactNode; after: ReactNode; target?: VideoClip; hasText: boolean }

function Swatch({
  item,
  animate,
  sample,
}: {
  item: TransitionResource
  animate: boolean
  sample: CutSample
}) {
  const box = useRef<HTMLDivElement>(null)
  const visible = useInView(box)
  const elapsed = useSampleTime(visible && animate)
  const progress = elapsed === null ? 0.42 : Math.min(1, elapsed % 1.55)
  const current = item.params
  const kind = current.transition
  // Two overlapping titles obscure both shots in a paused crossfade.
  const showShots = elapsed !== null || !sample.hasText
  const styles = transitionStyle(
    kind,
    curve(progress, current?.transitionEase ?? 'smooth'),
    current?.transitionDirection,
    current?.transitionIntensity,
    0.09,
  )
  return (
    <div ref={box} className="kv-media-visual kv-transition-sample" aria-hidden>
      {visible && (
        <>
          <div style={styles.previous}>
            {showShots ? sample.before : <img src={day} draggable={false} alt="" />}
          </div>
          <div style={styles.incoming}>
            {showShots ? sample.after : <img src={night} draggable={false} alt="" />}
          </div>
          {styles.light && <i style={styles.light} />}
        </>
      )}
    </div>
  )
}

function Tile({
  item,
  active,
  sample,
  enabled,
  draggable,
  saved,
  toggle,
  apply,
}: {
  item: TransitionResource
  active: boolean
  sample: CutSample
  enabled: boolean
  draggable: boolean
  saved: boolean
  toggle: () => void
  apply: () => void
}) {
  const { i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [hover, setHover] = useState(false)
  const { ref, isDragging } = useDraggable({
    id: 'cut:' + item.id,
    data: { transition: resourceRef(item) },
    disabled: !draggable,
  })
  const label = resourceName(item, i18n.language)
  return (
    <div className="kv-cut-tile">
      <button
        type="button"
        ref={draggable ? ref : undefined}
        data-dragging={isDragging || undefined}
        data-draggable={draggable || undefined}
        aria-pressed={active}
        aria-disabled={!enabled && !draggable}
        disabled={!enabled && !draggable}
        className="kv-media-tile focus-ring"
        title={label}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onClick={apply}
      >
        <ResourcePreview item={item} hover={hover && !isDragging}>
          <Swatch item={item} animate={hover && !isDragging} sample={sample} />
        </ResourcePreview>
        <span className="w-full truncate">{label}</span>
      </button>
      <Favorite saved={saved} toggle={toggle} />
    </div>
  )
}

export function TransitionPanel({ close, timeline }: { close: () => void; timeline: boolean }) {
  const { doc, selected, play, catalogStatus } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { resources, set, items, current } = useCut()
  const [query, search] = useState('')
  const [filter, pick] = useState<ResourceFilter>('all')
  const [group, choose] = useState('all')
  const main = useMemo(() => mainClips(doc), [doc])
  const cuts = useMemo(
    () => main.filter((_, i) => transitionWindow(main, i, doc.fps).enabled),
    [main, doc.fps],
  )
  const closest = useStore(
    play.store,
    ({ frame }) => cuts.findLast((c) => c.start <= frame) ?? cuts[0],
  )
  const target =
    cuts.find(
      (c) => c.id === selected?.id || (selected?.track !== 'main' && selected?.shot === c.shot),
    ) ?? closest
  const allowed = !!target && !clipLocked(doc, target)
  const index = main.indexOf(target)
  const cut = target?.start ?? 0
  const sample = {
    target,
    hasText: !!(main[index - 1]?.scene || target?.scene),
    before: <ClipSample clip={main[index - 1]} frame={cut - 1} fallback={day} />,
    after: <ClipSample clip={target} frame={cut} fallback={night} />,
  }
  const dragging = timeline && cuts.some((c) => !clipLocked(doc, c))
  const chosen = target && current(target)
  const list = resources
    .filter(items, filter)
    .filter((item) => (group === 'all' || group === item.category) && matchesResource(item, query))
  return (
    <aside className="kv-media kv-resources">
      <ResourceHeader
        title={t('transitionLibrary')}
        library={items}
        {...{ close, query, search, filter, pick }}
      />
      <div className="kv-heading mt-2">
        <Choice
          label={t('transition')}
          value={group}
          items={['all', ...new Set(items.map((item) => item.category))]}
          display={(v) =>
            v === 'all' ? t('allGroups') : categoryName('transition', v, i18n.language)
          }
          onChange={choose}
        />
        <span className="flex-1 truncate text-right text-small text-secondary">
          {target &&
            t('cutTarget', {
              n: new Set(main.slice(0, index + 1).map((c) => c.shot)).size,
            })}
        </span>
      </div>
      {!allowed && <p className="kv-info">{target ? t('locked') : t('cutHint')}</p>}
      <div className="kv-media-scroll">
        {catalogStatus === 'loading' ? (
          <ResourceLoading />
        ) : list.length ? (
          <GlideList rows=".kv-cut-tile" className="kv-media-grid">
            {list.map((item) => (
              <Tile
                key={item.id}
                item={item}
                active={item === chosen}
                sample={sample}
                enabled={allowed}
                draggable={dragging}
                saved={resources.favorites.includes(item.id)}
                toggle={() => resources.toggle(item)}
                apply={() => {
                  if (allowed) set(item, target)
                }}
              />
            ))}
          </GlideList>
        ) : (
          <Empty>
            <EmptyTitle>{t('resourceEmpty')}</EmptyTitle>
          </Empty>
        )}
      </div>
      {target?.transition && target.transition !== 'none' && (
        <div className="kv-heading pt-2">
          <Tool
            icon={Delete02Icon}
            label={t('cutRemove')}
            disabled={!allowed}
            action={() => set({ transition: 'none' }, target)}
          />
          <Button
            size="sm"
            className="flex-1"
            disabled={!allowed || cuts.length < 2 || cuts.some((c) => clipLocked(doc, c))}
            onClick={() =>
              set(
                {
                  transition: target.transition!,
                  transitionFrames: target.transitionFrames ?? Math.round(doc.fps / 3),
                  transitionDirection: target.transitionDirection,
                  transitionEase: target.transitionEase,
                  transitionIntensity: target.transitionIntensity,
                },
                target,
                true,
              )
            }
          >
            {t('cutAll')}
          </Button>
        </div>
      )}
    </aside>
  )
}
