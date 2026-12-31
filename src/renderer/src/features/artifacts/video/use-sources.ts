import { useEffect, useMemo, useRef, useState } from 'react'
import type { MediaPreview } from '@shared/video-api'
import type { VideoProject } from '@shared/video'
import { soundKey, type SoundId } from '@shared/video/audio-catalog'
import { artifactHost } from '@renderer/lib/host'

export function useSources(id: string, version: number, doc: VideoProject) {
  const [sources, setSources] = useState<Record<string, string>>({})
  const local = artifactHost(id) === null ? window.kettu.video : undefined
  const [attempt, retry] = useState(0)
  const [sounds, setSounds] = useState<Record<string, string>>({})
  const [audioFailed, failAudio] = useState('')
  const soundIds = Array.from(new Set(doc.clips.flatMap((c) => (c.sound ? [c.sound] : []))))
    .sort()
    .join(',')
  useEffect(() => {
    if (!local) return
    let live = true
    const wanted = soundIds ? (soundIds.split(',') as SoundId[]) : []
    const missing = wanted.filter((id) => !sounds[soundKey(id)])
    if (!missing.length) return
    void Promise.allSettled(
      missing.map(async (id) => [soundKey(id), await local.sound(id)] as const),
    ).then((results) => {
      if (!live) return
      const urls = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
      failAudio(urls.length !== missing.length ? soundIds : '')
      if (urls.length) setSounds((prev) => ({ ...prev, ...Object.fromEntries(urls) }))
    })
    return () => {
      live = false
    }
  }, [local, soundIds, sounds, attempt])
  const [unavailable, setUnavailable] = useState(false)
  const [ready, setReady] = useState(false)
  const [derived, update] = useState<Record<string, MediaPreview>>({})
  const requested = useRef(new Map<string, Promise<MediaPreview | null>>())
  const media = useMemo(() => doc.assets.map((a) => [a.id, a.key ?? a.path] as const), [doc.assets])
  const sourceKeys = JSON.stringify(media)
  const loaded = useRef('')
  useEffect(() => {
    if (!local || !ready) return
    let live = true
    void (async () => {
      for (const asset of doc.assets) {
        if (!live) return
        const key = asset.key ?? asset.path
        if (!key || (!asset.key && asset.kind === 'image')) continue
        let request = requested.current.get(key)
        if (!request) {
          // A freshly imported asset may still be waiting for its first autosave.
          request = local
            .preview(id, { version, asset: asset.id })
            .catch(() => (asset.key ? local.preview(id, asset.key).catch(() => null) : null))
          requested.current.set(key, request)
        }
        const result = await request
        if (!live) return
        if (result) update((prev) => (prev[key] === result ? prev : { ...prev, [key]: result }))
        else requested.current.delete(key)
      }
    })()
    return () => {
      live = false
    }
  }, [local, id, version, doc.assets, ready, attempt])
  const display = useMemo(() => {
    const posters: Record<string, string> = {}
    const stills: Record<string, string[]> = {}
    const peaks: Record<string, number[]> = {}
    const playback = { ...sources, ...sounds }
    for (const asset of doc.assets) {
      const preview = derived[asset.key ?? asset.path!]
      if (!Object.hasOwn(sources, asset.id)) continue
      if (preview?.poster) posters[asset.id] = preview.poster
      else if (asset.kind === 'image') posters[asset.id] = sources[asset.id]
      if (preview?.peaks.length) peaks[asset.id] = preview.peaks
      if (preview?.stills?.length) stills[asset.id] = preview.stills
      if (preview?.proxy) playback[asset.id] = preview.proxy
    }
    return { posters, peaks, stills, sources: playback }
  }, [sources, sounds, derived, doc.assets])
  useEffect(() => {
    if (!local || loaded.current === sourceKeys) return
    let live = true
    void local.sources(id, version).then(
      (urls) => {
        if (!live) return
        if (media.every(([id]) => Object.hasOwn(urls, id))) loaded.current = sourceKeys
        setSources((old) =>
          Object.fromEntries(
            media.flatMap(([id]) => {
              const url = Object.hasOwn(urls, id) ? urls[id] : old[id]
              return url ? [[id, url]] : []
            }),
          ),
        )
        setReady(true)
        setUnavailable(false)
      },
      () => {
        if (live) {
          setReady(true)
          setUnavailable(true)
        }
      },
    )
    return () => {
      live = false
    }
  }, [id, version, sourceKeys, media, local, attempt])
  return {
    ...display,
    local,
    failed: unavailable || (!!audioFailed && soundIds === audioFailed),
    ready: ready || !local,
    retry: () => {
      loaded.current = ''
      requested.current.clear()
      retry((n) => n + 1)
    },
    remember: (map: Record<string, string>) => setSources((old) => ({ ...old, ...map })),
  }
}
