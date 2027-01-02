import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import {
  ArrowLeft01Icon,
  Cancel01Icon,
  LockIcon,
  PauseIcon,
  PlayIcon,
  Settings02Icon,
  SquareUnlock02Icon,
  VideoReplayIcon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@hugeicons/core-free-icons'
import { clipLocked, videoSize, videoTime } from '@shared/video'
import { availableDuration } from '@shared/video/timing'
import type { TemplateLocale } from '@shared/video/template-catalog'
import { SOUNDS } from '@shared/video/audio-catalog'
import {
  bundledSound,
  catalogSound,
  resourceName,
  type templateLayout,
} from '@shared/video/catalog'
import { videoLabels } from '@shared/video/resource-labels'
import { Switch } from '@renderer/components/ui/switch'
import { usePlaybackSources, useSoundSources } from './use-sources'
import type { FilmSettings, SlotInput, TemplateOperation } from '@shared/video/template-input'
import type { TemplatePart } from '@shared/video/templates'
import { GlideList } from '@renderer/components/glide-list'
import { MediaRange } from '@renderer/components/media-range'
import { Textarea } from '@renderer/components/ui/textarea'
import { isEditable } from '../keys'
import { useWorkspace } from './context'
import { Choice, Field, NumberField, Tool } from './controls'
import { PreviewPlayer } from './preview-player'
import { usePreviewRate } from './use-preview-timing'
import { SceneArtwork } from './scene-artwork'
import { SceneParameters } from './scene-controls'
import { transport, useFrame, type Transport } from './state/transport'
import type { TemplatePreview } from './use-template-action'

type Mode = NonNullable<TemplateOperation['mode']>

function PreviewControls({ play, preview }: { play: Transport; preview: TemplatePreview }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { project, start, end } = preview
  const frame = useFrame(play)
  const playing = useStore(play.store, (s) => s.playing)
  const muted = useStore(play.store, (s) => s.muted)
  const replay = !playing && frame >= end - 1
  return (
    <div className="kv-template-playback">
      <Tool
        icon={playing ? PauseIcon : replay ? VideoReplayIcon : PlayIcon}
        label={t(playing ? 'pause' : replay ? 'playFromStart' : 'play')}
        action={() => {
          if (replay) play.seek(project, start)
          play.toggle()
        }}
      />
      <MediaRange
        aria-label={t('scrub')}
        aria-valuetext={videoTime(frame - start, project.fps)}
        min={start}
        max={end - 1}
        value={frame}
        onChange={(e) => {
          play.pause()
          play.seek(project, e.currentTarget.valueAsNumber)
        }}
      />
      <span className="kv-clock">
        {videoTime(Math.max(0, frame - start), project.fps)}
        <span className="text-tertiary kv-total"> / {videoTime(end - start, project.fps)}</span>
      </span>
      <Tool
        icon={muted ? VolumeOffIcon : VolumeHighIcon}
        label={t(muted ? 'unmutePreview' : 'mutePreview')}
        active={muted}
        action={play.toggleMute}
      />
    </div>
  )
}

const musicIds = SOUNDS.filter((s) => s.track === 'music').map((s) => s.id)

function DurationField({
  label,
  value,
  min,
  max,
  fixed,
  disabled,
  change,
}: {
  label: string
  value: number
  min: number
  max: number
  fixed?: boolean
  disabled: boolean
  change: (seconds?: number) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <div className="kv-heading">
      <div className="min-w-0 flex-1">
        <NumberField {...{ label, value, min, max, disabled, change }} step={0.1} />
      </div>
      {fixed !== undefined && (
        <Tool
          icon={fixed ? LockIcon : SquareUnlock02Icon}
          label={t(fixed ? 'filmUnlockTime' : 'filmLockTime')}
          disabled={disabled}
          active={fixed}
          action={() => change(fixed ? undefined : value)}
        />
      )}
    </div>
  )
}

function FilmFields({
  preview,
  settings,
  configure,
  mode,
}: {
  preview: TemplatePreview
  settings: FilmSettings
  configure: (changes: FilmSettings) => void
  mode: Mode
}) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const labels = videoLabels(i18n.language)
  const { catalog } = useWorkspace()
  const names = new Map(
    musicIds.flatMap((id) => {
      const item = catalogSound(catalog, id)
      return item && bundledSound(item) ? [[id, resourceName(item, i18n.language)] as const] : []
    }),
  )
  const { project, parts } = preview
  const id = parts[0]?.main?.template?.instance
  const beds = id
    ? project.clips.filter((c) => c.template?.instance === id && c.track === 'music')
    : []
  const current = musicIds.find((s) => s === beds[0]?.sound)
  const title = current
    ? (names.get(current) ?? labels.sounds[current])
    : project.assets.find((asset) => asset.id === beds[0]?.asset)?.name
  const duration = parts.reduce((sum, part) => sum + (part.end - part.start), 0)
  const seconds = Number((duration / project.fps).toFixed(3))
  return (
    <details className="kv-film-options">
      <summary className="focus-ring">
        {t('filmSetup')} · {seconds}s{title && ' · ' + title}
      </summary>
      <DurationField
        label={t('filmDuration')}
        min={parts.length / project.fps}
        max={600}
        fixed={settings.totalSeconds !== undefined}
        value={seconds}
        disabled={project.locked.includes('main')}
        change={(totalSeconds) => configure({ totalSeconds })}
      />
      <Field label={t('filmMusic')}>
        <Choice
          label={t('filmMusic')}
          items={['none', ...names.keys()] as const}
          value={current ?? (title ? 'attached' : 'none')}
          disabled={!id || beds.length > 1 || project.locked.includes('music')}
          display={(song) => {
            if (song === 'attached') return title ?? t('filmMusicOff')
            return song === 'none' ? t('filmMusicOff') : (names.get(song) ?? labels.sounds[song])
          }}
          onChange={(song) => {
            if (song !== 'attached') configure({ music: song === 'none' ? null : song })
          }}
        />
      </Field>
      {beds.length > 1 && <small className="text-secondary">{t('filmNoScore')}</small>}
      <Field label={t(mode === 'customize' ? 'audioAuto' : 'filmCues')}>
        <Switch
          aria-label={t('filmCues')}
          size="sm"
          checked={!!settings.soundCuts}
          disabled={project.locked.includes('sfx')}
          onCheckedChange={(soundCuts) => configure({ soundCuts })}
        />
      </Field>
      <Field label={t('filmCaptions')}>
        <Switch
          aria-label={t('filmCaptions')}
          size="sm"
          checked={!!settings.captions}
          disabled={project.locked.includes('subtitle')}
          onCheckedChange={(captions) => configure({ captions })}
        />
      </Field>
    </details>
  )
}

function SlotFields({
  part: { scene, main },
  mode,
  fixed,
  update,
  children,
}: {
  children?: React.ReactNode
  part: TemplatePart
  mode: Mode
  fixed?: boolean
  update: (changes: SlotInput) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, sources } = useWorkspace()
  const media = doc.assets.filter((a) => a.kind !== 'audio' && !!sources[a.id])
  const shot = main && (mode === 'insert' || mode === 'customize') ? main : undefined
  const visualLocked = clipLocked(doc, scene)
  const shotLocked = !!shot && clipLocked(doc, shot)
  const source = media.find((a) => a.id === shot?.asset)
  const original = mode === 'customize' && doc.clips.find((c) => c.id === shot?.id)
  const mediaIds = media.map((a) => a.id)
  if (!original || !original.asset) mediaIds.unshift('')
  const available = source?.frames && shot ? availableDuration(shot, source.frames) : 600 * doc.fps
  return (
    <div className="kv-properties">
      {children}
      {shot && (
        <section>
          <DurationField
            label={t('duration')}
            value={Number((shot.duration / doc.fps).toFixed(3))}
            min={1 / doc.fps}
            max={Math.min(600, available / doc.fps)}
            fixed={fixed}
            disabled={shotLocked}
            change={(seconds) =>
              update({
                seconds:
                  seconds === undefined ? undefined : Math.round(seconds * doc.fps) / doc.fps,
              })
            }
          />
          {media.length > 0 && (
            <Field label={t('templateFootage')}>
              <Choice
                label={t('templateFootage')}
                value={source?.id ?? ''}
                items={mediaIds}
                display={(id) => media.find((a) => a.id === id)?.name ?? t('templateNoMedia')}
                disabled={shotLocked || (!!shot.scene && doc.locked.includes('overlay'))}
                onChange={(id) =>
                  update({ asset: original && id === original.asset ? undefined : id || undefined })
                }
              />
            </Field>
          )}
        </section>
      )}
      <fieldset disabled={visualLocked} className="min-w-0">
        <section className="kv-scene-fields">
          <b>{t(scene.scene.kind)}</b>
          <SceneParameters
            clip={scene}
            scene={scene.scene}
            fps={doc.fps}
            locked={visualLocked}
            update={update}
          />
        </section>
      </fieldset>
      {shot && (
        <section>
          {(['narration', 'prompt'] as const).map((field) => (
            <label key={field} className="flex min-w-0 flex-col gap-1">
              <b>{t(field)}</b>
              <Textarea
                aria-label={t(field)}
                value={shot[field] ?? ''}
                maxLength={4000}
                disabled={shotLocked}
                rows={2}
                onChange={(e) => update({ [field]: e.target.value })}
              />
            </label>
          ))}
        </section>
      )}
    </div>
  )
}

export function TemplateStage({
  ref,
  item,
  locale,
  preview,
  mode,
  initialSlot,
  slots,
  settings,
  configure,
  update,
  close,
}: {
  ref: Ref<() => void>
  item: ReturnType<typeof templateLayout>
  locale: TemplateLocale
  preview: TemplatePreview
  mode: Mode
  initialSlot: number
  slots?: SlotInput[]
  settings: FilmSettings
  configure: (changes: FilmSettings) => void
  update: (slot: number, changes?: SlotInput) => void
  close: () => void
}) {
  useImperativeHandle(ref, () => close, [close])
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { id, sources: available } = useWorkspace()
  const { project, parts, start } = preview
  const { fps } = project
  const size = videoSize(project.ratio)
  const initial = parts[initialSlot]
  const [play] = useState(() => transport(initial?.poster ?? start, initial?.start))
  const sources = usePlaybackSources(play, project, available)
  const { sounds, failed } = useSoundSources(id, project, 0, sources)
  const playback = useMemo(() => ({ ...sources, ...sounds }), [sources, sounds])
  const { fps: previewFps } = usePreviewRate(id, fps)
  const [editing, edit] = useState(false)
  const index = useStore(play.store, ({ frame }) =>
    parts.findIndex((part) => part.start <= frame && frame < part.end),
  )
  const part = parts[index]
  const shown = useRef(project)
  useLayoutEffect(() => {
    if (shown.current === project) return
    shown.current = project
    play.showPoster(initial?.poster ?? start, initial?.start ?? start)
  }, [play, project, initial, start])
  const active = useRef<HTMLButtonElement>(null)
  const followShot = useEffectEvent(() => {
    if (!part || index === initialSlot) return
    const frame = play.frame()
    if (part.start <= frame && frame < part.end) update(index)
  })
  useEffect(() => {
    followShot()
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [index])
  return (
    <div
      className="kv-template-view"
      data-fields={editing || undefined}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          isEditable(event.target) ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey
        )
          return
        if (event.key === 'Escape') {
          if (editing) edit(false)
          else close()
        } else if (event.code === 'Space' && !(event.target as HTMLElement).closest('button')) {
          if (!event.repeat) play.toggle()
        } else if (['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
          play.pause()
          const step = event.shiftKey ? fps : 1
          const at =
            event.key === 'Home'
              ? start
              : event.key === 'End'
                ? preview.end - 1
                : play.frame() + (event.key === 'ArrowLeft' ? -step : step)
          play.seek(project, Math.max(start, Math.min(preview.end - 1, at)))
        } else return
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <section className="kv-stage kv-template-stage" aria-label={t('templatePreview')}>
        <header className="kv-stage-bar">
          <Tool icon={ArrowLeft01Icon} label={t('templateExit')} action={close} />
          <b className="truncate">{resourceName(item.resource, locale)}</b>
          <span className="text-secondary truncate">{t('templatePreview')}</span>
          <span className="flex-1" />
          <span className="kv-resolution">
            {project.ratio} · {previewFps} fps
          </span>
          {part && (
            <span className="kv-template-inspect">
              <Tool
                icon={Settings02Icon}
                label={t('templateInspect')}
                action={() => {
                  play.pause()
                  edit(true)
                }}
              />
            </span>
          )}
        </header>
        <div className="kv-picture">
          <div
            className="kv-screen"
            style={{
              aspectRatio: size.width / size.height,
              width: `min(100%, ${(size.width / size.height) * 100}cqh)`,
            }}
          >
            <PreviewPlayer
              play={play}
              project={project}
              sources={playback}
              fps={previewFps}
              start={start}
              end={preview.end}
            />
          </div>
        </div>
        {failed && (
          <small className="text-warning" role="status">
            {t('filmTrackFailed')}
          </small>
        )}
        <PreviewControls play={play} preview={preview} />
        {parts.length > 1 && (
          <GlideList
            rows=".kv-template-shot"
            className="kv-template-strip"
            aria-label={t('templateStory')}
          >
            {parts.map(({ scene, start, end, poster }, i) => (
              <button
                type="button"
                className="kv-template-shot focus-ring"
                key={i}
                ref={i === index ? active : undefined}
                aria-pressed={i === index}
                title={scene.scene.title}
                onClick={() => play.showPoster(poster, start)}
              >
                <div className="kv-media-visual" aria-hidden>
                  <SceneArtwork scene={scene.scene} />
                </div>
                <span className="flex w-full items-baseline gap-1">
                  <span className="flex-1 truncate">
                    {t(`templateRoles.${item.slots[i].role}`)}
                  </span>
                  <small className="tabular-nums">
                    {Number(((end - start) / fps).toFixed(2))}s
                  </small>
                </span>
              </button>
            ))}
          </GlideList>
        )}
      </section>
      {part && (
        <aside className="kv-template-sidebar" onFocusCapture={play.pause}>
          <div className="kv-inspector">
            <div className="kv-stage-bar">
              <b className="truncate">
                {t('shot', { n: index + 1 })} · {t(`templateRoles.${item.slots[index].role}`)}
              </b>
              <span className="flex-1" />
              <span className="kv-template-inspect">
                <Tool icon={Cancel01Icon} label={t('templatePreview')} action={() => edit(false)} />
              </span>
            </div>
            <SlotFields
              key={item.resource.id}
              part={part}
              mode={mode}
              fixed={item.kind === 'film' ? slots?.[index]?.seconds !== undefined : undefined}
              update={(changes) => update(index, changes)}
            >
              {item.kind === 'film' && (
                <FilmFields
                  preview={preview}
                  mode={mode}
                  settings={settings}
                  configure={configure}
                />
              )}
            </SlotFields>
          </div>
        </aside>
      )}
    </div>
  )
}
