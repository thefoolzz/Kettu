import { useEffect, useState } from 'react'
import { useDraggable } from '@dnd-kit/react'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Image01Icon,
  Film01Icon,
  MusicNote01Icon,
  Add01Icon,
  SubtitleIcon,
  FolderOpenIcon,
  Cancel01Icon,
} from '@hugeicons/core-free-icons'
import { clipLocked, isSound, isText, type VideoAsset } from '@shared/video'
import type { LibraryItem, VideoApi } from '@shared/video-api'
import { GlideList } from '@renderer/components/glide-list'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyTitle, EmptyDescription } from '@renderer/components/ui/empty'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Tool } from './controls'
import { useWorkspace } from './context'
import { LibraryPreview } from './library-preview'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { insertionPoint } from '@shared/video/operations'
import { Waveform } from './waveform'

type Category = 'all' | 'visual' | 'audio'

function MediaTile({
  asset,
  selected,
  draggable,
  toggle,
}: {
  asset: VideoAsset
  selected: boolean
  draggable: boolean
  toggle: () => void
}) {
  const { doc, sources, posters, peaks } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const valid = !!sources[asset.id]
  const { ref, isDragging } = useDraggable({
    id: 'media:' + asset.id,
    data: { assetId: asset.id },
    disabled: !valid || !draggable,
  })
  return (
    <button
      ref={ref}
      className="kv-media-tile focus-ring"
      title={asset.name}
      type="button"
      aria-pressed={selected}
      data-dragging={isDragging || undefined}
      data-draggable={(valid && draggable) || undefined}
      onClick={toggle}
    >
      <span className="kv-media-visual" data-kind={asset.kind}>
        {posters[asset.id] ? (
          <img loading="lazy" src={posters[asset.id]} alt="" draggable={false} />
        ) : asset.kind === 'audio' && asset.frames && peaks[asset.id] ? (
          <Waveform data={peaks[asset.id]} frames={asset.frames} />
        ) : (
          <HugeiconsIcon
            icon={
              asset.kind === 'audio'
                ? MusicNote01Icon
                : asset.kind === 'image'
                  ? Image01Icon
                  : Film01Icon
            }
            size={20}
            strokeWidth={1.9}
          />
        )}
        <span>
          {!valid
            ? t('missing')
            : asset.frames
              ? (asset.frames / doc.fps).toFixed(1) + 's'
              : t('still')}
        </span>
      </span>
      <span className="w-full truncate">{asset.name}</span>
    </button>
  )
}

function MediaActions({
  asset,
  local,
  relink,
}: {
  asset: VideoAsset
  local?: VideoApi
  relink: (key: string) => void
}) {
  const { doc, sources, selected, placeAsset, play } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const src = sources[asset.id]
  const audio = asset.kind === 'audio'
  const replace = selected && !isText(selected.track) && isSound(selected.track) === audio
  return (
    <div className="kv-media-actions">
      <b className="w-full truncate" title={asset.name}>
        {asset.name}
      </b>
      {src && audio && <audio controls src={src} className="h-9 w-full" />}
      {src && asset.kind === 'video' && (
        <video controls src={src} className="max-h-32 w-full rounded-md" />
      )}
      {asset.receipt && (
        <small className="w-full truncate" title={asset.receipt}>
          {t('receipt')} {asset.receipt}
        </small>
      )}
      {!src && asset.key && local && (
        <Button size="xs" onClick={() => relink(asset.key!)}>
          {t('relink')}
        </Button>
      )}
      {replace && (
        <Button
          size="xs"
          disabled={!src || clipLocked(doc, selected)}
          onClick={() => placeAsset(asset, 'replace')}
        >
          {t('swap')}
        </Button>
      )}
      {!audio && (
        <Button
          size="xs"
          variant="secondary"
          disabled={!src || doc.locked.includes('main')}
          onClick={() => placeAsset(asset, 'main', insertionPoint(doc, play.frame()))}
        >
          {t('insertAt')}
        </Button>
      )}
      {(audio ? (['voice', 'sfx', 'music'] as const) : (['main', 'overlay'] as const)).map(
        (track) => (
          <Button
            size="xs"
            key={track}
            variant="outline"
            disabled={!src || doc.locked.includes(track)}
            onClick={() => placeAsset(asset, track)}
          >
            <HugeiconsIcon icon={Add01Icon} strokeWidth={1.9} size={12} />
            {t(`tracks.${track}`)}
          </Button>
        ),
      )}
    </div>
  )
}

export function MediaPanel({
  draggable,
  local,
  reuse,
  relink,
  srt,
  close,
}: {
  draggable: boolean
  local?: VideoApi
  reuse: (key: string) => void
  relink: (key: string) => void
  srt: () => void
  close: () => void
}) {
  const { doc, id, importMedia } = useWorkspace()
  const [category, setCategory] = useState<Category>('all')
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [items, list] = useState<LibraryItem[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  const [open, show] = useState<string>()
  useEffect(() => {
    if (!local) return
    let live = true
    void local.library(id).then(
      (found) => {
        if (live) list(found)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [id, local, doc.assets, attempt])
  const included = (a: LibraryItem | VideoAsset) =>
    category === 'all' || (a.kind === 'audio') === (category === 'audio')
  const assets = doc.assets.filter(included)
  const selected = assets.find((a) => a.id === open)
  const rest = items?.filter(included).filter((i) => !doc.assets.some((a) => a.key === i.key))
  return (
    <aside className="kv-media">
      <div className="kv-heading">
        <b>{t('media')}</b>
        <span className="flex-1" />
        <Tool icon={Cancel01Icon} label={t('close')} action={close} />
      </div>
      <div className="flex items-center gap-1 py-2">
        <Tool
          icon={FolderOpenIcon}
          label={t('import')}
          action={importMedia}
          disabled={!local}
          primary
        >
          {t('import')}
        </Tool>
        <Tool
          icon={SubtitleIcon}
          label={t('srt')}
          action={srt}
          disabled={doc.locked.includes('subtitle')}
        />
      </div>
      <SegmentedControl<Category>
        aria-label={t('media')}
        size="small"
        value={category}
        segments={[
          { value: 'all', label: t('allMedia') },
          { value: 'visual', label: t('visualTab') },
          { value: 'audio', label: t('audioTab') },
        ]}
        onChange={(value) => {
          setCategory(value)
          show(undefined)
        }}
      />
      <div className="kv-media-scroll">
        <GlideList rows=".kv-media-tile" className="kv-media-grid">
          {assets.map((asset) => (
            <MediaTile
              key={asset.id}
              asset={asset}
              draggable={draggable}
              selected={selected === asset}
              toggle={() => show(selected === asset ? undefined : asset.id)}
            />
          ))}
        </GlideList>
        <GlideList rows=".kv-item">
          {!!rest?.length && (
            <div className="kv-heading">
              <b>{t('library')}</b>
            </div>
          )}
          {rest?.map((item) => (
            <button
              key={item.key}
              className="kv-item"
              onClick={() => reuse(item.key)}
              title={item.name}
            >
              {local && <LibraryPreview id={id} item={item} local={local} />}
              <span className="flex-1 truncate">{item.name}</span>
              <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={1.9} />
            </button>
          ))}
        </GlideList>
        {failed ? (
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setFailed(false)
              retry(attempt + 1)
            }}
          >
            {t('retry')}
          </Button>
        ) : !items && local ? (
          <Skeleton className="h-14 w-full" />
        ) : (
          !assets.length &&
          !rest?.length && (
            <Empty className="px-0">
              <EmptyTitle>{t('noMedia')}</EmptyTitle>
              <EmptyDescription>{t('managed')}</EmptyDescription>
            </Empty>
          )
        )}
      </div>
      {selected && (
        <MediaActions key={selected.id} asset={selected} local={local} relink={relink} />
      )}
    </aside>
  )
}
