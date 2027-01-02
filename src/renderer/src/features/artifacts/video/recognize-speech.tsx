import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { sourceFrames } from '@shared/video/timing'
import { hostAt } from '@renderer/lib/host'
import { Button } from '@renderer/components/ui/button'
import { toast } from '@renderer/components/ui/toast'
import { useWorkspace } from './context'

export function RecognizeSpeech() {
  const { doc, id, selected, transcribe } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [available, setAvailable] = useState(false)
  const [task, setTask] = useState<string>()
  const file = doc.assets.find((a) => a.id === selected?.asset)
  const eligible = !!transcribe && !!file && file.kind !== 'image'
  useEffect(() => {
    if (!eligible) return
    let live = true
    void hostAt(null, 'artifacts.videoModels', undefined).then(
      (catalog) => {
        if (live) setAvailable(!!catalog.transcription)
      },
      () => {
        if (live) setAvailable(false)
      },
    )
    return () => {
      live = false
    }
  }, [eligible, id])
  async function recognize() {
    if (!transcribe || !selected || task) return
    setTask(selected.id)
    try {
      await transcribe(selected)
    } catch {
      toast(t('speechFailed'), undefined, { tone: 'warning' })
    } finally {
      setTask(undefined)
    }
  }
  if (!task && (!eligible || !available || !selected)) return null
  const long = selected && (selected.loop || sourceFrames(selected) > doc.fps * 120)
  const locked =
    doc.locked.includes('subtitle') ||
    !!(selected?.shot && doc.lockedShots?.includes(selected.shot))
  return (
    <div className="flex flex-col gap-1">
      <Button
        size="xs"
        variant="outline"
        disabled={!task && (locked || !!long)}
        onClick={() => {
          if (task) void hostAt(null, 'artifacts.stopVideoMedia', { id, clip: task })
          else void recognize()
        }}
      >
        {t(task ? 'speechCancel' : 'speechDetect')}
      </Button>
      <span className="text-secondary text-meta">{t(long ? 'speechLimit' : 'speechEstimate')}</span>
    </div>
  )
}
