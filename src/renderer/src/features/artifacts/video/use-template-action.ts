import { useTranslation } from 'react-i18next'
import { videoLength, type VideoProject } from '@shared/video'
import { clamp, end } from '@shared/video/operations'
import { scenePosterFrame } from '@shared/video/scenes'
import { applyTemplate, templateParts, type TemplatePart } from '@shared/video/templates'
import type { TemplateOperation } from '@shared/video/template-input'
import type { TemplateLocale } from '@shared/video/template-catalog'
import {
  catalogTemplate,
  templateMusic,
  type TemplateResource,
  type VideoResource,
} from '@shared/video/catalog'
import { toast } from '@renderer/components/ui/toast'
import { useWorkspace } from './context'
import { useResources } from './state/resources'

export function previewPart(part: TemplatePart, fps: number) {
  // The user can trim the graphics layer independently of the underlying footage.
  const shot = part.main ?? part.scene
  const start = shot.start
  const until = end(shot)
  const poster = clamp(scenePosterFrame(part.scene, fps), start, until - 1)
  return { ...part, start, end: until, poster }
}

export interface TemplatePreview {
  project: VideoProject
  parts: ReturnType<typeof previewPart>[]
  start: number
  end: number
}

export function previewTemplate(
  doc: VideoProject,
  op: TemplateOperation,
  catalog: VideoResource[],
  instance?: string,
): TemplatePreview | null {
  const project = applyTemplate(doc, op, instance, catalog)
  if (typeof project === 'string') return null
  if (op.mode === 'fit') return { project, parts: [], start: 0, end: videoLength(project) }
  const target =
    op.mode === 'replace' || op.mode === 'customize'
      ? project.clips.find((c) => c.id === op.clip)
      : project.clips[doc.clips.length]
  const members = target && templateParts(project, target)
  if (!members) return null
  const parts = members.map((part) => previewPart(part, project.fps))
  return {
    project,
    parts,
    start: Math.min(...parts.map((p) => p.start)),
    end: Math.max(...parts.map((p) => p.end)),
  }
}

export function suggestedSettings(
  item: TemplateResource,
  doc: VideoProject,
  catalog: VideoResource[],
) {
  if (item.kind !== 'film') return {}
  const scored = doc.clips.some((c) => c.track === 'music' && !c.template && !c.muted)
  return {
    music: scored || doc.locked.includes('music') ? null : (templateMusic(item, catalog) ?? null),
    soundCuts: (item.params.soundCuts ?? true) && !doc.locked.includes('sfx'),
    captions: (item.params.captions ?? true) && !doc.locked.includes('subtitle'),
    totalSeconds: item.params.totalSeconds,
  }
}

export function useTemplateAction() {
  const resources = useResources('templates')
  const { doc, apply, play, catalog } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const locale: TemplateLocale = i18n.language.startsWith('zh') ? 'zh-CN' : 'en'
  function commit(op: TemplateOperation, preview = previewTemplate(doc, op, catalog), index = 0) {
    if (!preview) {
      toast(t('templateMissing'), undefined, { tone: 'warning' })
      return false
    }
    const { project, parts } = preview
    const part = parts[index]
    if (!apply(project, part?.scene.id)) return false
    const item = catalogTemplate(catalog, op.template.id, op.template.version)
    if (item) resources.remember(item)
    play.pause()
    if (part) play.showPoster(part.poster, part.start)
    return true
  }
  return { commit, locale, resources }
}
