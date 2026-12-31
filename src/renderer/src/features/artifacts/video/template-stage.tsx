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
import { Player } from '@remotion/player'
import { useStore } from 'zustand'
import {
  ArrowLeft01Icon,
  Cancel01Icon,
  PauseIcon,
  PlayIcon,
  Settings02Icon,
  VideoReplayIcon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@hugeicons/core-free-icons'
import { clipLocked, videoLength, videoSize, videoTime } from '@shared/video'
import { end } from '@shared/video/operations'
import { scenePosterFrame } from '@shared/video/scenes'
import {
  templateName,
  type TemplateLocale,
  type VideoTemplate,
} from '@shared/video/template-catalog'
import type { SlotInput, TemplateOperation } from '@shared/video/template-input'
import type { TemplatePart } from '@shared/video/templates'
import { GlideList } from '@renderer/components/glide-list'
import { MediaRange } from '@renderer/components/media-range'
import { Textarea } from '@renderer/components/ui/textarea'
import { isEditable } from '../keys'
import { useWorkspace } from './context'
import { Choice, Field, NumberField, Tool } from './controls'
import { VideoComposition } from './composition'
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

function SlotFields({
  part: { scene, main },
  mode,
  update,
}: {
  part: TemplatePart
  mode: Mode
  update: (changes: SlotInput) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, sources } = useWorkspace()
  const media = doc.assets.filter((a) => a.kind !== 'audio' && !!sources[a.id])
  const shot = main && (mode === 'insert' || mode === 'customize') ? main : undefined
  const visualLocked = clipLocked(doc, scene)
  const shotLocked = !!shot && clipLocked(doc, shot)
  const source = media.find((a) => a.id === shot?.asset)
  const available = source?.frames ? source.frames - (shot?.trim ?? 0) : 600 * doc.fps
  return (
    <div className="kv-properties">
      {shot && (
        <section>
          <NumberField
            label={t('duration')}
            value={Number((shot.duration / doc.fps).toFixed(3))}
            min={1 / doc.fps}
            max={Math.min(600, available / doc.fps)}
            step={0.1}
            disabled={shotLocked}
            change={(seconds) => update({ seconds: Math.round(seconds * doc.fps) / doc.fps })}
          />
          {mode === 'insert' && media.length > 0 && (
            <Field label={t('templateFootage')}>
              <Choice
                label={t('templateFootage')}
                value={source?.id ?? ''}
                items={['', ...media.map((a) => a.id)]}
                display={(id) => media.find((a) => a.id === id)?.name ?? t('templateNoMedia')}
                disabled={shotLocked}
                onChange={(id) => {
                  const frames = media.find((a) => a.id === id)?.frames
                  update({
                    asset: id || undefined,
                    ...(frames && frames < shot.duration ? { seconds: frames / doc.fps } : {}),
                  })
                }}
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
  update,
  close,
}: {
  ref: Ref<() => void>
  item: VideoTemplate
  locale: TemplateLocale
  preview: TemplatePreview
  mode: Mode
  initialSlot: number
  update: (slot: number, changes?: SlotInput) => void
  close: () => void
}) {
  useImperativeHandle(ref, () => close, [close])
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { sources } = useWorkspace()
  const { project, parts, start } = preview
  const { fps } = project
  const size = videoSize(project.ratio)
  const props = useMemo(() => ({ project, sources }), [project, sources])
  const [editing, edit] = useState(false)
  const [play] = useState(() => {
    const scene = parts[initialSlot]?.scene
    return scene ? transport(scenePosterFrame(scene, fps), scene.start) : transport(start)
  })
  const { attach, frame } = play
  const index = useStore(play.store, ({ frame }) =>
    parts.findIndex(({ scene }) => scene.start <= frame && frame < end(scene)),
  )
  const part = parts[index]
  const shown = useRef(project)
  useLayoutEffect(() => {
    if (shown.current === project) return
    shown.current = project
    const scene = parts[initialSlot]?.scene
    const frame = scene ? scenePosterFrame(scene, fps) : start
    play.showPoster(frame, scene?.start ?? start)
  }, [play, project, parts, initialSlot, fps, start])
  const active = useRef<HTMLButtonElement>(null)
  const followShot = useEffectEvent(() => {
    if (!part || index === initialSlot) return
    const frame = play.frame()
    if (part.scene.start <= frame && frame < end(part.scene)) update(index)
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
          <b className="truncate">{templateName(item, locale)}</b>
          <span className="text-secondary truncate">{t('templatePreview')}</span>
          <span className="flex-1" />
          <span className="kv-resolution">
            {project.ratio} · {fps} fps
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
            <Player
              ref={attach}
              component={VideoComposition}
              inputProps={props}
              compositionWidth={size.width}
              compositionHeight={size.height}
              durationInFrames={videoLength(project)}
              fps={fps}
              numberOfSharedAudioTags={
                project.assets.some((a) => a.kind !== 'image') ? undefined : 0
              }
              inFrame={start}
              outFrame={preview.end - 1}
              initialFrame={Math.min(frame(), preview.end - 1)}
              moveToBeginningWhenEnded={false}
              style={{ width: '100%', height: '100%' }}
              clickToPlay
              doubleClickToFullscreen={false}
              errorFallback={() => <div className="kv-info">{t('decode')}</div>}
            />
          </div>
        </div>
        <PreviewControls play={play} preview={preview} />
        {parts.length > 1 && (
          <GlideList
            rows=".kv-template-shot"
            className="kv-template-strip"
            aria-label={t('templateStory')}
          >
            {parts.map(({ scene }, i) => (
              <button
                type="button"
                className="kv-template-shot focus-ring"
                key={i}
                ref={i === index ? active : undefined}
                aria-pressed={i === index}
                title={scene.scene.title}
                onClick={() => play.showPoster(scenePosterFrame(scene, fps), scene.start)}
              >
                <div className="kv-media-visual" aria-hidden>
                  <SceneArtwork scene={scene.scene} />
                </div>
                <span className="flex w-full items-baseline gap-1">
                  <span className="flex-1 truncate">
                    {t(`templateRoles.${item.slots[i].role}`)}
                  </span>
                  <small className="tabular-nums">
                    {Number((scene.duration / fps).toFixed(2))}s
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
              key={item.id + index}
              part={part}
              mode={mode}
              update={(changes) => update(index, changes)}
            />
          </div>
        </aside>
      )}
    </div>
  )
}
