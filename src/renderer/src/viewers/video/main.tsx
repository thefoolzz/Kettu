import './video.css'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Film01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Player } from '@remotion/player'
import type { ViewerConfig, ViewerView } from '@shared/artifact-types'
import { parseVideo, videoLength, videoSize } from '@shared/video'
import { openingVisual, scenePosterFrame } from '@shared/video/scenes'
import { VideoComposition } from '@renderer/features/artifacts/video/composition'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { markReady } from '../common/boot'
import { mount } from '../common/mount'
import { useContent } from '../common/use-content'

export function Reader({ config, view }: { config: ViewerConfig; view: ViewerView }) {
  const { t } = useTranslation('viewers')
  const { text, failed } = useContent(config)
  const thumbnail = view === 'thumbnail'
  useEffect(() => {
    if (!thumbnail || (text === null && !failed)) return
    const frame = requestAnimationFrame(() => void markReady())
    return () => cancelAnimationFrame(frame)
  }, [thumbnail, text, failed])
  if (failed) return <p>{t('load.failed')}</p>
  if (text === null) return <Skeleton className="size-full" />
  const project = parseVideo(text)
  const { width, height } = videoSize(project.ratio)
  const sources = Object.fromEntries(
    project.assets.flatMap((a) => (a.path ? [[a.id, new URL(a.path, location.href).href]] : [])),
  )
  const local = project.assets.some((a) => a.key)
  const duration = videoLength(project)
  const opening = thumbnail ? openingVisual(project) : undefined
  const poster = opening?.scene ? scenePosterFrame(opening, project.fps) : (opening?.start ?? 0)
  if (thumbnail && !duration)
    return (
      <main className="video-reader text-secondary" aria-label={t('video.empty')}>
        <HugeiconsIcon icon={Film01Icon} strokeWidth={1.9} size="20vmin" />
      </main>
    )
  return (
    <main className="video-reader">
      {duration > 0 && (
        <Player
          component={VideoComposition}
          inputProps={{ project, sources }}
          compositionWidth={width}
          compositionHeight={height}
          fps={project.fps}
          durationInFrames={duration}
          initialFrame={poster}
          controls={view === 'normal'}
          style={{ width: '100%', height: '100%' }}
        />
      )}
      {(!duration || (local && !(thumbnail && opening?.scene))) && (
        <p>{t(duration ? 'video.local' : 'video.empty')}</p>
      )}
    </main>
  )
}
mount((config, view) => <Reader config={config} view={view} />)
