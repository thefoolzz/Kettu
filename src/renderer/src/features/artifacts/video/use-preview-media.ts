import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MediaPreview, VideoApi } from '@shared/video-api'
import { isSound, type VideoAsset, type VideoProject } from '@shared/video'
import { toast } from '@renderer/components/ui/toast'
import { readJson, writeJson, removeKey } from '@renderer/lib/storage'

type Quality = 'auto' | 'original' | 'half' | 'quarter'

export function usePreviewMedia(
  id: string,
  version: number,
  local: VideoApi | undefined,
  media: { asset: VideoAsset; key: string }[],
  doc: VideoProject,
  previews: Record<string, MediaPreview>,
) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const preference = 'kettu.video.preview.' + id
  const [quality, choose] = useState<Quality>(() => {
    const saved = readJson<unknown>(preference, null)
    return saved === 'original' || saved === 'half' || saved === 'quarter' ? saved : 'auto'
  })
  const [clearing, setClearing] = useState(false)
  const [cache, setCache] = useState<Record<string, string | null>>({})
  const requests = useRef(new Map<string, Promise<string>>())
  const videos = useMemo(() => media.filter(({ asset }) => asset.kind === 'video'), [media])
  const targets = useMemo(() => {
    if (quality === 'original' || !videos.length) return []
    const visible = new Set(
      doc.clips
        .filter((c) => !isSound(c.track) && !doc.hidden?.includes(c.track))
        .map((c) => c.asset),
    )
    const proxy = quality === 'auto' ? 'half' : quality
    return videos
      .filter(
        ({ asset, key }) =>
          visible.has(asset.id) && (quality !== 'auto' || previews[key]?.suggestProxy),
      )
      .map(({ asset, key }) => ({ asset: asset.id, key: proxy + ':' + key, proxy }))
  }, [quality, videos, doc.clips, doc.hidden, previews])

  useEffect(() => {
    if (!local || clearing || !targets.length) return
    let live = true
    void (async () => {
      for (const { asset, key, proxy } of targets) {
        if (!live) return
        let loading = requests.current.get(key)
        if (!loading) {
          loading = local.preview(id, { version, asset, proxy }).then((r) => {
            if (!r.proxy) throw new Error('No video proxy')
            return r.proxy
          })
          requests.current.set(key, loading)
        }
        const url = await loading.catch(() => null)
        // A newer effect may be waiting on this same encoder after a timeline edit.
        if (!live || requests.current.get(key) !== loading) return
        if (url === null) requests.current.delete(key)
        setCache((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }))
      }
    })()
    return () => {
      live = false
    }
  }, [local, id, version, targets, clearing])

  const urls = useMemo(() => {
    return Object.fromEntries(
      targets.flatMap(({ asset, key }) => {
        const url = cache[key]
        return url ? [[asset, url] as const] : []
      }),
    )
  }, [cache, targets])
  function select(q: Quality) {
    if (clearing || q === quality) return
    if (q === 'auto') removeKey(preference)
    else writeJson(preference, q)
    choose(q)
  }
  async function clear() {
    if (!local || clearing) return
    select('original')
    setClearing(true)
    const running = Array.from(requests.current.values())
    requests.current.clear()
    setCache({})
    try {
      // A previous quality's encoder may still be finishing its atomic rename.
      await Promise.allSettled(running)
      let failures = false
      for (const { asset } of videos) {
        await local.preview(id, { version, asset: asset.id, proxy: 'clear' }).catch(() => {
          failures = true
        })
      }
      toast(t(failures ? 'previewClearFailed' : 'previewCleared'))
    } finally {
      setClearing(false)
    }
  }
  return {
    quality,
    select,
    clear,
    clearing,
    pending: targets.some(({ key }) => cache[key] === undefined),
    failed: targets.some(({ key }) => cache[key] === null),
    urls,
    available: !!local && videos.length > 0,
  }
}

export type PreviewMedia = ReturnType<typeof usePreviewMedia>
