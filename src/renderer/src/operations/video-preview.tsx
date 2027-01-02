import { useEffect, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { MusicNote01Icon, PlayIcon } from '@hugeicons/core-free-icons'
import { TemplateSample } from '@renderer/features/artifacts/video/template-sample'
import { VisualFrame } from '@renderer/features/artifacts/video/visual-frame'
import { transitionStyle } from '@renderer/features/artifacts/video/transition-style'
import landscape from '@renderer/assets/onboarding/scene-self-hosted-day.webp'
import night from '@renderer/assets/onboarding/scene-account-night.webp'
import { Skeleton } from '@renderer/components/ui/skeleton'
import {
  isSoundResource,
  isTemplateResource,
  templateLayout,
  validResourceParams,
  resourceQuery,
  type ResourceFile,
  type VideoResource,
} from '@shared/video/catalog'
import { useWords } from './words'

export function Artwork({ item }: { item: VideoResource }) {
  const { i18n } = useWords()
  if (isTemplateResource(item) && validResourceParams(item.kind, item.params)) {
    return (
      <TemplateSample
        item={templateLayout(item, 30)}
        locale={i18n.language.startsWith('zh') ? 'zh-CN' : 'en'}
      />
    )
  }
  if (item.kind === 'filter' || item.kind === 'effect')
    return (
      <VisualFrame
        clip={{
          duration: 60,
          ...(item.kind === 'filter' ? { grade: item.params } : { effects: [item.params] }),
        }}
        fps={30}
        frame={24}
      >
        <img src={landscape} className="size-full object-cover" alt="" />
      </VisualFrame>
    )
  if (item.kind === 'transition') {
    const p = item.params
    const styles = transitionStyle(
      p.transition,
      0.42,
      p.transitionDirection,
      p.transitionIntensity,
      0.09,
    )
    return (
      <>
        <img
          src={landscape}
          style={styles.previous}
          className="absolute inset-0 size-full object-cover"
          alt=""
        />
        <img
          src={night}
          style={styles.incoming}
          className="absolute inset-0 size-full object-cover"
          alt=""
        />
        {styles.light && <i style={styles.light} />}
      </>
    )
  }
  return (
    <HugeiconsIcon
      icon={isSoundResource(item) ? MusicNote01Icon : PlayIcon}
      size={22}
      strokeWidth={1.9}
    />
  )
}

// Covers use data URLs to stay within the console's image policy. Media uses revocable blob URLs.
async function mediaSource(blob: Blob, slot: ResourceFile) {
  if (slot !== 'cover') return URL.createObjectURL(blob)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}
export function FilePreview({
  item,
  slot,
  token,
  upload,
  compact,
}: {
  item: VideoResource
  slot: ResourceFile
  token: string
  upload?: File
  compact?: boolean
}) {
  const { t } = useWords()
  const [src, show] = useState<string>()
  const path = '/api/staff/video-assets?' + resourceQuery(item, slot)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    const load = async () => {
      if (upload) return upload
      const response = await fetch(path, {
        signal: controller.signal,
        redirect: 'error',
        credentials: 'omit',
        headers: { authorization: 'Bearer ' + token },
      })
      if (!response.ok) throw new Error()
      return response.blob()
    }
    void load()
      .then((blob) => mediaSource(blob, slot))
      .then((value) => {
        if (controller.signal.aborted) URL.revokeObjectURL(value)
        else {
          url = value
          show(value)
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) show('')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [path, slot, upload, token])
  if (src === undefined) return <Skeleton className="h-10 w-full" />
  if (!src)
    return compact ? (
      <Artwork item={item} />
    ) : (
      <span role="alert" className="text-danger">
        {t('videoInvalidFile')}
      </span>
    )
  if (slot === 'cover') return <img src={src} className="size-full object-cover" alt="" />
  if (slot === 'audio') return <audio controls className="h-10 w-full" src={src} />
  return <video controls playsInline className="max-h-60 w-full rounded-xl" src={src} />
}
