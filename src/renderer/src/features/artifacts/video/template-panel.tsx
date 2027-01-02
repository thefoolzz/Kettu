import './template-panel.css'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { useDraggable } from '@dnd-kit/react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, Delete02Icon, MagicWand01Icon, PlayIcon } from '@hugeicons/core-free-icons'
import {
  VIDEO_RATIOS,
  clipLocked,
  videoLength,
  type VideoProject,
  type VideoRatio,
} from '@shared/video'
import { shots, uid } from '@shared/video/operations'
import {
  previewTemplate,
  suggestedSettings,
  useTemplateAction,
  type TemplatePreview,
} from './use-template-action'
import { templateParts } from '@shared/video/templates'
import { videoChangeProblem } from '@shared/video/edit'
import { TemplateStage } from './template-stage'
import type { TemplateDraft } from './state/transport'
import {
  FILM_STYLES,
  filmStyle,
  sceneSource,
  findTemplate,
  templateSeconds,
  type FilmMotion,
  type TemplateLocale,
} from '@shared/video/template-catalog'
import {
  catalogTemplate,
  isTemplateResource,
  resourceName,
  templateLayout,
  templatePreset,
} from '@shared/video/catalog'
import { categoryName, matchesResource } from '@shared/video/catalog-defaults'
import type { ResourceFilter } from './state/resources'
import {
  Favorite,
  LibrarySearch,
  ResourcePreview,
  ResourceLoading,
  ResourceSelect,
} from './resource-controls'
import { useSampleTime } from './use-preview-timing'
import {
  templateFrames,
  type FilmSettings,
  type SlotInput,
  type TemplateOperation,
} from '@shared/video/template-input'
import { STYLE_GROUPS, applyPreset, presetFields, type StyleId } from '@shared/video/presets'
import { GlideList } from '@renderer/components/glide-list'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { toast } from '@renderer/components/ui/toast'
import { useAccountStore } from '@renderer/stores/account'
import {
  captureTemplate,
  loadSaved,
  saveTemplates,
  restoreSavedLayout,
  type SavedTemplate,
} from './saved-templates'
import { useWorkspace } from './context'
import { useInView } from '../use-in-view'
import { Choice, Tool } from './controls'
import { SceneArtwork } from './scene-artwork'
import { TemplateSample } from './template-sample'

type Layout = ReturnType<typeof templateLayout>
type Tab = 'film' | 'scene' | 'style' | 'saved'

const Sample = memo(function Sample({
  item,
  locale,
  animate,
  dragging,
}: {
  item: Layout
  locale: TemplateLocale
  animate: boolean
  dragging: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const visible = useInView(box)
  const elapsed = useSampleTime(visible && animate && !dragging)
  return (
    <div ref={box} className="kv-media-visual" aria-hidden>
      {(visible || dragging) && <TemplateSample item={item} locale={locale} elapsed={elapsed} />}
    </div>
  )
})

function TemplateTile({
  item,
  label,
  locale,
  draggable,
  active,
  draft,
  preview,
  choose,
}: {
  item: Layout
  label: string
  locale: TemplateLocale
  draggable: boolean
  active: boolean
  draft?: TemplateDraft
  preview?: TemplatePreview | null
  choose: () => void
}) {
  const { doc, catalog } = useWorkspace()
  const [hover, setHover] = useState(false)
  const cover = preview?.parts[0]?.scene.scene
  const seconds = preview
    ? (preview.end - preview.start) / preview.project.fps
    : templateSeconds(item)
  const { ref, isDragging } = useDraggable({
    id: 'template:' + item.resource.id,
    data: {
      template: draft?.operation.template ?? {
        id: item.resource.id,
        version: item.resource.version,
        locale,
        ...suggestedSettings(item.resource, doc, catalog),
      },
      slot: draft?.slot,
    },
    disabled: !draggable,
  })
  return (
    <button
      type="button"
      ref={draggable ? ref : undefined}
      className="kv-media-tile focus-ring"
      aria-pressed={active}
      title={label}
      data-draggable={draggable || undefined}
      data-dragging={isDragging || undefined}
      onClick={choose}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      {cover ? (
        <div className="kv-media-visual" aria-hidden>
          <SceneArtwork scene={cover} />
        </div>
      ) : (
        <ResourcePreview item={item.resource} hover={hover && !isDragging}>
          <Sample item={item} locale={locale} animate={hover} dragging={isDragging} />
        </ResourcePreview>
      )}
      <span className="flex w-full items-baseline gap-1">
        <span className="flex-1 truncate">{label}</span>
        <small className="text-secondary tabular-nums">{Number(seconds.toFixed(2))}s</small>
      </span>
    </button>
  )
}

type Mode = NonNullable<TemplateOperation['mode']>

function Templates({
  ref,
  tab,
  query,
  draggable,
  done,
  header,
  choice,
  choose,
}: {
  ref: Ref<() => void>
  tab: 'film' | 'scene'
  query: string
  draggable: boolean
  done: () => void
  header: (matches: number) => ReactNode
  choice: string
  choose: (id: string) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, version, timelineView, play, selected, referenceTemplate, clearTemplate, catalog } =
    useWorkspace()
  const { commit, locale, resources } = useTemplateAction()
  const labels = videoLabels(locale)
  const [filter, setFilter] = useState<ResourceFilter>('all')
  const [categoryId, setCategory] = useState('all')
  const [motion, setMotion] = useState<FilmMotion | 'all'>('all')
  const [ratio, setRatio] = useState<VideoRatio | 'all'>('all')
  const [pending, setPending] = useState<{ base: VideoProject; draft: TemplateDraft } | undefined>(
    () => {
      const saved = timelineView.getState().template
      return saved?.version === version ? { base: doc, draft: saved.draft } : undefined
    },
  )
  function setDraft(draft?: TemplateDraft) {
    setPending(draft && { base: doc, draft })
  }
  const group = useMemo(() => selected?.template && templateParts(doc, selected), [doc, selected])
  const library = useMemo(
    () => catalog.filter(isTemplateResource).filter((item) => item.kind === tab),
    [catalog, tab],
  )
  const layouts = useMemo(
    () => new Map(library.map((item) => [item, templateLayout(item, doc.fps)])),
    [library, doc.fps],
  )
  const items = resources
    .filter(library, filter)
    .map((item) => layouts.get(item)!)
    .filter(
      (item) =>
        (categoryId === 'all' || categoryId === item.resource.category) &&
        (motion === 'all' || filmStyle(item, item.resource.params.slots?.[0]) === motion) &&
        (ratio === 'all' || item.ratio === ratio) &&
        matchesResource(item.resource, query),
    )
  const category = (
    <div className="kv-template-group-filter">
      <ResourceSelect filter={filter} pick={setFilter} library={library} />
      <Choice
        label={t('filmGroup')}
        value={categoryId}
        items={['all', ...new Set(library.map((item) => item.category))]}
        display={(v) => (v === 'all' ? t('allGroups') : categoryName(tab, v, locale))}
        onChange={setCategory}
      />
      {tab === 'film' && (
        <>
          <Choice
            label={labels.motionStyle}
            value={motion}
            items={['all', ...FILM_STYLES] as const}
            display={(v) => (v === 'all' ? labels.allMotions : labels.motionStyles[v])}
            onChange={setMotion}
          />
          <Choice
            label={labels.ratio}
            value={ratio}
            items={['all', ...VIDEO_RATIOS] as const}
            display={(v) => (v === 'all' ? labels.allRatios : v)}
            onChange={setRatio}
          />
        </>
      )}
    </div>
  )
  const current = items.find((item) => item.resource.id === choice) ?? items[0]
  const active =
    pending?.base === doc &&
    pending.draft.clip === selected?.id &&
    pending.draft.operation.template.id === current?.resource.id &&
    pending.draft.operation.template.version === current?.resource.version &&
    pending.draft.operation.template.locale === locale
      ? pending.draft
      : undefined
  if (pending && !active) setDraft()
  useEffect(() => {
    // A tab can unmount while chat has focus. Retain the inputs, never the media or project.
    timelineView.setState({ template: active && { version, draft: active } })
  }, [timelineView, active, version])
  const operation = active?.operation
  const instance = active?.instance
  const preview = useMemo(
    () => operation && previewTemplate(doc, operation, catalog, instance),
    [doc, operation, catalog, instance],
  )
  const previewing = !!active
  useEffect(() => {
    if (previewing) return clearTemplate
  }, [previewing, clearTemplate])
  const problem = useMemo(() => preview && videoChangeProblem(doc, preview.project), [doc, preview])
  const main = doc.clips.some((c) => c.track === 'main')
  const locked = doc.locked.includes('main')
  const matches = (item: Layout) =>
    group &&
    selected?.template?.id === item.id &&
    (selected.template.resource?.id ?? selected.template.id) === item.resource.id
  function operationFor(
    item: Layout,
    mode: Mode,
    overrides?: SlotInput[],
    settings: FilmSettings = mode === 'insert'
      ? suggestedSettings(item.resource, doc, catalog)
      : {},
  ): TemplateOperation {
    const template = { id: item.resource.id, version: item.resource.version, locale }
    if (mode === 'fit') return { op: 'template', template, mode }
    if (selected && mode !== 'insert') {
      // Retain the full draft when changing modes, but send only fields the target can use.
      const slots = overrides?.map((slot, i) => {
        const fields = { ...slot }
        if (mode !== 'customize' || !group?.[i]?.main) {
          delete fields.asset
          delete fields.seconds
          delete fields.narration
          delete fields.prompt
        }
        return fields
      })
      return {
        op: 'template',
        template: { ...template, ...(mode === 'customize' && settings), slots },
        mode,
        clip: selected.id,
      }
    }
    const shot = item.kind === 'scene' ? shots(doc).findLast((s) => s.start <= play.frame()) : null
    return {
      op: 'template',
      template: { ...template, ...settings, slots: overrides },
      mode: 'insert',
      after: shot?.first.shot,
    }
  }
  function open(item: Layout, mode: Mode = matches(item) ? 'customize' : 'insert') {
    play.pause()
    if (active && item === current && active.operation.mode === mode) {
      referenceTemplate(active.operation, 'browse', active.slot)
      return
    }
    choose(item.resource.id)
    const prior = item === current ? active : undefined
    const overrides = prior?.overrides
    const settings =
      prior?.operation.mode === mode
        ? prior.settings
        : mode === 'insert'
          ? suggestedSettings(item.resource, doc, catalog)
          : {}
    const operation = operationFor(item, mode, overrides, settings)
    const slot = prior?.slot ?? (mode === 'customize' ? (selected?.template?.slot ?? 0) : 0)
    setDraft({
      instance: uid(),
      clip: selected?.id,
      operation,
      settings,
      overrides,
      slot,
    })
    referenceTemplate(operation, 'browse', slot)
  }
  function closePreview() {
    setDraft(undefined)
    clearTemplate()
  }
  function update(slot: number, changes?: SlotInput) {
    if (!active) return
    if (!changes) {
      if (active.slot === slot) return
      setDraft({ ...active, slot })
      referenceTemplate(active.operation, 'sync', slot)
      return
    }
    const overrides = current.slots.map((_, index) => {
      const existing = active.overrides?.[index] ?? {}
      return slot === index ? { ...existing, ...changes } : existing
    })
    refresh(active, slot, overrides, active.settings)
  }
  function refresh(
    draft: TemplateDraft,
    slot: number,
    overrides: SlotInput[] | undefined,
    settings: FilmSettings,
  ) {
    const operation = operationFor(current, draft.operation.mode ?? 'insert', overrides, settings)
    const parts = operation.mode === 'customize' ? group : undefined
    if (
      !templateFrames(
        findTemplate(current.id)!,
        templatePreset(current.resource, operation.template, operation.mode),
        doc.fps,
        parts?.map(({ main, scene }) => main ?? scene),
        doc.assets,
      )
    ) {
      toast(t('filmBudget'), undefined, { tone: 'warning' })
      return
    }
    setDraft({ ...draft, operation, overrides, settings, slot })
    referenceTemplate(operation, 'sync', slot)
  }
  function configure(changes: FilmSettings) {
    if (!active) return
    refresh(active, active.slot, active.overrides, { ...active.settings, ...changes })
  }
  if (!current)
    return (
      <aside className="kv-media kv-templates">
        {header(items.length)}
        {category}
        <Empty>
          <EmptyTitle>{t('templateEmpty')}</EmptyTitle>
        </Empty>
      </aside>
    )
  const modes: Mode[] = ['insert']
  if (matches(current)) modes.unshift('customize')
  if (current.kind === 'film' && main) modes.push('fit')
  if (current.kind === 'scene' && selected?.scene) modes.push('replace')
  if (current.kind === 'scene' && selected?.track === 'main') modes.push('overlay')
  const op = active?.operation ?? operationFor(current, modes[0])
  const mode = op.mode ?? 'insert'
  const names = {
    insert: !main ? 'templateUse' : current.kind === 'scene' ? 'templateAdd' : 'templateAppend',
    fit: 'templateCurrent',
    replace: 'templateReplace',
    overlay: 'templateOverlay',
    customize: 'templateCustomize',
  } as const
  const source = sceneSource(current.slots[0].kind)
  const blocked =
    !!problem ||
    preview === null ||
    ((mode === 'insert' || mode === 'fit') && locked) ||
    (mode === 'overlay' &&
      (doc.locked.includes('overlay') || !!doc.lockedShots?.includes(selected!.shot!))) ||
    (mode === 'replace' && !!selected && clipLocked(doc, selected))
  const editGroup = mode === 'customize' && !active
  const unchanged = mode === 'customize' && preview?.project === doc
  return (
    <>
      <aside className="kv-media kv-templates" data-preview={!!preview || undefined}>
        {header(items.length)}
        {category}
        <div className="kv-media-scroll">
          <GlideList rows=".kv-media-tile" className="kv-media-grid">
            {items.map((item) => (
              <TemplateTile
                key={item.resource.id}
                item={item}
                label={resourceName(item.resource, locale)}
                draggable={
                  draggable && !locked && (!active || item !== current || mode === 'insert')
                }
                draft={item === current ? active : undefined}
                preview={item === current ? preview : undefined}
                locale={locale}
                active={item === current}
                choose={() => open(item, item === current ? active?.operation.mode : undefined)}
              />
            ))}
          </GlideList>
        </div>
        <div className="kv-media-actions kv-template-actions">
          <div className="kv-heading w-full">
            <b className="truncate">{resourceName(current.resource, locale)}</b>
            <small className="text-secondary flex-1 truncate">
              {current.kind === 'scene'
                ? t(source.kind === 'motion-guide' ? 'templateAdapted' : 'templateFrom', {
                    name: source.name,
                  })
                : t('templateShots', { count: current.slots.length })}
            </small>
            <Favorite
              saved={resources.favorites.includes(current.resource.id)}
              toggle={() => resources.toggle(current.resource)}
            />
            {!active && !editGroup && (
              <Tool icon={PlayIcon} label={t('templatePreview')} action={() => open(current)} />
            )}
          </div>
          {modes.length > 1 && (
            <Choice
              label={t('templateMode')}
              items={modes}
              value={mode}
              display={(v) => t(names[v])}
              onChange={(v) => open(current, v)}
            />
          )}
          {mode === 'fit' && (
            <small className="text-secondary w-full">{t('templateFitHint')}</small>
          )}
          {blocked && (
            <small role="status" className="text-secondary w-full">
              {t(
                preview === null || problem === 'invalid'
                  ? op.template.totalSeconds
                    ? 'filmLimit'
                    : 'templateMissing'
                  : 'locked',
              )}
            </small>
          )}
          <div className="kv-template-buttons">
            <Button
              size="sm"
              variant="outline"
              disabled={blocked}
              onClick={() => referenceTemplate(op, 'chat', active?.slot)}
            >
              <HugeiconsIcon icon={MagicWand01Icon} size={15} strokeWidth={1.9} />
              {t('templateAI')}
            </Button>
            <Button
              size="sm"
              disabled={blocked || unchanged}
              onClick={() => {
                if (editGroup) {
                  open(current)
                  return
                }
                if (commit(op, preview, active?.slot)) {
                  closePreview()
                  done()
                }
              }}
            >
              {t(editGroup ? 'templateInspect' : modes.length === 1 ? 'templateUse' : 'apply')}
            </Button>
          </div>
        </div>
      </aside>
      {active && preview && (
        <TemplateStage
          ref={ref}
          item={current}
          locale={locale}
          preview={preview}
          mode={mode}
          initialSlot={active.slot}
          slots={templatePreset(current.resource, op.template, mode).slots}
          update={update}
          settings={active.settings}
          configure={configure}
          close={closePreview}
        />
      )}
    </>
  )
}

function Styles({ query, done }: { query: string; done: () => void }) {
  const { doc, selected, apply, referenceTemplate } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const [all, setAll] = useState(!selected)
  const groups = Object.entries(STYLE_GROUPS)
    .map(([group, styles]) => ({
      group: group as keyof typeof STYLE_GROUPS,
      styles: (Object.keys(styles) as StyleId[]).filter((id) =>
        (resourceNames.presetNames[id] + ' ' + id).toLowerCase().includes(query),
      ),
    }))
    .filter((g) => g.styles.length)
  return (
    <div className="kv-media-scroll">
      <SegmentedControl
        size="small"
        aria-label={t('templateStyles')}
        value={all ? 'all' : 'selected'}
        segments={[
          { value: 'selected', label: t('templateSelected') },
          { value: 'all', label: t('templateAll') },
        ]}
        onChange={(value) => setAll(value === 'all')}
      />
      {!groups.length && (
        <Empty>
          <EmptyTitle>{t('templateEmpty')}</EmptyTitle>
        </Empty>
      )}
      {groups.map(({ group, styles }) => (
        <div key={group}>
          <div className="kv-heading">
            <b>{t(group)}</b>
          </div>
          <GlideList rows=".kv-style" className="kv-media-grid">
            {styles.map((id) => {
              const available = all
                ? doc.clips.some((c) => presetFields(c, id))
                : selected && !clipLocked(doc, selected) && presetFields(selected, id)
              return (
                <div key={id} className="kv-style flex min-w-0 items-center rounded-md">
                  <button
                    className="min-w-0 flex-1 truncate rounded-md px-1 py-1.5 text-left focus-ring disabled:opacity-40"
                    disabled={!available}
                    title={available ? resourceNames.presetNames[id] : t('templateNotApplicable')}
                    onClick={() => {
                      const next = applyPreset(doc, id, all ? undefined : selected?.id)
                      if (typeof next !== 'string' && apply(next)) done()
                    }}
                  >
                    {resourceNames.presetNames[id]}
                  </button>
                  <Tool
                    icon={MagicWand01Icon}
                    label={t('templateAI') + ' · ' + resourceNames.presetNames[id]}
                    disabled={!available}
                    action={() =>
                      referenceTemplate({
                        op: 'preset',
                        preset: id,
                        clip: all ? undefined : selected?.id,
                      })
                    }
                  />
                </div>
              )
            })}
          </GlideList>
        </div>
      ))}
    </div>
  )
}

function Saved({
  storageKey,
  query,
  done,
}: {
  storageKey: string
  query: string
  done: () => void
}) {
  const { doc, apply, play } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [items, update] = useState(() => loadSaved(storageKey))
  const [name, setName] = useState('')
  const [active, choose] = useState<string>()
  const shown = items.filter((s) => s.name.toLowerCase().includes(query))
  const current = shown.find((s) => s.id === active)
  function save(next: SavedTemplate[]) {
    if (!saveTemplates(storageKey, next)) {
      toast(t('templateStorageError'), undefined, { tone: 'warning' })
      return false
    }
    update(next)
    return true
  }
  function restore(next: VideoProject | null) {
    if (!next) {
      toast(t('templateMissing'), undefined, { tone: 'warning' })
      return
    }
    if (apply(next, next.clips[0]?.id)) {
      play.seek(next, 0)
      done()
    }
  }
  return (
    <>
      <div className="kv-media-scroll">
        <div className="flex flex-col gap-2 py-1">
          <Input
            value={name}
            maxLength={80}
            placeholder={t('templateName')}
            aria-label={t('templateName')}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            size="xs"
            variant="secondary"
            disabled={!name.trim() || !doc.clips.length}
            onClick={() => {
              const item = captureTemplate(doc, name)
              if (save([item, ...loadSaved(storageKey)])) {
                setName('')
                choose(item.id)
                toast(t('templateSavedHere'))
              }
            }}
          >
            {t('templateSave')}
          </Button>
          <small className="text-secondary">{t('templateSavingHint')}</small>
        </div>
        {!shown.length && (
          <Empty>
            <EmptyTitle>{t(query ? 'templateEmpty' : 'templateEmptyMine')}</EmptyTitle>
          </Empty>
        )}
        <GlideList rows=".kv-media-tile">
          {shown.map((item) => (
            <button
              key={item.id}
              className="kv-media-tile focus-ring w-full"
              aria-pressed={current === item}
              onClick={() => choose(item.id)}
            >
              <b className="w-full truncate">{item.name}</b>
              <small className="text-secondary">
                {item.ratio} · {item.fps} fps ·{' '}
                {Math.round((videoLength({ ...doc, clips: item.clips }) / item.fps) * 10) / 10}s
              </small>
            </button>
          ))}
        </GlideList>
      </div>
      {current && (
        <div className="kv-media-actions">
          <small className="text-secondary w-full">{t('templateSavedHint')}</small>
          {!!current.media.length && (
            <small className="text-secondary w-full">
              {t('templateAssets', {
                images: current.media.filter((kind) => kind === 'image').length,
                videos: current.media.filter((kind) => kind === 'video').length,
                audio: current.media.filter((kind) => kind === 'audio').length,
              })}
            </small>
          )}
          <Button
            size="xs"
            disabled={!!doc.locked.length || !!doc.lockedShots?.length}
            onClick={() => restore(restoreSavedLayout(doc, current))}
          >
            {t('templateSavedApply')}
          </Button>
          <Tool
            icon={Delete02Icon}
            label={t('templateRemove')}
            action={() => save(loadSaved(storageKey).filter((s) => s.id !== current.id))}
          />
        </div>
      )}
    </>
  )
}

export function TemplatePanel({
  ref,
  close,
  draggable,
  done,
  choice,
  choose,
}: {
  ref: Ref<() => void>
  close: () => void
  draggable: boolean
  done: () => void
  choice: string
  choose: (id: string) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { clearTemplate, timelineView, catalog, catalogStatus } = useWorkspace()
  const [chosenTab, change] = useState<Tab>()
  const tab =
    chosenTab ?? catalogTemplate(catalog, choice)?.kind ?? findTemplate(choice)?.kind ?? 'film'
  const [search, setSearch] = useState('')
  const account = useAccountStore((s) =>
    s.status?.state === 'signed-in' ? s.status.account.id : 'local',
  )
  const storageKey = 'kettu.video.templates.v1.' + account
  const query = search.trim().toLowerCase()
  const header = (matches?: number) => (
    <>
      <div className="kv-heading">
        <div className="flex flex-1 items-baseline gap-2">
          <b>{t('templates')}</b>
          {tab === 'film' && matches !== undefined && (
            <span
              role="status"
              aria-label={t('templateFilms')}
              className="text-small text-secondary tabular-nums"
            >
              {matches}
            </span>
          )}
        </div>
        <Tool
          icon={Cancel01Icon}
          label={t('close')}
          action={() => {
            clearTemplate()
            close()
          }}
        />
      </div>
      <div className="pb-2">
        <LibrarySearch
          placeholder={t('templateSearch')}
          query={search}
          search={setSearch}
          online={tab === 'film' || tab === 'scene'}
        />
      </div>
      <div className="overflow-x-auto shrink-0">
        <SegmentedControl<Tab>
          size="small"
          itemClassName="px-1.5 text-small"
          aria-label={t('templates')}
          value={tab}
          segments={[
            { value: 'film', label: t('templateFilms') },
            { value: 'scene', label: t('templateScenes') },
            { value: 'style', label: t('templateStyles') },
            { value: 'saved', label: t('templateSaved') },
          ]}
          onChange={(v) => {
            clearTemplate()
            timelineView.setState({ template: undefined })
            change(v)
            setSearch('')
          }}
        />
      </div>
    </>
  )
  if ((tab === 'film' || tab === 'scene') && catalogStatus === 'loading')
    return (
      <aside className="kv-media kv-templates">
        {header()}
        <ResourceLoading />
      </aside>
    )
  if (tab === 'film' || tab === 'scene')
    return (
      <Templates
        ref={ref}
        key={tab}
        tab={tab}
        query={query}
        draggable={draggable}
        done={done}
        choice={choice}
        choose={choose}
        header={header}
      />
    )
  return (
    <aside className="kv-media">
      {header()}
      {tab === 'saved' ? (
        <Saved key={storageKey} storageKey={storageKey} query={query} done={done} />
      ) : (
        <Styles query={query} done={done} />
      )}
    </aside>
  )
}
