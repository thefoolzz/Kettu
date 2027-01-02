import { useMemo, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Add01Icon, ArrowRight01Icon, Search01Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { GlideList } from '@renderer/components/glide-list'
import { VIDEO_RATIOS, type VideoRatio } from '@shared/video'
import {
  FILM_STYLES,
  filmStyle,
  findTemplate,
  type FilmMotion,
} from '@shared/video/template-catalog'
import { videoLabels } from '@shared/video/resource-labels'
import {
  COLLECTIONS,
  RESOURCE_KINDS,
  resourceName,
  type ResourceKind,
  type ResourceRef,
  type VideoListing,
} from '@shared/video/catalog'
import { categoryName, matchesResource } from '@shared/video/catalog-defaults'
import { Alert, Choices, Metrics, Panel } from './display'
import { api } from './client'
import { useWords } from './words'
import { VideoEditor } from './video-editor'
import { Artwork, FilePreview } from './video-preview'
import { VideoSelect } from './video-select'

const pageSize = 12
const statuses = ['videoAllStates', 'videoLive', 'videoPending', 'videoDraft'] as const
const columns =
  'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-2 @3xl:grid-cols-[minmax(0,2.3fr)_minmax(0,1fr)_minmax(0,1fr)_repeat(3,minmax(0,0.65fr))_auto]'
function state(row: VideoListing) {
  if (!row.published) return 'videoDraft'
  return row.published === row.item.version ? 'videoLive' : 'videoPending'
}
function Status({ row }: { row: VideoListing }) {
  const { t } = useWords()
  const status = state(row)
  const color =
    status === 'videoLive'
      ? 'text-success'
      : status === 'videoPending'
        ? 'text-warning'
        : 'text-secondary'
  return (
    <span className={'inline-flex items-center gap-1.5 text-control ' + color}>
      <span className="size-1.5 rounded-full bg-current" />
      {t(status)}
    </span>
  )
}

export default function VideoAssets({
  rows,
  token,
  refresh,
  logout,
}: {
  rows: VideoListing[]
  token: string
  refresh: () => void
  logout: () => void
}) {
  const { t, word, i18n, number } = useWords()
  const locale = i18n.language
  const labels = videoLabels(locale)
  const [kind, setKind] = useState<ResourceKind | 'all'>('all')
  const [category, setCategory] = useState('')
  const [motion, setMotion] = useState<FilmMotion | ''>('')
  const [ratio, setRatio] = useState<VideoRatio | ''>('')
  const [collection, setCollection] = useState<(typeof COLLECTIONS)[number] | ''>('')
  const [status, setStatus] = useState<(typeof statuses)[number]>('videoAllStates')
  const [query, search] = useState('')
  const [page, setPage] = useState(0)
  const [editor, open] = useState<VideoListing | 'new'>()
  const [notice, inform] = useState('')
  const [error, fail] = useState('')
  const [importing, setImporting] = useState(false)
  const totals = useMemo(
    () =>
      rows.reduce(
        (sum, row) => ({
          live: sum.live + Number(!!row.published),
          uses: sum.uses + row.uses,
          favorites: sum.favorites + row.favorites,
          downloads: sum.downloads + row.downloads,
        }),
        { live: 0, uses: 0, favorites: 0, downloads: 0 },
      ),
    [rows],
  )
  const kinds = ['all', ...RESOURCE_KINDS] as const
  const choices = Object.fromEntries(
    kinds.map((key) => {
      const count = key === 'all' ? rows.length : rows.filter((r) => r.item.kind === key).length
      return [key, (key === 'all' ? t('all') : word('videoKind' + key)) + ' ' + number(count)]
    }),
  )
  const group = rows.filter(({ item }) => kind === 'all' || item.kind === kind)
  const categories = new Map(
    group.map(({ item }) => [item.category, categoryName(item.kind, item.category, locale)]),
  )
  const filtered = group.filter((row) => {
    if (row.item.kind === 'film' && (motion || ratio)) {
      const template = findTemplate(row.item.params.id)
      if (
        !template ||
        (motion && filmStyle(template, row.item.params.slots?.[0]) !== motion) ||
        (ratio && template.ratio !== ratio)
      )
        return false
    }
    return (
      (!category || row.item.category === category) &&
      (!collection || row.item.collection === collection) &&
      (status === 'videoAllStates' || state(row) === status) &&
      matchesResource(row.item, query)
    )
  })
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const current = Math.min(page, pages - 1)
  const visible = filtered.slice(current * pageSize, (current + 1) * pageSize)
  function reset(next: typeof kind = 'all') {
    setKind(next)
    setCategory('')
    setMotion('')
    setRatio('')
    setCollection('')
    setStatus('videoAllStates')
    setPage(0)
    search('')
  }
  async function seed() {
    setImporting(true)
    fail('')
    inform('')
    try {
      const { added } = await api<{ added: number }>('staff/video-assets', token, {
        action: 'seed',
      })
      inform(t('videoSeeded', { count: added }))
      refresh()
    } catch (err) {
      if (err instanceof Error && err.message === 'unauthorized') logout()
      else fail(err instanceof Error ? err.message : 'internal')
    } finally {
      setImporting(false)
    }
  }
  function saved(message: string, added?: ResourceRef) {
    open(undefined)
    if (added) {
      reset(added.kind)
      search(added.id)
    }
    inform(message)
    fail('')
    refresh()
  }
  const seedButton = (
    <Button
      variant={rows.length ? 'outline' : 'default'}
      disabled={importing}
      onClick={() => void seed()}
      title={t('videoSeedHint')}
    >
      {t(importing ? 'load' : 'videoSeed')}
    </Button>
  )
  return (
    <>
      {error && <Alert code={error} />}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl bg-success-tint px-3 py-2 text-success"
        >
          {notice}
          <Button size="sm" variant="ghost" onClick={() => inform('')}>
            {t('close')}
          </Button>
        </div>
      )}
      {rows.length ? (
        <>
          <Metrics
            items={[
              ['videoLive', number(totals.live) + ' / ' + number(rows.length)],
              ['videoUses', number(totals.uses)],
              ['videoFavorites', number(totals.favorites)],
              ['videoDownloads', number(totals.downloads)],
            ]}
          />
          <Panel>
            <div className="grid min-w-0 gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative min-w-48 flex-1">
                  <HugeiconsIcon
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-secondary"
                    icon={Search01Icon}
                    size={16}
                    strokeWidth={1.9}
                  />
                  <Input
                    className="pl-9"
                    type="search"
                    maxLength={100}
                    value={query}
                    placeholder={t('videoSearch')}
                    aria-label={t('videoSearch')}
                    onChange={(e) => {
                      search(e.target.value)
                      setPage(0)
                    }}
                  />
                </label>
                {seedButton}
                <Button onClick={() => open('new')}>
                  <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.9} />
                  {t('videoAdd')}
                </Button>
              </div>
              <Choices
                values={[...kinds]}
                active={kind}
                labels={choices}
                onChange={(v) => reset(v as typeof kind)}
              />
              <div className="flex flex-wrap items-center gap-2">
                <VideoSelect
                  label={t('videoCategory')}
                  items={['', ...categories.keys()]}
                  value={category}
                  display={(v) => categories.get(v) ?? t('videoAllCategories')}
                  change={(v) => {
                    setCategory(v)
                    setPage(0)
                  }}
                />
                {kind === 'film' && (
                  <>
                    <VideoSelect
                      label={labels.motionStyle}
                      items={['', ...FILM_STYLES] as const}
                      value={motion}
                      display={(v) => (v ? labels.motionStyles[v] : labels.allMotions)}
                      change={(v) => {
                        setMotion(v)
                        setPage(0)
                      }}
                    />
                    <VideoSelect
                      label={labels.ratio}
                      items={['', ...VIDEO_RATIOS] as const}
                      value={ratio}
                      display={(v) => v || labels.allRatios}
                      change={(v) => {
                        setRatio(v)
                        setPage(0)
                      }}
                    />
                  </>
                )}
                <VideoSelect
                  label={t('videoCollection')}
                  items={['', ...COLLECTIONS] as const}
                  value={collection}
                  display={(v) => (v ? word('videoGroup' + v) : t('videoAllCollections'))}
                  change={(v) => {
                    setCollection(v)
                    setPage(0)
                  }}
                />
                <VideoSelect
                  label={t('status')}
                  items={statuses}
                  value={status}
                  display={word}
                  change={(v) => {
                    setStatus(v)
                    setPage(0)
                  }}
                />
                {(category ||
                  motion ||
                  ratio ||
                  query ||
                  collection ||
                  status !== 'videoAllStates') && (
                  <Button variant="ghost" size="sm" onClick={() => reset(kind)}>
                    {t('reset')}
                  </Button>
                )}
                <span className="ml-auto text-control text-secondary tabular-nums">
                  {t('videoMatches', { count: filtered.length })}
                </span>
              </div>
              <div className="@container min-w-0">
                <div
                  className={columns + ' border-b border-default pb-2 text-control text-secondary'}
                >
                  <span>{t('videoName')}</span>
                  <span className="hidden @3xl:block">{t('videoCategory')}</span>
                  <span>{t('videoStatus')}</span>
                  {['videoUses', 'videoFavorites', 'videoDownloads'].map((key) => (
                    <span className="hidden truncate text-right @3xl:block" key={key}>
                      {word(key)}
                    </span>
                  ))}
                  <span className="size-4" />
                </div>
                <GlideList rows="button" className="grid gap-1 pt-1">
                  {visible.map((row) => {
                    const { item } = row
                    const category = categoryName(item.kind, item.category, locale)
                    const title = resourceName(item, locale)
                    return (
                      <button
                        type="button"
                        key={item.kind + item.id}
                        onClick={() => open(row)}
                        className={
                          columns +
                          ' focus-ring relative cursor-pointer rounded-lg py-2 text-left tabular-nums'
                        }
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden
                            className="relative isolate grid aspect-video w-16 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-secondary @xl:w-20"
                          >
                            {item.files.cover ? (
                              <FilePreview
                                key={item.files.cover.id}
                                slot="cover"
                                item={item}
                                token={token}
                                compact
                              />
                            ) : (
                              <Artwork item={item} />
                            )}
                          </span>
                          <span className="grid min-w-0 gap-1">
                            <span title={title} className="truncate font-medium">
                              {title}
                            </span>
                            <span className="truncate text-hint text-secondary">
                              {word('videoKind' + item.kind)} · v{item.version}
                              {item.premium && ' · ' + t('premium')}
                              <span className="@3xl:hidden"> · {category}</span>
                            </span>
                          </span>
                        </span>
                        <span className="hidden min-w-0 @3xl:grid">
                          <span className="truncate">{category}</span>
                          <span className="truncate text-hint text-secondary">
                            {word('videoGroup' + item.collection)}
                          </span>
                        </span>
                        <Status row={row} />
                        {(['uses', 'favorites', 'downloads'] as const).map((key) => (
                          <span className="hidden truncate text-right @3xl:block" key={key}>
                            {number(row[key])}
                          </span>
                        ))}
                        <HugeiconsIcon
                          icon={ArrowRight01Icon}
                          className="text-secondary"
                          size={16}
                          strokeWidth={1.9}
                        />
                      </button>
                    )
                  })}
                </GlideList>
                {visible.length === 0 && (
                  <Empty>
                    <EmptyTitle>{t('emptySearch')}</EmptyTitle>
                  </Empty>
                )}
              </div>
              {pages > 1 && (
                <div className="flex items-center justify-end gap-3 border-t border-default pt-3">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!current}
                    onClick={() => setPage(current - 1)}
                  >
                    {t('previous')}
                  </Button>
                  <span className="text-control tabular-nums">
                    {current + 1} / {pages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={current + 1 === pages}
                    onClick={() => setPage(current + 1)}
                  >
                    {t('next')}
                  </Button>
                </div>
              )}
            </div>
          </Panel>
        </>
      ) : (
        <Panel>
          <Empty>
            <EmptyTitle>{t('empty')}</EmptyTitle>
            <p className="max-w-md text-secondary">{t('videoSeedHint')}</p>
            <div className="flex flex-wrap gap-2">
              {seedButton}
              <Button variant="outline" onClick={() => open('new')}>
                {t('videoAdd')}
              </Button>
            </div>
          </Empty>
        </Panel>
      )}
      {editor && (
        <VideoEditor
          listing={editor === 'new' ? undefined : editor}
          kind={kind === 'all' ? 'film' : kind}
          token={token}
          saved={saved}
          close={() => open(undefined)}
          logout={logout}
        />
      )}
    </>
  )
}
