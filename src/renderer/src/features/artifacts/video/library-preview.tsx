import { useEffect, useRef, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Film01Icon, Image01Icon, MusicNote01Icon } from '@hugeicons/core-free-icons'
import type { LibraryItem, VideoApi, VideoSource } from '@shared/video-api'
import { useInView } from '../use-in-view'

export function LibraryPreview({
  id,
  item,
  local,
}: {
  id: string
  item: LibraryItem | VideoSource
  local: VideoApi
}) {
  const box = useRef<HTMLSpanElement>(null)
  const visible = useInView(box)
  const [poster, setPoster] = useState<string | null>()
  const { key, kind } = item
  const imported = 'url' in item && kind === 'image' ? item.url : undefined
  useEffect(() => {
    if (!visible || poster !== undefined || imported || kind === 'audio') return
    let live = true
    void local.poster(id, key).then(
      (url) => live && setPoster(url),
      () => live && setPoster(null),
    )
    return () => {
      live = false
    }
  }, [visible, poster, imported, id, key, kind, local])
  const image = imported ?? poster
  return (
    <span
      ref={box}
      className="grid h-7 w-11 shrink-0 place-items-center overflow-hidden rounded-md bg-subtle text-secondary"
    >
      {image ? (
        <img src={image} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <HugeiconsIcon
          icon={kind === 'audio' ? MusicNote01Icon : kind === 'video' ? Film01Icon : Image01Icon}
          size={16}
          strokeWidth={1.9}
        />
      )}
    </span>
  )
}
