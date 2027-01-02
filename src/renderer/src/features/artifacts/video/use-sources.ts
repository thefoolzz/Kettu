import { useEffect, useMemo, useRef, useState } from 'react'
import type { MediaPreview } from '@shared/video-api'
import type { VideoProject } from '@shared/video'
import { soundKey, type SoundId } from '@shared/video/audio-catalog'
import { usePreviewMedia } from './use-preview-media'
import { artifactHost } from '@renderer/lib/host'
import { useStore } from 'zustand'
import type { Transport } from './state/transport'

// Changing a playing video's URL resets the decoder, even when the proxy is already cached.
export function usePlaybackSources(
  play: Transport,
  project: VideoProject,
  sources: Record<string, string>,
) {
  const playing = useStore(play.store, (state) => state.playing)
  const [current, setCurrent] = useState({ project, sources, incoming: sources })
  if (
    current.project !== project ||
    current.incoming !== sources ||
    (!playing && current.sources !== sources)
  ) {
    const next = { ...sources }
    let deferred = false
    if (playing && current.project === project) {
      for (const { id, kind } of project.assets) {
        if (
          kind === 'video' &&
          Object.hasOwn(current.sources, id) &&
          Object.hasOwn(sources, id) &&
          current.sources[id] !== sources[id]
        ) {
          next[id] = current.sources[id]
          deferred = true
        }
      }
    }
    setCurrent({ project, sources: deferred ? next : sources, incoming: sources })
  }
  return current.sources
}

export function useSoundSources(
  id: string,
  doc: VideoProject,
  attempt = 0,
  existing?: Record<string, string>,
) {
  const local = artifactHost(id) === null ? window.kettu.video : undefined
  const [sounds, setSounds] = useState<Record<string, string>>({})
  const [audioFailed, failAudio] = useState('')
  const soundIds = Array.from(new Set(doc.clips.flatMap((c) => (c.sound ? [c.sound] : []))))
    .sort()
    .join(',')
  useEffect(() => {
    if (!local) return
    let live = true
    const wanted = soundIds ? (soundIds.split(',') as SoundId[]) : []
    const missing = wanted.filter((id) => !sounds[soundKey(id)] && !existing?.[soundKey(id)])
    if (!missing.length) return
    void Promise.allSettled(
      missing.map(async (id) => [soundKey(id), await local.sound(id)] as const),
    ).then((results) => {
      if (!live) return
      const urls = results.flatMap((r) => (r.status === 'fulfilled' && r.value[1] ? [r.value] : []))
      failAudio(urls.length !== missing.length ? soundIds : '')
      if (urls.length) setSounds((prev) => ({ ...prev, ...Object.fromEntries(urls) }))
    })
    return () => {
      live = false
    }
  }, [local, soundIds, sounds, attempt, existing])
  return { sounds, failed: !!audioFailed && soundIds === audioFailed }
}

export function useSources(
  id: string,
  version: number,
  doc: VideoProject,
  sums: ReadonlyMap<string, string> | null,
) {
  const [sources, setSources] = useState<Record<string, string>>({})
  const local = artifactHost(id) === null ? window.kettu.video : undefined
  const [attempt, retry] = useState(0)
  const { sounds, failed } = useSoundSources(id, doc, attempt)
  const [unavailable, setUnavailable] = useState(false)
  const [ready, setReady] = useState(false)
  const [derived, update] = useState<Record<string, MediaPreview>>({})
  const requested = useRef(new Map<string, Promise<MediaPreview | null>>())
  // An agent can replace the bytes at the same embedded path in a later version.
  const media = useMemo(
    () =>
      doc.assets.map((asset) => ({
        asset,
        key: asset.key ?? sums?.get(asset.path!) ?? version + ':' + asset.path,
      })),
    [doc.assets, sums, version],
  )
  const sourceKeys = JSON.stringify(media.map(({ asset, key }) => [asset.id, key]))
  const previewMedia = usePreviewMedia(id, version, local, media, doc, derived)
  const { urls } = previewMedia
  const loaded = useRef('')
  useEffect(() => {
    if (!local || !ready) return
    let live = true
    void (async () => {
      for (const { asset, key } of media) {
        if (!live) return
        if (!asset.key && asset.kind === 'image') continue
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
  }, [local, id, version, media, ready, attempt])
  const display = useMemo(() => {
    const posters: Record<string, string> = {}
    const stills: Record<string, string[]> = {}
    const peaks: Record<string, number[]> = {}
    const playback = { ...sources, ...sounds }
    for (const { asset, key } of media) {
      const preview = derived[key]
      if (!Object.hasOwn(sources, asset.id)) continue
      if (preview?.poster) posters[asset.id] = preview.poster
      else if (asset.kind === 'image') posters[asset.id] = sources[asset.id]
      if (preview?.peaks.length) peaks[asset.id] = preview.peaks
      if (preview?.stills?.length) stills[asset.id] = preview.stills
      if (Object.hasOwn(urls, asset.id)) playback[asset.id] = urls[asset.id]
    }
    return { posters, peaks, stills, sources: playback }
  }, [sources, sounds, derived, media, urls])
  useEffect(() => {
    if (!local || loaded.current === sourceKeys) return
    let live = true
    void local.sources(id, version).then(
      (urls) => {
        if (!live) return
        if (media.every(({ asset }) => Object.hasOwn(urls, asset.id))) loaded.current = sourceKeys
        setSources((old) =>
          Object.fromEntries(
            media.flatMap(({ asset: { id, key } }) => {
              const url = Object.hasOwn(urls, id) ? urls[id] : key && old[id]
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
    previewMedia,
    local,
    failed: unavailable || failed,
    ready: ready || !local,
    retry: () => {
      loaded.current = ''
      requested.current.clear()
      retry((n) => n + 1)
    },
    remember: (map: Record<string, string>) => setSources((old) => ({ ...old, ...map })),
  }
}
