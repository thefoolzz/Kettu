import { useTranslation } from 'react-i18next'
import { videoLength, type VideoProject } from '@shared/video'
import { end } from '@shared/video/operations'
import { scenePosterFrame } from '@shared/video/scenes'
import { applyTemplate, templateParts, type TemplatePart } from '@shared/video/templates'
import type { TemplateOperation } from '@shared/video/template-input'
import type { TemplateLocale } from '@shared/video/template-catalog'
import { toast } from '@renderer/components/ui/toast'
import { useWorkspace } from './context'

export interface TemplatePreview {
  project: VideoProject
  parts: TemplatePart[]
  start: number
  end: number
}

export function previewTemplate(
  doc: VideoProject,
  op: TemplateOperation,
  instance?: string,
): TemplatePreview | null {
  const project = applyTemplate(doc, op, instance)
  if (typeof project === 'string') return null
  if (op.mode === 'fit') return { project, parts: [], start: 0, end: videoLength(project) }
  const target =
    op.mode === 'replace' || op.mode === 'customize'
      ? project.clips.find((c) => c.id === op.clip)
      : project.clips[doc.clips.length]
  const parts = target && templateParts(project, target)
  if (!parts) return null
  return {
    project,
    parts,
    start: Math.min(...parts.map((p) => p.scene.start)),
    end: Math.max(...parts.map((p) => end(p.scene))),
  }
}

export function useTemplateAction() {
  const { doc, apply, play } = useWorkspace()
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const locale: TemplateLocale = i18n.language.startsWith('zh') ? 'zh-CN' : 'en'
  function commit(op: TemplateOperation, preview = previewTemplate(doc, op), index = 0) {
    if (!preview) {
      toast(t('templateMissing'), undefined, { tone: 'warning' })
      return false
    }
    const { project, parts } = preview
    const clip = parts[index]?.scene
    if (!apply(project, clip?.id)) return false
    play.pause()
    if (clip) play.showPoster(scenePosterFrame(clip, project.fps), clip.start)
    return true
  }
  return { commit, locale }
}
