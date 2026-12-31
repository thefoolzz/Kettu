import { useTranslation } from 'react-i18next'
import { isVideoEdit } from '@shared/video'

/** Old replies only contained a fenced edit. Preserve their meaning as plain text on replay. */
export default function LegacyVideoText({ code }: { code: string }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  function format(field: string, value: unknown) {
    if (typeof value === 'boolean') return t(value ? 'enabled' : 'disabled')
    if (['align', 'motion', 'face', 'ink', 'fit'].includes(field)) return t(value as 'center')
    return String(value)
  }
  let edit: unknown
  try {
    if (code.length <= 64000) edit = JSON.parse(code)
  } catch {
    // Unrecognized fences keep the original text.
  }
  if (!isVideoEdit(edit)) return <pre className="whitespace-pre-wrap">{code}</pre>
  if ('operations' in edit) return t('timeline')
  if ('set' in edit && edit.set.scene) return edit.set.scene.title || t(edit.set.scene.kind)
  if ('shots' in edit) return t('append', { count: edit.shots.length })
  if (edit.set.motion && edit.set.strength !== undefined && Object.keys(edit.set).length === 2)
    return t('legacyMotion', { motion: t(edit.set.motion), strength: edit.set.strength })
  return Object.entries(edit.set)
    .map(([field, value]) => {
      const label = t(field === 'duration' ? 'durationFrames' : (field as 'strength'))
      return label + ' ' + format(field, value)
    })
    .join(' · ')
}
