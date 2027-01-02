import { useRef, useState, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, Upload04Icon } from '@hugeicons/core-free-icons'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Switch } from '@renderer/components/ui/switch'
import {
  COLLECTIONS,
  RESOURCE_KINDS,
  RESOURCE_LIMIT,
  RESOURCE_MIME,
  isSoundResource,
  resourceExtension,
  resourceName,
  resourceQuery,
  resourceRef,
  validResourceParams,
  type VideoResource,
  type VideoListing,
  type ResourceFile,
  type ResourceKind,
  type ResourceRef,
} from '@shared/video/catalog'
import { bundledResources, categoryName } from '@shared/video/catalog-defaults'
import { findTemplate, slotArtwork } from '@shared/video/template-catalog'
import { api } from './client'
import { useWords } from './words'
import { Alert, Details } from './display'
import { Artwork, FilePreview } from './video-preview'
import { VideoSelect } from './video-select'

const defaults = bundledResources()
function blank(kind: ResourceKind): VideoResource {
  const base = defaults.find((v) => v.kind === kind)!
  const item = { ...base, id: '', version: 0, name: '', nameZh: '', tags: [], rights: '', rank: 0 }
  if (isSoundResource(item)) item.params = { seconds: 0 }
  return item
}
function format(item: VideoResource) {
  // Show the editable art direction for films published before individual slot overrides.
  if (item.kind === 'film' && !item.params.slots) {
    const base = findTemplate(item.params.id)
    const slots = base?.slots.map(slotArtwork)
    return JSON.stringify({ ...item.params, slots }, null, 2)
  }
  return JSON.stringify(item.params, null, 2)
}
function audioSeconds(file: File) {
  const url = URL.createObjectURL(file)
  const audio = new Audio()
  return new Promise<number>((resolve, reject) => {
    audio.onloadedmetadata = () => resolve(audio.duration)
    audio.onerror = () => reject(new Error('videoInvalidFile'))
    audio.preload = 'metadata'
    audio.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

function MediaField({
  slot,
  item,
  token,
  editing,
  upload,
  change,
}: {
  slot: ResourceFile
  item: VideoResource
  token: string
  editing: boolean
  upload?: File
  change: (file?: File) => void
}) {
  const { t, word } = useWords()
  const ref = useRef<HTMLInputElement>(null)
  const file = item.files[slot]
  if (!editing && !file) return null
  const name = word('videoFile' + slot)
  const present = !!(file || upload)
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <b className="text-control font-medium">{name}</b>
          {editing && (
            <p className="truncate text-hint text-secondary" title={upload?.name}>
              {upload?.name ??
                RESOURCE_MIME[slot].map(resourceExtension).join(', ') +
                  ' · ' +
                  RESOURCE_LIMIT[slot] / 1024 / 1024 +
                  ' MB'}
            </p>
          )}
        </div>
        {editing && (
          <>
            <input
              ref={ref}
              type="file"
              aria-label={name}
              className="hidden"
              accept={RESOURCE_MIME[slot].join(',')}
              onChange={(e) => {
                const next = e.target.files?.[0]
                e.target.value = ''
                if (next) change(next)
              }}
            />
            <Button type="button" size="sm" variant="outline" onClick={() => ref.current?.click()}>
              <HugeiconsIcon icon={Upload04Icon} size={15} strokeWidth={1.9} />
              {t(present ? 'videoReplace' : 'videoUpload')}
            </Button>
            {present && slot !== 'audio' && (
              <Button type="button" size="sm" variant="ghost" onClick={() => change()}>
                {t('videoRemove')}
              </Button>
            )}
          </>
        )}
      </div>
      {present && (
        <div
          className={
            slot === 'cover' ? 'aspect-video w-full overflow-hidden rounded-xl' : 'min-w-0'
          }
        >
          <FilePreview
            key={item.version + ':' + upload?.name + ':' + upload?.lastModified}
            slot={slot}
            token={token}
            item={item}
            upload={upload}
          />
        </div>
      )}
    </div>
  )
}

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5 text-control font-medium">
      {title}
      {children}
    </label>
  )
}

export function VideoEditor({
  listing,
  kind,
  token,
  saved,
  close,
  logout,
}: {
  listing?: VideoListing
  kind: ResourceKind
  token: string
  saved: (message: string, added?: ResourceRef) => void
  close: () => void
  logout: () => void
}) {
  const { t, word, date, number, i18n } = useWords()
  const lang = i18n.language
  const [editing, edit] = useState(!listing)
  const [item, change] = useState(() => listing?.item ?? blank(kind))
  const [params, setParams] = useState(() => format(item))
  const [tags, setTags] = useState(() => item.tags.join(', '))
  const [uploads, setUploads] = useState<Partial<Record<ResourceFile, File>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const audio = isSoundResource(item) ? item : null
  const fresh = !item.id
  const bases = defaults.filter((v) => v.kind === item.kind)
  const [baseId, chooseBase] = useState(() => {
    if (item.kind === 'scene' || item.kind === 'film') return item.params.id
    return bases.find((base) => base.id === item.id || format(base) === params)?.id ?? ''
  })
  const revision = fresh ? 0 : listing!.revision
  const published = fresh ? null : listing!.published
  const current = item.version === published
  const latest = item.version === listing?.item.version
  const display = (v: VideoResource) => resourceName(v, lang)
  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      if (err instanceof Error && err.message === 'unauthorized') logout()
      else setError(err instanceof Error ? err.message : 'internal')
    } finally {
      setBusy(false)
    }
  }
  function newKind(next: ResourceKind) {
    const base = blank(next)
    change(base)
    chooseBase(defaults.find((v) => v.kind === next)!.id)
    setTags('')
    setParams(format(base))
    setUploads({})
    setError('')
  }
  async function readVersion(version: number) {
    const next =
      version === listing!.item.version
        ? listing!.item
        : await api<VideoResource>(
            'staff/video-assets?' + resourceQuery({ ...resourceRef(item), version }),
            token,
          )
    change(next)
    setTags(next.tags.join(', '))
    setParams(format(next))
    chooseBase(next.kind === 'film' || next.kind === 'scene' ? next.params.id : next.id)
  }
  async function save() {
    let config: unknown
    if (audio) {
      if ((!uploads.audio && !item.files.audio) || !item.rights.trim())
        throw new Error('videoAudioRequired')
      config = audio.params
    } else {
      try {
        config = JSON.parse(params)
      } catch {
        throw new Error('videoInvalidParams')
      }
    }
    if (!validResourceParams(item.kind, config)) throw new Error('videoInvalidParams')
    const draft = {
      ...item,
      name: item.name.trim(),
      nameZh: item.nameZh.trim(),
      category: item.category.trim(),
      params: config,
      tags: [
        ...new Set(
          tags
            .split(/[,，]/)
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ],
    }
    const form = new FormData()
    form.set('data', JSON.stringify({ action: 'save', revision, item: draft }))
    for (const [slot, file] of Object.entries(uploads)) if (file) form.set(slot, file)
    const { ref } = await api<{ ref: ResourceRef }>('staff/video-assets', token, form)
    saved(t('videoAdded', { version: ref.version }), fresh ? ref : undefined)
  }
  async function publish() {
    const action = current ? 'withdraw' : 'publish'
    await api('staff/video-assets', token, { action, revision, ref: resourceRef(item) })
    saved(current ? t('videoWithdrawn') : t('videoPublished', { version: item.version }))
  }
  async function attach(slot: ResourceFile, file?: File) {
    if (file && file.size > RESOURCE_LIMIT[slot]) throw new Error('videoInvalidFile')
    if (file && slot === 'audio' && audio) {
      const seconds = await audioSeconds(file)
      if (!(seconds > 0 && seconds <= 3600)) throw new Error('videoInvalidFile')
      change({ ...audio, params: { ...audio.params, seconds } })
    }
    if (!file) {
      const files = { ...item.files }
      delete files[slot]
      change({ ...item, files })
    }
    setUploads({ ...uploads, [slot]: file })
  }
  const options = (audio ? ['audio'] : ['cover', 'preview']) as ResourceFile[]
  const rights = item.rights
  const metadata: [string, ReactNode][] = [
    ['videoCategory', categoryName(item.kind, item.category, lang)],
    ['videoCollection', word('videoGroup' + item.collection)],
    ['videoRank', item.rank],
    ['videoAccess', t(item.premium ? 'premium' : 'videoFree')],
    ['videoCurrent', published ? 'v' + published : t('videoDraft')],
  ]
  if (audio) {
    metadata.push([
      'videoDuration',
      t('videoSoundInfo', { seconds: Number(audio.params.seconds.toFixed(3)) }),
    ])
    if (audio.params.bpm) metadata.push(['BPM', audio.params.bpm])
    if (audio.params.mood) metadata.push(['videoMood', audio.params.mood])
  }
  if (rights) metadata.push(['videoRights', rights])
  if (latest) metadata.push(['videoEditor', listing!.actor], ['updated', date(listing!.created)])
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-(--scrim)" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 flex max-h-[92dvh] w-[min(94vw,50rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-default bg-(--bg-surface) text-ui shadow-xl">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-default p-4 sm:px-6">
            <Dialog.Title className="min-w-0 truncate text-lg font-semibold">
              {fresh ? t('videoAdd') : display(item)}
            </Dialog.Title>
            {!editing && listing && (
              <VideoSelect
                label={t('videoHistory')}
                disabled={busy}
                items={Array.from({ length: listing.item.version }, (_, i) =>
                  String(listing.item.version - i),
                )}
                value={String(item.version)}
                display={(v) => 'v' + v + (Number(v) === published ? ' · ' + t('videoLive') : '')}
                change={(v) => void run(() => readVersion(Number(v)))}
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              onClick={close}
              aria-label={t('close')}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={17} strokeWidth={1.9} />
            </Button>
          </div>
          <form
            className="flex min-h-0 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              if (editing) void run(save)
            }}
          >
            <div className="min-h-0 overflow-y-auto">
              <fieldset disabled={busy} className="grid min-w-0 gap-5 p-4 sm:grid-cols-2 sm:p-6">
                <div className="flex min-w-0 flex-col gap-3">
                  {editing ? (
                    <>
                      <Field title={t('videoKind')}>
                        <VideoSelect
                          label={t('videoKind')}
                          disabled={!fresh || busy}
                          items={RESOURCE_KINDS}
                          value={item.kind}
                          display={(v) => word('videoKind' + v)}
                          change={newKind}
                        />
                      </Field>
                      <Field title={t('videoName')}>
                        <Input
                          required
                          maxLength={100}
                          value={item.name}
                          onChange={(e) => change({ ...item, name: e.target.value })}
                        />
                      </Field>
                      <Field title={t('videoNameZh')}>
                        <Input
                          maxLength={100}
                          value={item.nameZh}
                          onChange={(e) => change({ ...item, nameZh: e.target.value })}
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field title={t('videoCategory')}>
                          <Input
                            required
                            maxLength={60}
                            value={item.category}
                            onChange={(e) => change({ ...item, category: e.target.value })}
                          />
                        </Field>
                        <Field title={t('videoCollection')}>
                          <VideoSelect
                            label={t('videoCollection')}
                            items={COLLECTIONS}
                            value={item.collection}
                            display={(v) => word('videoGroup' + v)}
                            change={(collection) => change({ ...item, collection })}
                          />
                        </Field>
                      </div>
                      <Field title={t('videoTags')}>
                        <Input value={tags} onChange={(e) => setTags(e.target.value)} />
                      </Field>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Field title={t('videoRank')}>
                          <Input
                            className="w-28 tabular-nums"
                            type="number"
                            title={t('videoRankHint')}
                            required
                            min={-99999}
                            max={99999}
                            value={item.rank}
                            onChange={(e) => change({ ...item, rank: Number(e.target.value) })}
                          />
                        </Field>
                        <label className="flex items-center gap-2 text-control">
                          {t('premium')}
                          <Switch
                            checked={item.premium}
                            onCheckedChange={(premium) => change({ ...item, premium })}
                          />
                        </label>
                      </div>
                      <Field title={t('videoRights')}>
                        <Input
                          required={!!audio}
                          maxLength={500}
                          value={rights}
                          onChange={(e) => change({ ...item, rights: e.target.value })}
                        />
                      </Field>
                    </>
                  ) : (
                    <>
                      <Dialog.Description className="text-control text-secondary wrap-anywhere">
                        {word('videoKind' + item.kind)} · {item.id}
                      </Dialog.Description>
                      <Details pairs={metadata} />
                      <div className="flex flex-wrap gap-1.5">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="max-w-full truncate rounded-md bg-muted px-2 py-1 text-hint"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                      {listing && (
                        <div className="grid grid-cols-3 gap-2 border-t border-default pt-3">
                          {(['uses', 'favorites', 'downloads'] as const).map((k, i) => (
                            <div key={k}>
                              <div className="truncate text-hint text-secondary">
                                {word(['videoUses', 'videoFavorites', 'videoDownloads'][i])}
                              </div>
                              <b className="text-lg tabular-nums">{number(listing[k])}</b>
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                  {!editing && !audio && !item.files.cover && !item.files.preview && (
                    <div className="relative isolate grid aspect-video place-items-center overflow-hidden rounded-xl bg-muted">
                      <Artwork item={item} />
                    </div>
                  )}
                  {editing && !audio && (
                    <Field title={t('videoBase')}>
                      <VideoSelect
                        label={t('videoBase')}
                        value={baseId}
                        items={bases.map((base) => base.id)}
                        display={(v) => {
                          const base = bases.find((b) => b.id === v)
                          if (!base) return t('videoParams')
                          return base.kind === 'animation'
                            ? categoryName(base.kind, base.category, lang) + ' · ' + display(base)
                            : display(base)
                        }}
                        change={(id) => {
                          const base = bases.find((v) => v.id === id)!
                          chooseBase(id)
                          setParams(format(base))
                          change({ ...item, category: base.category })
                        }}
                      />
                    </Field>
                  )}
                  {editing && audio && (
                    <>
                      <Field title={t('videoMood')}>
                        <Input
                          maxLength={60}
                          value={audio.params.mood ?? ''}
                          onChange={(e) =>
                            change({ ...audio, params: { ...audio.params, mood: e.target.value } })
                          }
                        />
                      </Field>
                      {audio.kind === 'music' && (
                        <Field title="BPM">
                          <Input
                            type="number"
                            min={30}
                            max={300}
                            value={audio.params.bpm ?? ''}
                            onChange={(e) =>
                              change({
                                ...audio,
                                params: {
                                  ...audio.params,
                                  bpm: e.target.value ? Number(e.target.value) : undefined,
                                },
                              })
                            }
                          />
                        </Field>
                      )}
                    </>
                  )}
                  {!audio && (
                    <Field title={t('videoParams')}>
                      <Textarea
                        className="min-h-36 resize-y font-mono text-control"
                        maxLength={60000}
                        spellCheck={false}
                        readOnly={!editing}
                        value={params}
                        onChange={(e) => {
                          const raw = e.target.value
                          setParams(raw)
                          if (item.kind !== 'film' && item.kind !== 'scene') return
                          try {
                            const input = JSON.parse(raw)
                            chooseBase(bases.find((base) => base.id === input?.id)?.id ?? '')
                          } catch {
                            chooseBase('')
                          }
                        }}
                      />
                    </Field>
                  )}
                  {options.map((slot) => (
                    <MediaField
                      key={slot}
                      slot={slot}
                      token={token}
                      item={item}
                      editing={editing}
                      upload={uploads[slot]}
                      change={(file) => void run(() => attach(slot, file))}
                    />
                  ))}
                  {editing && (
                    <Dialog.Description className="text-control text-secondary">
                      {t('videoSaveHint')}
                    </Dialog.Description>
                  )}
                </div>
              </fieldset>
            </div>
            {error && (
              <div className="px-4 pb-3">
                <Alert code={error} />
              </div>
            )}
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-default p-4 sm:px-6">
              {editing ? (
                <>
                  <Button type="button" variant="outline" disabled={busy} onClick={close}>
                    {t('cancel')}
                  </Button>
                  <Button key="save-draft" type="submit" disabled={busy}>
                    {t('videoSaveNext', { version: item.version + 1 })}
                  </Button>
                </>
              ) : (
                <>
                  {!audio && (
                    <Button
                      type="button"
                      className="mr-auto"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        change({ ...item, version: 0, id: '', files: {} })
                        setError('')
                        edit(true)
                      }}
                    >
                      {t('videoCopy')}
                    </Button>
                  )}
                  {latest && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => edit(true)}
                    >
                      {t('edit')}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={current ? 'destructive-outline' : 'default'}
                    disabled={busy}
                    onClick={() => void run(publish)}
                  >
                    {current
                      ? t('videoWithdraw')
                      : t('videoPublishVersion', { version: item.version })}
                  </Button>
                </>
              )}
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
