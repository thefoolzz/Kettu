import { useState, useRef, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import { resourceName, type VideoResource } from '@shared/video/catalog'
import { categoryName, matchesResource } from '@shared/video/catalog-defaults'
import { Delete02Icon } from '@hugeicons/core-free-icons'
import { clipLocked, isSound, type VideoClip } from '@shared/video'
import { editClip } from '@shared/video/edit'
import { end, mainClips } from '@shared/video/timing'
import { GRADE_KEYS, MAX_EFFECTS, visualFields } from '@shared/video/visual-catalog'
import { Button } from '@renderer/components/ui/button'
import { GlideList } from '@renderer/components/glide-list'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import landscape from '@renderer/assets/onboarding/scene-self-hosted-day.webp'
import { useInView } from '../use-in-view'
import {
  ClipSample,
  Favorite,
  ResourceHeader,
  ResourcePreview,
  ResourceLoading,
} from './resource-controls'
import { useSampleTime } from './use-preview-timing'
import { useResources, type ResourceFilter } from './state/resources'
import { Choice, Tool } from './controls'
import { useWorkspace } from './context'
import { useSavedGrades } from './state/saved-grades'
import { VisualFrame } from './visual-frame'
import './resources.css'

type Item = Extract<VideoResource, { kind: 'effect' | 'filter' }>

function Sample({
  clip,
  artwork,
  hover,
}: {
  clip: Pick<VideoClip, 'effects' | 'grade'>
  artwork: ReactNode
  hover: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const visible = useInView(box)
  const elapsed = useSampleTime(visible && hover && !!clip.effects)
  const frame = elapsed === null ? 22 : (elapsed % 2) * 30
  return (
    <div className="kv-media-visual kv-fx-preview" ref={box} aria-hidden>
      {visible && (
        <div>
          <VisualFrame clip={{ ...clip, duration: 60 }} frame={frame} fps={30}>
            {artwork}
          </VisualFrame>
        </div>
      )}
    </div>
  )
}

function VisualTile({
  item,
  artwork,
  active,
  apply,
  allowed,
  saved,
  toggle,
}: {
  item: Item
  artwork: ReactNode
  active: boolean
  allowed: boolean
  apply: () => void
  saved: boolean
  toggle: () => void
}) {
  const { i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [hover, set] = useState(false)
  const label = resourceName(item, i18n.language)
  const clip = item.kind === 'filter' ? { grade: item.params } : { effects: [item.params] }
  return (
    <div className="kv-cut-tile">
      <button
        className="kv-media-tile focus-ring"
        title={label}
        aria-pressed={active}
        disabled={!allowed}
        onClick={apply}
        onPointerEnter={() => set(true)}
        onPointerLeave={() => set(false)}
        onFocus={() => set(true)}
        onBlur={() => set(false)}
      >
        <ResourcePreview item={item} hover={hover}>
          <Sample clip={clip} artwork={artwork} hover={hover} />
        </ResourcePreview>
        <span className="block w-full truncate">{label}</span>
      </button>
      <Favorite saved={saved} toggle={toggle} />
    </div>
  )
}

export function VisualPanel({ kind, close }: { kind: 'effects' | 'filters'; close: () => void }) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, play, selected, apply, inspectVisual, referenceTemplate, catalog, catalogStatus } =
    useWorkspace()
  const [query, search] = useState('')
  const [filter, pick] = useState<ResourceFilter>('all')
  const [group, choose] = useState('all')
  const resources = useResources(kind)
  const { entries, save } = useSavedGrades()
  const at = useStore(play.store, (s) => (s.playing ? -1 : s.frame))
  const focused = selected ?? mainClips(doc).find((c) => at >= c.start && at < end(c))
  const target =
    focused && !isSound(focused.track) && !doc.hidden?.includes(focused.track) ? focused : undefined
  const locked = !target || clipLocked(doc, target)
  const disabled = locked || (kind === 'effects' && (target?.effects?.length ?? 0) >= MAX_EFFECTS)
  const type = kind === 'effects' ? 'effect' : 'filter'
  const library = catalog.filter((item): item is Item => item.kind === type)
  const groups = [...new Set(library.map((item) => item.category))]
  const items = resources
    .filter(library, filter)
    .filter((item) => (group === 'all' || item.category === group) && matchesResource(item, query))
  const saved =
    kind === 'filters' && filter === 'all'
      ? entries.filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
      : []
  const frame =
    target && (at < target.start || at >= end(target))
      ? target.start + Math.floor(target.duration / 2)
      : at
  const artwork = <ClipSample clip={target} frame={frame} fallback={landscape} />
  function commit(fields: Partial<VideoClip>) {
    if (!target || locked) return false
    const frame = play.frame()
    if (!apply(editClip(doc, target, fields), target.id)) return false
    const middle = target.start + Math.floor(target.duration / 2)
    play.showPoster(frame > target.start && frame < end(target) ? frame : middle, target.start)
    inspectVisual(target.id, kind === 'filters' ? 'grade' : 'effects')
    return true
  }
  function add(item: Item) {
    if (!target || disabled) return
    const fields =
      item.kind === 'filter'
        ? { grade: item.params }
        : visualFields(target, { op: 'effect', clip: target.id, set: item.params })
    if (typeof fields === 'string' || !commit(fields)) return
    resources.remember(item)
  }
  const selectedFx = target?.effects?.at(-1)
  const current =
    library.find((item) =>
      item.kind === 'filter'
        ? !!target?.grade && GRADE_KEYS.every((key) => item.params[key] === target.grade?.[key])
        : selectedFx?.kind === item.params.kind && selectedFx.strength === item.params.strength,
    ) ?? library.find((item) => item.kind === 'effect' && selectedFx?.kind === item.params.kind)
  function ask(item: Item) {
    if (!target) return
    const index = (target.effects?.length ?? 0) - 1
    if (item.kind === 'effect' && selectedFx)
      referenceTemplate({ op: 'effect', clip: target.id, index, set: selectedFx })
    if (item.kind === 'filter')
      referenceTemplate({ op: 'set', clip: target.id, set: { grade: item.params } })
  }
  return (
    <aside className="kv-media kv-resources">
      <ResourceHeader
        title={t(kind === 'effects' ? 'effectsLibrary' : 'filtersLibrary')}
        {...{ close, query, search, filter, pick, library }}
      />
      {(kind === 'effects' || groups.length > 1) && (
        <div className="kv-heading mt-2">
          <Choice
            label={t('allGroups')}
            value={group}
            items={['all', ...groups]}
            display={(g) => (g === 'all' ? t('allGroups') : categoryName(type, g, i18n.language))}
            onChange={choose}
          />
          <span className="min-w-0 flex-1 truncate text-right text-secondary text-small">
            {target?.scene?.title ||
              target?.text ||
              doc.assets.find((a) => a.id === target?.asset)?.name}
          </span>
        </div>
      )}
      {disabled && (
        <p className="kv-info">{t(!target ? 'fxFocus' : locked ? 'locked' : 'fxLimit')}</p>
      )}
      <div className="kv-media-scroll">
        {saved.length > 0 && (
          <>
            <b className="text-small">{t('fxSaved')}</b>
            <GlideList rows=".kv-cut-tile" className="kv-media-grid">
              {saved.map(({ name, grade }) => (
                <div key={name} className="kv-cut-tile">
                  <button
                    className="kv-media-tile focus-ring"
                    disabled={locked}
                    onClick={() => commit({ grade })}
                  >
                    <Sample clip={{ grade }} artwork={artwork} hover={false} />
                    <span className="block w-full truncate">{name}</span>
                  </button>
                  <Tool icon={Delete02Icon} label={t('delete')} action={() => save(name)} />
                </div>
              ))}
            </GlideList>
          </>
        )}
        {catalogStatus === 'loading' ? (
          <ResourceLoading />
        ) : items.length ? (
          <GlideList rows=".kv-cut-tile" className="kv-media-grid">
            {items.map((item) => (
              <VisualTile
                key={item.id}
                item={item}
                artwork={artwork}
                active={item.id === current?.id}
                allowed={!disabled}
                apply={() => add(item)}
                saved={resources.favorites.includes(item.id)}
                toggle={() => resources.toggle(item)}
              />
            ))}
          </GlideList>
        ) : (
          !saved.length && (
            <Empty>
              <EmptyTitle>{t('resourceEmpty')}</EmptyTitle>
            </Empty>
          )
        )}
      </div>
      {current && target && (
        <Button size="sm" variant="outline" disabled={locked} onClick={() => ask(current)}>
          <span className="truncate">
            {t('templateAI')} · {resourceName(current, i18n.language)}
          </span>
        </Button>
      )}
    </aside>
  )
}
