import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { Add01Icon, ChartBarLineIcon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { clipLocked, type VideoClip } from '@shared/video'
import {
  sceneEntrance,
  SCENE_KINDS,
  SCENE_PALETTES,
  SCENE_LIMITS,
  type SceneKind,
  type ScenePatch,
  type VideoScene,
} from '@shared/video/scenes'
import { shots } from '@shared/video/operations'
import { sceneDefault } from '@shared/video/template-catalog'
import { useTemplateAction } from './use-template-action'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import { Input } from '@renderer/components/ui/input'
import { useWorkspace } from './context'
import { Choice, Field, NumberField, Tool } from './controls'
import { SceneArtwork } from './scene-artwork'

function useSceneDefaults() {
  const { i18n } = useTranslation()
  return (kind: SceneKind) => sceneDefault(kind, i18n.language.startsWith('zh') ? 'zh-CN' : 'en')
}

export function SceneMenu() {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { commit, locale } = useTemplateAction()
  const { doc, play } = useWorkspace()
  function insert(kind: SceneKind) {
    const current = play.frame()
    const start = shots(doc).findLast((shot) => shot.start <= current)?.end ?? 0
    commit({ op: 'template', frame: start, template: { id: kind, locale } })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" />}
        aria-label={t('dynamicScene')}
        title={t('dynamicScene')}
        disabled={doc.locked.includes('main')}
      >
        <HugeiconsIcon icon={ChartBarLineIcon} strokeWidth={1.9} className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {SCENE_KINDS.map((kind) => (
          <DropdownMenuItem key={kind} onClick={() => insert(kind)}>
            <div className="relative aspect-video w-16 overflow-hidden rounded-sm" aria-hidden>
              <SceneArtwork scene={sceneDefault(kind, locale)} />
            </div>
            {t(kind)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SceneFields({ clip, scene }: { clip: VideoClip; scene: VideoScene }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { change, doc } = useWorkspace()
  const defaults = useSceneDefaults()
  const locked = clipLocked(doc, clip)
  const update = (value: VideoScene, group?: string) => change({ scene: value }, group)
  return (
    <section className="kv-scene-fields">
      <Field label={t('sceneType')}>
        <Choice
          label={t('sceneType')}
          items={SCENE_KINDS}
          value={scene.kind}
          display={(v) => t(v)}
          disabled={locked}
          onChange={(kind) => {
            if (kind !== scene.kind)
              update({
                ...defaults(kind),
                title: scene.title,
                palette: scene.palette,
                layout: scene.layout,
                photo: scene.photo,
                extraPhotos: scene.extraPhotos,
                backdrop: scene.backdrop,
                ...('subtitle' in scene && 'subtitle' in defaults(kind)
                  ? { subtitle: scene.subtitle }
                  : {}),
                ...('rows' in scene && 'rows' in defaults(kind) ? { rows: scene.rows } : {}),
                enterFrames: scene.enterFrames,
              })
          }}
        />
      </Field>
      <SceneParameters
        clip={clip}
        scene={scene}
        fps={doc.fps}
        locked={locked}
        update={(fields, group) => update({ ...scene, ...fields }, group)}
      />
    </section>
  )
}

export function SceneParameters({
  clip,
  scene,
  fps,
  locked,
  update,
}: {
  clip: VideoClip
  scene: VideoScene
  fps: number
  locked: boolean
  update: (fields: ScenePatch, group?: string) => void
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <>
      <Input
        aria-label={t('sceneTitle')}
        placeholder={t('sceneTitle')}
        value={scene.title}
        maxLength={SCENE_LIMITS.title}
        onChange={(e) => update({ title: e.target.value }, 'scene-title')}
      />
      {'subtitle' in scene && (
        <Input
          aria-label={t('sceneSubtitle')}
          placeholder={t('sceneSubtitle')}
          value={scene.subtitle}
          maxLength={SCENE_LIMITS.subtitle}
          onChange={(e) => update({ subtitle: e.target.value }, 'scene-subtitle')}
        />
      )}
      {scene.kind === 'counter' && (
        <>
          <NumberField
            label={t('sceneValue')}
            value={scene.value}
            step={0.01}
            min={-SCENE_LIMITS.value}
            max={SCENE_LIMITS.value}
            change={(value) => update({ value })}
          />
          <Field label={t('sceneUnit')}>
            <Input
              aria-label={t('sceneUnit')}
              className="max-w-28 text-right"
              value={scene.unit}
              maxLength={SCENE_LIMITS.unit}
              onChange={(e) => update({ unit: e.target.value }, 'scene-unit')}
            />
          </Field>
        </>
      )}
      {'rows' in scene && (
        <div className="kv-scene-data">
          <div className="kv-heading">
            <b className="flex-1">{t('sceneRows')}</b>
            <Tool
              icon={Add01Icon}
              label={t('addSceneRow')}
              disabled={locked || scene.rows.length >= SCENE_LIMITS.rows}
              action={() => update({ rows: [...scene.rows, { label: '', value: 0 }] })}
            />
          </div>
          {scene.rows.map((row, i) => {
            const n = i + 1
            return (
              <div key={i} className="kv-data-row">
                <Input
                  aria-label={t('sceneRowLabel', { n })}
                  value={row.label}
                  maxLength={SCENE_LIMITS.label}
                  placeholder={t('sceneRowLabel', { n })}
                  onChange={(e) =>
                    update(
                      { rows: scene.rows.with(i, { ...row, label: e.target.value }) },
                      'scene-row-' + i,
                    )
                  }
                />
                <NumberField
                  label={t('sceneRowValue', { n })}
                  value={row.value}
                  step={0.01}
                  max={SCENE_LIMITS.value}
                  change={(value) => update({ rows: scene.rows.with(i, { ...row, value }) })}
                />
                <Tool
                  icon={Cancel01Icon}
                  label={t('deleteSceneRow', { n })}
                  disabled={locked || scene.rows.length === 1}
                  action={() => update({ rows: scene.rows.toSpliced(i, 1) })}
                />
              </div>
            )
          })}
        </div>
      )}
      <Field label={t('templateBackdrop')}>
        <Choice
          label={t('templateBackdrop')}
          items={['solid', 'shade', 'clear'] as const}
          value={scene.backdrop ?? 'solid'}
          display={(v) => t(`${v}Scene`)}
          disabled={locked}
          onChange={(backdrop) => update({ backdrop })}
        />
      </Field>
      <Field label={t('scenePalette')}>
        <Choice
          label={t('scenePalette')}
          items={SCENE_PALETTES}
          value={scene.palette}
          disabled={locked}
          display={(v) => t(v)}
          onChange={(palette) => update({ palette })}
        />
      </Field>
      <NumberField
        label={t('enterFrames')}
        min={1}
        max={SCENE_LIMITS.enterFrames}
        value={Math.max(1, sceneEntrance(clip, fps))}
        change={(enterFrames) => update({ enterFrames })}
      />
    </>
  )
}
