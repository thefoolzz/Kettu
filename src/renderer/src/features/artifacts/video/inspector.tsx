import { LayerAnimation, VisualControls } from './visual-controls'
import { TextFields } from './text-panel'
import { AudioControls } from './audio-controls'
import { Keyframes, TransitionFields } from './animation-controls'
import { canRecordPoint, recordTransform, transformAt } from '@shared/video/animation'
import { useMemo } from 'react'
import { useStore } from 'zustand'
import { toast } from '@renderer/components/ui/toast'
import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  FlipHorizontalIcon,
  RotateRight02Icon,
  FolderOpenIcon,
  ArrowRight01Icon,
  MagicWand01Icon,
  MusicNote01Icon,
  ImageAdd01Icon,
  Mic01Icon,
  ArrowReloadHorizontalIcon,
  Cancel01Icon,
} from '@hugeicons/core-free-icons'
import {
  clipLocked,
  MAX_KEYFRAMES,
  TRANSFORM_KEYS,
  VIDEO_FACES,
  VIDEO_INKS,
  VIDEO_MOTIONS,
  isSound,
  isText,
  textDefaults,
} from '@shared/video'
import { Button } from '@renderer/components/ui/button'
import { Switch } from '@renderer/components/ui/switch'
import { Textarea } from '@renderer/components/ui/textarea'
import { GlideList } from '@renderer/components/glide-list'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Choice, Field, NumberField, Tool } from './controls'
import { sourceLength, availableDuration, sourceFrames } from '@shared/video/timing'
import { shots, uid } from '@shared/video/operations'
import { previewPart } from './use-template-action'
import { catalogTemplate, resourceName } from '@shared/video/catalog'
import { findTemplate, templateName } from '@shared/video/template-catalog'
import { templateParts } from '@shared/video/templates'
import { shotCaptions, syncNarration } from '@shared/video/captions'
import { SceneFields } from './scene-controls'
import { SceneArtwork } from './scene-artwork'
import { filmstripFrame, useWorkspace } from './context'

export type InspectorTab = 'content' | 'motion' | 'timing' | 'script' | 'effects' | 'grade'

function TemplateGroup() {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, selected, select, play, referenceTemplate, catalog } = useWorkspace()
  const parts = useMemo(() => selected && templateParts(doc, selected), [doc, selected])
  const item = findTemplate(selected?.template?.id)
  if (!parts || !selected?.template || item?.kind !== 'film') return null
  const ref = selected.template.resource ?? selected.template
  const resource = catalogTemplate(catalog, ref.id, ref.version)
  const available = resource?.kind === 'film' && resource.params.id === item.id
  const locale = i18n.language.startsWith('zh') ? 'zh-CN' : 'en'
  const name = available ? resourceName(resource, locale) : templateName(item, locale)
  return (
    <section className="kv-template-group">
      <div className="kv-heading">
        <b className="flex-1 truncate" title={name}>
          {name}
        </b>
        <small className="text-secondary truncate">
          {t('templateShots', { count: parts.length })}
        </small>
      </div>
      <GlideList
        rows=".kv-template-shot"
        className="kv-template-strip"
        aria-label={t('templateStory')}
      >
        {parts.map(({ scene }, index) => (
          <button
            type="button"
            className="kv-template-shot focus-ring"
            key={scene.id}
            title={scene.scene.title}
            aria-pressed={index === selected.template?.slot}
            onClick={() => {
              select(scene, true)
              const { poster, start } = previewPart(parts[index], doc.fps)
              play.showPoster(poster, start)
            }}
          >
            <span className="truncate">{t(`templateRoles.${item.slots[index].role}`)}</span>
          </button>
        ))}
      </GlideList>
      <Button
        size="xs"
        variant="outline"
        disabled={!available}
        onClick={() =>
          referenceTemplate({
            op: 'template',
            mode: 'customize',
            clip: selected.id,
            template: { id: ref.id, version: ref.version, locale },
          })
        }
      >
        <HugeiconsIcon icon={MagicWand01Icon} size={14} strokeWidth={1.9} />
        {t('templateAIGroup')}
      </Button>
    </section>
  )
}

export function Inspector({
  close,
  tab,
  setTab,
}: {
  close: () => void
  tab: InspectorTab
  setTab: (tab: InspectorTab) => void
}) {
  const {
    doc,
    selected: original,
    play,
    posters,
    stills,
    change: save,
    apply,
    media,
    generate,
    reference,
  } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const follow = tab === 'content' && original && !isSound(original.track)
  const at = useStore(play.store, (s) => (follow && !s.playing ? s.frame : -1))
  if (!original) return null
  const frame = at - original.start
  const pose = transformAt(original, Math.max(0, Math.min(frame, original.duration - 1)))
  const c = original.keyframes?.length
    ? {
        ...original,
        x: Math.round(pose.x),
        y: Math.round(pose.y),
        scale: Math.round(pose.scale),
        rotation: Math.round(pose.rotation),
        opacity: Math.round(pose.opacity),
      }
    : original
  const change: typeof save = (fields, group) => {
    if (!original.keyframes?.length || !TRANSFORM_KEYS.some((key) => fields[key] !== undefined)) {
      save(fields, group)
      return
    }
    play.pause()
    const local = Math.max(0, Math.min(play.frame() - original.start, original.duration - 1))
    if (!canRecordPoint(original, local)) {
      toast(t('pointLimit', { count: MAX_KEYFRAMES }), undefined, { tone: 'warning' })
      return
    }
    if (local !== frame) play.seek(doc, original.start + local)
    save(recordTransform(original, local, fields), group && group + ':' + local)
  }
  const main = c.track === 'main'
  const locked = clipLocked(doc, c)
  const shot = c.shot
  const shotLocked = !!shot && !!doc.lockedShots?.includes(shot)
  const asset = doc.assets.find((a) => a.id === c.asset)
  const visual = c.asset
    ? c
    : shot && doc.clips.find((item) => item.track === 'main' && item.shot === shot)
  const visualAsset = asset ?? (visual && doc.assets.find((item) => item.id === visual.asset))
  const poster =
    visual &&
    visualAsset &&
    (filmstripFrame(
      visualAsset,
      stills[visualAsset.id],
      (visual.trim ?? 0) + sourceFrames(visual) / 2,
    ) ??
      posters[visualAsset.id])
  const text = isText(c.track)
  const sound = isSound(c.track)
  const resetTransform = {
    x: 0,
    y: textDefaults(c.track).y,
    scale: 100,
    rotation: 0,
    opacity: 100,
    flipX: undefined,
    crop: 0,
  }
  const section = tab === 'grade' ? 'effects' : tab
  const tabs: { value: InspectorTab; label: string }[] = [
    { value: 'content', label: t(sound ? 'audioTab' : text ? 'text' : 'visualTab') },
  ]
  if (!sound)
    tabs.push({ value: 'motion', label: t('motion') }, { value: 'effects', label: t('fxTab') })
  tabs.push({ value: 'timing', label: t('timingTab') })
  if (main) tabs.push({ value: 'script', label: t('scriptTab') })
  const groups = shots(doc)
  const row = groups.find((s) => s.first.shot === c.shot)
  const frames = sourceLength(doc, c)
  const maxLength = frames && !c.loop ? availableDuration(c, frames) : doc.fps * 86400 - c.start
  const number = (
    key:
      | 'x'
      | 'y'
      | 'scale'
      | 'rotation'
      | 'crop'
      | 'opacity'
      | 'size'
      | 'strength'
      | 'stroke'
      | 'volume'
      | 'fadeIn'
      | 'fadeOut',
    value: number,
    min: number,
    max: number,
    slider = true,
  ) => (
    <NumberField
      label={t(key)}
      min={min}
      max={max}
      value={c[key] ?? value}
      change={(n) => change({ [key]: n }, key)}
      slider={slider}
    />
  )
  return (
    <aside className="kv-inspector">
      <div className="kv-inspector-tabs">
        <SegmentedControl<InspectorTab>
          size="small"
          itemClassName="px-1.5 text-small"
          aria-label={t('props')}
          value={section}
          segments={tabs}
          onChange={(next) => setTab(next === 'effects' && !c.effects?.length ? 'grade' : next)}
        />
        <Tool icon={Cancel01Icon} label={t('close')} action={close} />
      </div>
      <div className="kv-properties" key={section}>
        {tab === 'content' && original.template && <TemplateGroup />}
        {shot && (tab === 'timing' || shotLocked) && (
          <div className="kv-shot-lock">
            <Field label={t('lockShot')}>
              <Switch
                size="sm"
                aria-label={t('lockShot')}
                checked={shotLocked}

                onCheckedChange={(value) =>
                  apply({
                    ...doc,
                    lockedShots: value
                      ? [...(doc.lockedShots ?? []), shot]
                      : doc.lockedShots?.filter((s) => s !== shot),
                  })
                }
              />
            </Field>
          </div>
        )}
        {locked && !shotLocked && <p className="kv-info">{t('locked')}</p>}
        <fieldset disabled={locked} className="min-w-0">
          {tab === 'content' && !text && (
            <section className="kv-source">
              {c.scene ? (
                <div className="relative aspect-video overflow-hidden rounded-md">
                  <SceneArtwork scene={c.scene} />
                </div>
              ) : poster && !sound ? (
                <img loading="lazy" src={poster} alt="" draggable={false} />
              ) : (
                <HugeiconsIcon
                  icon={sound ? MusicNote01Icon : FolderOpenIcon}
                  strokeWidth={1.9}
                  size={18}
                />
              )}
              <div>
                <b className="truncate" title={asset?.name}>
                  {c.sound
                    ? resourceNames.sounds[c.sound]
                    : c.scene
                      ? t(c.scene.kind)
                      : (asset?.name ?? t('missingShot'))}
                </b>
                <span className="truncate tabular-nums">
                  {t(`tracks.${c.track}`)} · {(c.duration / doc.fps).toFixed(2)}s
                </span>
              </div>
              <Tool
                icon={FolderOpenIcon}
                label={asset ? t('replace', { name: asset.name }) : t('choose')}
                action={media}
                disabled={locked}
              />
            </section>
          )}
          {tab === 'content' && c.scene && <SceneFields clip={c} scene={c.scene} />}
          {tab === 'timing' && (
            <section>
              <NumberField
                label={t('start')}
                value={c.start}
                max={doc.fps * 86400 - c.duration}
                change={(start) => change({ start })}
              />
              <NumberField
                label={t('duration')}
                value={Number((c.duration / doc.fps).toFixed(3))}
                min={1 / doc.fps}
                max={maxLength / doc.fps}
                step={0.1}
                change={(n) => change({ duration: Math.round(n * doc.fps) })}
              />
              {c.scene && (
                <NumberField
                  label={t('sceneOffset')}
                  value={c.trim ?? 0}
                  max={doc.fps * 86400}
                  change={(trim) => change({ trim })}
                />
              )}
              {frames && (
                <NumberField
                  label={t('trim')}
                  value={(c.trim ?? 0) % frames}
                  max={c.loop ? frames - 1 : frames - sourceFrames(c)}
                  change={(trim) => change({ trim })}
                />
              )}
              {asset?.frames && asset.kind !== 'image' && (
                <NumberField
                  label={t('clipSpeed')}
                  min={0.25}
                  max={4}
                  step={0.01}
                  value={Number((sourceFrames(c) / c.duration).toFixed(3))}
                  change={(rate) => {
                    const sourceDuration = sourceFrames(c)
                    const duration = Math.max(
                      Math.ceil(sourceDuration / 4),
                      Math.round(sourceDuration / rate),
                    )
                    change({
                      duration,
                      sourceDuration: duration === sourceDuration ? undefined : sourceDuration,
                    })
                  }}
                />
              )}
              {c.track === 'music' && !c.shot && !c.start && (
                <Field label={t('followEnd')}>
                  <Switch
                    size="sm"
                    aria-label={t('followEnd')}
                    checked={c.followEnd ?? c.duration === groups.at(-1)?.end}
                    onCheckedChange={(followEnd) => change({ followEnd })}
                  />
                </Field>
              )}
              {!main && (
                <Field label={t('follow')}>
                  <Choice
                    label={t('follow')}
                    items={['', ...groups.map((s) => s.first.shot!)]}
                    value={c.shot ?? ''}
                    display={(id) =>
                      id
                        ? t('shot', { n: groups.findIndex((s) => s.first.shot === id) + 1 })
                        : t('absolute')
                    }
                    onChange={(id) => change({ shot: id || undefined })}
                  />
                </Field>
              )}
              {main && row && row.first.id !== c.id && (
                <Button variant="outline" size="xs" onClick={() => change({ shot: uid() })}>
                  {t('splitShot')}
                </Button>
              )}
            </section>
          )}
          {tab === 'content' && text && (
            <section>
              <Textarea
                aria-label={t('text')}
                value={c.text ?? ''}
                maxLength={4000}
                onChange={(e) => change({ text: e.target.value }, 'text')}
              />
              <TextFields clip={original} />
              <Field label={t('face')}>
                <Choice
                  label={t('face')}
                  items={VIDEO_FACES}
                  value={c.face ?? 'sans'}
                  display={(v) => t(v)}
                  onChange={(face) => change({ face })}
                />
              </Field>
              {number('size', textDefaults(c.track).size, 8, 300)}
              <Field label={t('ink')}>
                <Choice
                  label={t('ink')}
                  items={VIDEO_INKS}
                  value={c.ink ?? 'light'}
                  display={(v) => t(v)}
                  onChange={(ink) => change({ ink })}
                />
              </Field>
              <Field label={t('align')}>
                <Choice
                  label={t('align')}
                  items={['left', 'center', 'right'] as const}
                  value={c.align ?? 'center'}
                  display={(v) => t(v)}
                  onChange={(align) => change({ align })}
                />
              </Field>
              {number('stroke', 0, 0, 16)}
              <Field label={t('background')}>
                <Switch
                  size="sm"
                  aria-label={t('background')}
                  checked={c.background ?? c.track === 'subtitle'}
                  onCheckedChange={(background) => change({ background })}
                />
              </Field>
            </section>
          )}
          {tab === 'content' && !sound && (
            <>
              <section>
                <div className="kv-heading">
                  <b>{t('transform')}</b>
                  <span className="flex-1" />
                  <Tool
                    label={t('resetTransform')}
                    icon={ArrowReloadHorizontalIcon}
                    disabled={
                      !c.keyframes?.length &&
                      !c.flipX &&
                      !c.crop &&
                      TRANSFORM_KEYS.every((key) => pose[key] === resetTransform[key])
                    }
                    action={() => change(resetTransform)}
                  />
                </div>
                <Keyframes clip={original} frame={frame} />
                {number('scale', 100, 1, 500)}
                <div className="kv-axes">
                  <span>{t('position')}</span>
                  <NumberField
                    label="X"
                    min={-150}
                    max={150}
                    value={c.x ?? 0}
                    change={(x) => change({ x }, 'x')}
                  />
                  <NumberField
                    label="Y"
                    min={-150}
                    max={150}
                    value={c.y ?? textDefaults(c.track).y}
                    change={(y) => change({ y }, 'y')}
                  />
                </div>
                {number('rotation', 0, -360, 360)}
                <Field label={t('direction')}>
                  <div className="kv-direction">
                    {!text && (
                      <Button
                        size="xs"
                        variant="secondary"
                        aria-pressed={!!c.flipX}
                        onClick={() => change({ flipX: !c.flipX })}
                      >
                        <HugeiconsIcon icon={FlipHorizontalIcon} size={14} strokeWidth={1.9} />
                        {t('flipX')}
                      </Button>
                    )}
                    <Button
                      size="xs"
                      variant="secondary"
                      aria-label={t('turnRight')}
                      title={t('turnRight')}
                      onClick={() => change({ rotation: ((c.rotation ?? 0) + 90) % 360 })}
                    >
                      <HugeiconsIcon icon={RotateRight02Icon} size={14} strokeWidth={1.9} />
                      90°
                    </Button>
                  </div>
                </Field>
              </section>
              <section>
                <b>{t('composite')}</b>
                {number('opacity', 100, 0, 100)}
                {!text && !c.scene && (
                  <Field label={t('fit')}>
                    <Choice
                      label={t('fit')}
                      items={['cover', 'contain'] as const}
                      value={c.fit ?? 'cover'}
                      display={(v) => t(v)}
                      onChange={(fit) => change({ fit })}
                    />
                  </Field>
                )}
                {!text && number('crop', 0, 0, 49)}
              </section>
            </>
          )}
          {(tab === 'effects' || tab === 'grade') && !sound && (
            <VisualControls clip={original} tab={tab} choose={setTab} />
          )}
          {tab === 'motion' && main && <TransitionFields clip={original} />}
          {tab === 'motion' && <LayerAnimation clip={original} />}

          {tab === 'motion' && (
            <section>
              <b>{t('motionStyle')}</b>
              <GlideList rows=".kv-preset" className="kv-presets">
                {VIDEO_MOTIONS.map((motion) => (
                  <button
                    key={motion}
                    type="button"
                    disabled={locked}
                    className="kv-preset focus-ring"
                    aria-pressed={motion === (c.motion ?? 'none')}
                    onClick={() => change({ motion })}
                  >
                    <span className="kv-example" data-effect={motion}>
                      {poster && !text ? (
                        <img className="kv-example-content" src={poster} alt="" draggable={false} />
                      ) : (
                        <span className="kv-example-content truncate">
                          {(c.scene?.title || c.text)?.slice(0, 4) || 'Aa'}
                        </span>
                      )}
                    </span>
                    {t(motion)}
                  </button>
                ))}
              </GlideList>
              {['push', 'pull', 'pan'].includes(c.motion ?? '') && number('strength', 12, 0, 100)}
            </section>
          )}
          {((tab === 'content' && sound) || (tab === 'timing' && asset?.kind === 'video')) && (
            <section>
              <Field label={t('muted')}>
                <Switch
                  size="sm"
                  aria-label={t('muted')}
                  checked={!!c.muted}
                  onCheckedChange={(muted) => change({ muted })}
                />
              </Field>
              {number('volume', 100, 0, 100)}
            </section>
          )}
          {((tab === 'content' && sound) || tab === 'motion') && (
            <section>
              {number('fadeIn', 0, 0, Math.min(c.duration, 3600))}
              {number('fadeOut', 0, 0, Math.min(c.duration, 3600))}
            </section>
          )}
          {tab === 'content' && sound && <AudioControls key={original.id} clip={original} />}
        </fieldset>
        {tab === 'content' && !sound && (
          <Button
            className="kv-open-motion"
            size="sm"
            variant="ghost"
            onClick={() => setTab('motion')}
          >
            <b>{t('motionStyle')}</b>
            <span className="flex-1 truncate text-right text-secondary">
              {t(c.motion ?? 'none')}
            </span>
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.9} />
          </Button>
        )}
        {tab === 'script' && main && (
          <section>
            <div className="kv-heading">
              <b>{t('prompt')}</b>
              <span className="flex-1" />
              <Tool
                icon={ImageAdd01Icon}
                label={t('image')}
                disabled={locked || !c.prompt?.trim()}
                action={() => generate(c, 'image')}
              />
            </div>
            <Textarea
              aria-label={t('prompt')}
              value={c.prompt ?? ''}
              disabled={locked}
              maxLength={4000}
              onChange={(e) => change({ prompt: e.target.value }, 'prompt')}
            />
            <div className="kv-heading">
              <b>{t('narration')}</b>
              <span className="flex-1" />
              <Tool
                icon={Mic01Icon}
                label={t('voice')}
                disabled={shotLocked || !c.narration?.trim() || doc.locked.includes('voice')}
                action={() => generate(c, 'voice')}
              />
            </div>
            <Textarea
              aria-label={t('narration')}
              value={c.narration ?? ''}
              disabled={locked}
              maxLength={4000}
              onChange={(e) => change({ narration: e.target.value }, 'narration')}
            />
            <Button
              variant="outline"
              size="xs"
              disabled={shotLocked || !c.narration || doc.locked.includes('subtitle')}
              onClick={() => {
                const next = syncNarration(doc, c)
                apply(next, shotCaptions(next, c.shot!)[0]?.id)
              }}
            >
              {t('toSubtitle')}
            </Button>
          </section>
        )}
      </div>
      <div className="kv-quote">
        <Button size="sm" variant="secondary" className="w-full" onClick={() => reference()}>
          <HugeiconsIcon icon={MagicWand01Icon} size={15} strokeWidth={1.9} />
          {t(c.scene || c.template ? 'templateAIClip' : 'quote')}
        </Button>
      </div>
    </aside>
  )
}
