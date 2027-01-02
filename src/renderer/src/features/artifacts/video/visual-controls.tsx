import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { resourceName } from '@shared/video/catalog'
import { useResources } from './state/resources'
import { useStore } from 'zustand'
import {
  ArrowUp01Icon,
  ArrowDown01Icon,
  Delete02Icon,
  MagicWand01Icon,
  ArrowReloadHorizontalIcon,
} from '@hugeicons/core-free-icons'
import { clipLocked, MAX_KEYFRAMES, type VideoClip } from '@shared/video'
import {
  PHASES,
  GRADE_KEYS,
  gradeMinimum,
  type Grade,
  type Phase,
  type VideoEffect,
} from '@shared/video/visual-catalog'
import { animationFrame, phaseFrames, effectStrength } from '@shared/video/visual-motion'
import { Button } from '@renderer/components/ui/button'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Switch } from '@renderer/components/ui/switch'
import { Choice, Field, Tool, NumberField } from './controls'
import { useWorkspace } from './context'
import { SaveGrade } from './saved-grades'

export function LayerAnimation({ clip }: { clip: VideoClip }) {
  const { doc, change, referenceTemplate, play, catalog } = useWorkspace()
  const resources = useResources('animation')
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const [phase, choose] = useState<Phase>('enter')
  const value = clip[phase]
  const items = catalog
    .filter((item) => item.kind === 'animation')
    .filter((item) => item.params.phase === phase)
  const matches = items.filter(({ params }) => params.animation.kind === value?.kind)
  const chosen =
    matches.find(
      ({ params }) =>
        params.animation.frames === value?.frames && params.animation.strength === value?.strength,
    ) ?? matches[0]
  const frames = value?.frames ?? phaseFrames(phase, doc.fps)
  return (
    <section>
      <div className="kv-heading">
        <b className="flex-1">{t('fxAnimation')}</b>
        {value && (
          <Tool
            label={t('templateAI')}
            icon={MagicWand01Icon}
            action={() =>
              referenceTemplate({ op: 'animate', clip: clip.id, set: { [phase]: value } })
            }
          />
        )}
      </div>
      <SegmentedControl<Phase>
        size="small"
        value={phase}
        aria-label={t(`fxPhase.${phase}`)}
        segments={PHASES.map((key) => ({ value: key, label: t(`fxPhase.${key}`) }))}
        onChange={choose}
      />
      <Field label={t(`fxPhase.${phase}`)}>
        <Choice
          label={t(`fxPhase.${phase}`)}
          value={chosen?.id ?? value?.kind ?? 'none'}
          items={['none', ...items.map((item) => item.id)]}
          display={(id) => {
            const item = items.find((entry) => entry.id === id)
            return item
              ? resourceName(item, i18n.language)
              : id === 'none' || !value
                ? t('none')
                : resourceNames.animations[value.kind]
          }}
          onChange={(id) => {
            const item = items.find((entry) => entry.id === id)
            change({ [phase]: item ? { ...value, ...item.params.animation } : undefined })
            if (item) resources.remember(item)
            play.showPoster(
              animationFrame(clip, phase, item?.params.animation.frames ?? frames),
              clip.start,
            )
          }}
        />
      </Field>
      {value && (
        <>
          <NumberField
            label={t(phase === 'cycle' ? 'fxCycle' : 'fxDuration')}
            min={1}
            max={3600}
            value={frames}
            change={(frames) => {
              change({ [phase]: { ...value, frames } })
              play.showPoster(animationFrame(clip, phase, frames), clip.start)
            }}
          />
          {value.kind !== 'turn' && (
            <NumberField
              label={t('fxStrength')}
              slider
              max={100}
              value={value.strength ?? (phase === 'cycle' ? 50 : 100)}
              change={(strength) => change({ [phase]: { ...value, strength } }, phase + 'Strength')}
            />
          )}
        </>
      )}
    </section>
  )
}

function EffectEditor({
  clip,
  effect,
  index,
}: {
  clip: VideoClip
  effect: VideoEffect
  index: number
}) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const { doc, change, referenceTemplate, play } = useWorkspace()
  const effects = clip.effects!
  const from = effect.from ?? 0
  const local = useStore(play.store, (s) => (s.playing ? -1 : s.frame - clip.start))
  const at = local - from
  const length = effect.duration ?? Math.max(1, clip.duration - from)
  const point = effect.points?.find((p) => p.frame === at)
  const enabled = at >= 0 && at < length && local >= 0 && local < clip.duration
  const automated = !!effect.points?.length
  const canRecord = enabled && (!!point || (effect.points?.length ?? 0) < MAX_KEYFRAMES)
  const strength = Math.round(effectStrength(effect, Math.max(0, at)))
  function patch(fields: Partial<VideoEffect>, group?: string) {
    change({ effects: effects.with(index, { ...effect, ...fields }) }, group && index + ':' + group)
  }
  function move(offset: number) {
    const next = effects.toSpliced(index, 1)
    next.splice(index + offset, 0, effect)
    change({ effects: next })
  }
  function setPoint(strength?: number) {
    const points = (effect.points ?? []).filter((p) => p.frame !== at)
    if (strength !== undefined) points.push({ frame: at, strength })
    patch({ points: points.sort((a, b) => a.frame - b.frame) }, 'intensity:' + at)
  }
  return (
    <section className="kv-effect-edit">
      <div className="kv-heading">
        <Switch
          size="sm"
          aria-label={t('fxShow')}
          checked={!effect.disabled}
          onCheckedChange={(on) => patch({ disabled: !on })}
        />
        <b className="flex-1 truncate" title={resourceNames.effects[effect.kind]}>
          {resourceNames.effects[effect.kind]}
        </b>
        <Tool label={t('fxUp')} icon={ArrowUp01Icon} disabled={!index} action={() => move(-1)} />
        <Tool
          label={t('fxDown')}
          icon={ArrowDown01Icon}
          disabled={index === effects.length - 1}
          action={() => move(1)}
        />
        <Tool
          label={t('fxRemove')}
          icon={Delete02Icon}
          action={() => change({ effects: effects.toSpliced(index, 1) })}
        />
      </div>
      <NumberField
        slider
        label={t('fxStrength')}
        max={100}
        value={strength}
        disabled={automated && !canRecord}
        change={(s) => (automated ? setPoint(s) : patch({ strength: s }, 'strength'))}
      />
      <div className="kv-heading">
        <Button
          variant="outline"
          size="xs"
          disabled={!canRecord}
          onClick={() => setPoint(point ? undefined : strength)}
        >
          {t(point ? 'removePoint' : 'fxPoint')}
        </Button>
        <span className="flex-1" />
        <Tool
          label={t('templateAI')}
          icon={MagicWand01Icon}
          action={() => referenceTemplate({ op: 'effect', clip: clip.id, index, set: effect })}
        />
      </div>
      <NumberField
        label={t('fxStart')}
        min={Math.min(0, from)}
        max={Math.max(clip.duration - 1, from)}
        value={from}
        change={(from) => patch({ from })}
      />
      <NumberField
        label={t('fxLength')}
        min={1}
        max={Math.max(1, clip.duration - from, length)}
        value={length}
        change={(duration) => patch({ duration })}
      />
      {effect.points?.length ? (
        <div className="kv-effect-points">
          {effect.points.map((p) => (
            <Button
              size="xs"
              variant={point === p ? 'secondary' : 'ghost'}
              disabled={from + p.frame < 0 || from + p.frame >= clip.duration}
              key={p.frame}
              onClick={() => {
                play.pause()
                play.seek(doc, clip.start + from + p.frame)
              }}
            >
              {p.frame} · {p.strength}%
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  )
}

export function VisualControls({
  clip,
  tab,
  choose,
}: {
  clip: VideoClip
  tab: 'effects' | 'grade'
  choose: (tab: 'effects' | 'grade') => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, change, compare, apply } = useWorkspace()
  const grade = clip.grade ?? {}
  const effects = clip.effects ?? []
  function gradeAll(grade: Grade) {
    apply({
      ...doc,
      clips: doc.clips.map((c) =>
        c.track === 'main' && c.id !== clip.id && !clipLocked(doc, c) ? { ...c, grade } : c,
      ),
    })
  }
  return (
    <>
      <section>
        <SegmentedControl<'effects' | 'grade'>
          aria-label={t('fxTab')}
          size="small"
          value={tab}
          onChange={choose}
          segments={[
            { value: 'effects', label: t('fxStack') },
            { value: 'grade', label: t('gradeTab') },
          ]}
        />
        <Button
          size="xs"
          variant="outline"
          disabled={!effects.length && !Object.keys(grade).length}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            compare(clip.id)
          }}
          onLostPointerCapture={() => compare()}
          onKeyDown={(e) => {
            if (e.key === ' ') compare(clip.id)
          }}
          onKeyUp={() => compare()}
          onBlur={() => compare()}
        >
          {t('fxBefore')}
        </Button>
      </section>
      {tab === 'effects' ? (
        <>
          {effects.map((effect, index) => (
            <EffectEditor clip={clip} effect={effect} key={index} index={index} />
          ))}
          <section>
            {effects.length ? (
              <Button size="xs" variant="outline" onClick={() => change({ effects: [] })}>
                {t('fxClear')}
              </Button>
            ) : (
              <span className="text-secondary text-small">{t('fxInstructions')}</span>
            )}
          </section>
        </>
      ) : (
        <section>
          <div className="kv-heading">
            <b className="flex-1">{t('gradeTab')}</b>
            <Tool
              icon={ArrowReloadHorizontalIcon}
              label={t('resetGrade')}
              disabled={!clip.grade}
              action={() => change({ grade: undefined })}
            />
          </div>
          {GRADE_KEYS.map((key) => (
            <NumberField
              slider
              key={key}
              label={t(`gradeFields.${key}`)}
              value={grade[key] ?? 0}
              min={gradeMinimum(key)}
              max={100}
              change={(n) => change({ grade: { ...grade, [key]: n } }, 'grade:' + key)}
            />
          ))}
          <Button
            size="xs"
            variant="outline"
            onClick={() => gradeAll(grade)}
            disabled={
              !doc.clips.some((c) => c.track === 'main' && c.id !== clip.id && !clipLocked(doc, c))
            }
          >
            {t('fxCopy')}
          </Button>
          <SaveGrade grade={grade} />
        </section>
      )}
    </>
  )
}
