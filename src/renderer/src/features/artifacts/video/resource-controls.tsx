import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useReducedMotionConfig } from 'motion/react'
import { ArrowReloadHorizontalIcon, Cancel01Icon, StarIcon } from '@hugeicons/core-free-icons'
import { COLLECTIONS, type VideoResource } from '@shared/video/catalog'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useInView } from '../use-in-view'
import { VIDEO_PALETTE, type VideoClip } from '@shared/video'
import { clamp, playbackRate } from '@shared/video/timing'
import { Input } from '@renderer/components/ui/input'
import { Tool, Choice } from './controls'
import { filmstripFrame, useWorkspace } from './context'
import { SceneArtwork } from './scene-artwork'
import type { ResourceFilter } from './state/resources'

/** Share the filmstrip samples across tiles instead of mounting a decoder on every card. */
export function ClipSample({
  clip,
  frame,
  fallback,
}: {
  clip: VideoClip | undefined
  frame: number
  fallback: string
}) {
  const { doc, posters, stills } = useWorkspace()
  if (clip?.scene) return <SceneArtwork scene={clip.scene} />
  if (clip?.text) {
    return (
      <div className="kv-type-preview kv-sample-title">
        <b style={{ color: VIDEO_PALETTE[clip.ink ?? 'light'] }}>{clip.text}</b>
      </div>
    )
  }
  let src = fallback
  if (clip?.asset) {
    const asset = doc.assets.find((item) => item.id === clip.asset)
    const frames = stills[clip.asset]
    src = posters[clip.asset] ?? src
    if (asset) {
      const local = clamp(frame - clip.start, 0, clip.duration - 1)
      const source = (clip.trim ?? 0) + local * playbackRate(clip)
      src = filmstripFrame(asset, frames, source) ?? src
    }
  }
  return <img loading="lazy" draggable={false} src={src} alt="" />
}

export function Favorite({ saved, toggle }: { saved: boolean; toggle: () => void }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <Tool
      icon={StarIcon}
      label={t(saved ? 'resourceUnsave' : 'resourceSave')}
      active={saved}
      action={toggle}
    />
  )
}

export function ResourceSelect({
  filter,
  pick,
  library = [],
}: {
  filter: ResourceFilter
  pick: (value: ResourceFilter) => void
  library?: VideoResource[]
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const names = {
    all: t('resourceAll'),
    recent: t('resourceRecent'),
    favorites: t('resourceSaved'),
    featured: t('resourceFeatured'),
    popular: t('resourcePopular'),
    new: t('resourceNew'),
    seasonal: t('resourceSeasonal'),
  }
  const items: ResourceFilter[] = ['all', 'favorites', 'recent']
  for (const group of COLLECTIONS) {
    if (
      group !== 'standard' &&
      (group === filter || library.some((item) => item.collection === group))
    )
      items.push(group)
  }
  return (
    <Choice
      label={t('resourceAll')}
      value={filter}
      items={items}
      display={(v) => names[v]}
      onChange={pick}
    />
  )
}

export function LibrarySearch({
  query,
  search,
  placeholder,
  online,
}: {
  query: string
  search: (s: string) => void
  placeholder: string
  online: boolean
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { catalogStatus, refreshing, refreshCatalog } = useWorkspace()
  const messages = {
    cached: 'resourceCached',
    bundled: 'resourceBundled',
    unavailable: 'resourceUnavailable',
  } as const
  return (
    <>
      <div className="mt-2 flex shrink-0 items-center gap-1">
        <Input
          type="search"
          className="min-w-0 flex-1"
          maxLength={80}
          placeholder={placeholder}
          aria-label={placeholder}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {online && refreshCatalog && (
          <Tool
            icon={ArrowReloadHorizontalIcon}
            label={t('resourceRefresh')}
            action={refreshCatalog}
            disabled={refreshing}
          />
        )}
      </div>
      {online && catalogStatus !== 'online' && catalogStatus !== 'loading' && (
        <small role="status" className="mt-1 truncate text-secondary">
          {t(messages[catalogStatus])}
        </small>
      )}
    </>
  )
}

export function ResourceLoading() {
  return (
    <div className="kv-media-grid" aria-busy>
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="aspect-video" />
      ))}
    </div>
  )
}

function usePreviewUrl(item: VideoResource, slot: 'cover' | 'preview', active: boolean) {
  const [loaded, setLoaded] = useState<{ digest: string; url: string }>()
  const digest = item.files[slot]?.digest
  const { kind, id, version } = item
  useEffect(() => {
    if (!active || !digest || digest === loaded?.digest) return
    let live = true
    void window.kettu.video
      ?.resource({ kind, id, version }, slot)
      .then((url) => {
        if (live) setLoaded({ digest, url })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [active, digest, kind, id, version, slot, loaded])
  return loaded?.digest === digest ? loaded?.url : undefined
}

function MediaPreview({ item, hover, children }: PreviewProps) {
  const ref = useRef<HTMLDivElement>(null)
  const visible = useInView(ref)
  const reduced = useReducedMotionConfig()
  const playing = visible && hover && !reduced
  const cover = usePreviewUrl(item, 'cover', visible)
  const video = usePreviewUrl(item, 'preview', playing)
  const [failed, setFailed] = useState('')
  return (
    <div ref={ref} className="kv-media-visual" aria-hidden>
      {playing && video && video !== failed ? (
        <video
          className="absolute inset-0 size-full object-cover"
          src={video}
          poster={cover}
          autoPlay
          muted
          loop
          playsInline
          onError={() => setFailed(video)}
        />
      ) : cover && cover !== failed ? (
        <img loading="lazy" draggable={false} src={cover} alt="" onError={() => setFailed(cover)} />
      ) : (
        children
      )}
    </div>
  )
}
interface PreviewProps {
  item: VideoResource
  hover: boolean
  children: ReactNode
}
export function ResourcePreview(props: PreviewProps) {
  const { files } = props.item
  return files.cover || files.preview ? <MediaPreview {...props} /> : props.children
}

export function ResourceHeader({
  title,
  close,
  query,
  search,
  filter,
  pick,
  showFilter = true,
  library,
}: {
  title: string
  close: () => void
  query: string
  search: (s: string) => void
  filter: ResourceFilter
  pick: (value: ResourceFilter) => void
  showFilter?: boolean
  library?: VideoResource[]
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <>
      <div className="kv-heading">
        <b className="flex-1 truncate">{title}</b>
        {showFilter && <ResourceSelect filter={filter} pick={pick} library={library} />}
        <Tool icon={Cancel01Icon} label={t('close')} action={close} />
      </div>
      <LibrarySearch
        placeholder={t('resourceSearch')}
        query={query}
        search={search}
        online={!!library && showFilter}
      />
    </>
  )
}
