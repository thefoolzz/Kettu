import { useEffect, useMemo, useState } from 'react'
import { Delete02Icon } from '@hugeicons/core-free-icons'
import { useDraggable } from '@dnd-kit/react'
import { useTranslation } from 'react-i18next'
import { useReducedMotionConfig } from 'motion/react'
import { useStore } from 'zustand'
import { clipLocked } from '@shared/video'
import { mainClips } from '@shared/video/timing'
import { curve } from '@shared/video/animation'
import { transitionWindow } from '@shared/video/transitions'
import {
  TRANSITION_GROUPS,
  type TransitionGroup,
  type TransitionKind,
} from '@shared/video/transition-catalog'
import { nextLoopFrame } from '@renderer/lib/beat'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import day from '@renderer/assets/onboarding/scene-self-hosted-day.webp'
import night from '@renderer/assets/onboarding/scene-account-night.webp'
import { useWorkspace } from './context'
import { useCut } from './use-cut'
import type { ResourceFilter } from './state/resources'
import { Favorite, ResourceHeader } from './resource-controls'
import { Choice, Tool } from './controls'
import { transitionStyle } from './transition-style'
import './resources.css'

const items = Object.entries(TRANSITION_GROUPS).flatMap(([group, kinds]) =>
  kinds.map((id) => ({ id, group: group as TransitionGroup })),
)

function Swatch({ kind, animate }: { kind: TransitionKind; animate: boolean }) {
  const [tick, setTick] = useState(0.42)
  const reduced = useReducedMotionConfig()
  const play = !reduced && animate
  useEffect(() => {
    if (!play) return
    const start = performance.now()
    let cancel = nextLoopFrame(update)
    function update(now: number) {
      setTick(Math.min(1, Math.floor(((now - start) % 1550) / 33) / 30))
      cancel = nextLoopFrame(update)
    }
    return () => cancel()
  }, [play])
  const styles = transitionStyle(kind, curve(play ? tick : 0.42, 'smooth'), undefined, 65, 0.09)
  return (
    <div className="kv-media-visual kv-transition-sample" aria-hidden>
      <img loading="lazy" draggable={false} src={day} alt="" style={styles.previous} />
      <img loading="lazy" draggable={false} src={night} alt="" style={styles.incoming} />
      {styles.light && <i style={styles.light} />}
    </div>
  )
}

function Tile({
  kind,
  active,
  enabled,
  draggable,
  saved,
  toggle,
  apply,
}: {
  kind: TransitionKind
  active: boolean
  enabled: boolean
  draggable: boolean
  saved: boolean
  toggle: () => void
  apply: () => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [hover, setHover] = useState(false)
  const { ref, isDragging } = useDraggable({
    id: 'cut:' + kind,
    data: { transition: kind },
    disabled: !draggable,
  })
  const label = t(`cuts.${kind}`)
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
        <Swatch kind={kind} animate={hover && !isDragging} />
        <span className="w-full truncate">{label}</span>
      </button>
      <Favorite saved={saved} toggle={toggle} />
    </div>
  )
}

export function TransitionPanel({ close, timeline }: { close: () => void; timeline: boolean }) {
  const { doc, selected, play } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { resources, set } = useCut()
  const [query, search] = useState('')
  const [filter, pick] = useState<ResourceFilter>('all')
  const [group, choose] = useState<TransitionGroup | 'all'>('all')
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
  const dragging = timeline && cuts.some((c) => !clipLocked(doc, c))
  const list = resources
    .filter(items, filter)
    .filter(
      (item) =>
        (group === 'all' || group === item.group) &&
        [item.id, t(`cuts.${item.id}`), t(`cutGroups.${item.group}`)].some((label) =>
          label.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    )
  return (
    <aside className="kv-media kv-resources">
      <ResourceHeader title={t('transitionLibrary')} {...{ close, query, search, filter, pick }} />
      <div className="kv-heading mt-2">
        <Choice
          label={t('transition')}
          value={group}
          items={['all', ...(Object.keys(TRANSITION_GROUPS) as TransitionGroup[])]}
          display={(v) => (v === 'all' ? t('allGroups') : t(`cutGroups.${v}`))}
          onChange={choose}
        />
        <span className="flex-1 truncate text-right text-small text-secondary">
          {target &&
            t('cutTarget', {
              n: new Set(main.slice(0, main.indexOf(target) + 1).map((c) => c.shot)).size,
            })}
        </span>
      </div>
      {!allowed && <p className="kv-info">{target ? t('locked') : t('cutHint')}</p>}
      <div className="kv-media-scroll">
        {list.length ? (
          <GlideList rows=".kv-cut-tile" className="kv-media-grid">
            {list.map(({ id }) => (
              <Tile
                key={id}
                kind={id}
                active={target?.transition === id}
                enabled={allowed}
                draggable={dragging}
                saved={resources.favorites.includes(id)}
                toggle={() => resources.toggle(id)}
                apply={() => {
                  if (allowed) set({ transition: id }, target)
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
