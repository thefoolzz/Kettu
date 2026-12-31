import type { VideoAsset, VideoProject } from '@shared/video'
import type { VideoSource } from '@shared/video-api'
import { uid } from '@shared/video/operations'

export function assetOf(source: VideoSource, fps: number): Promise<VideoAsset> {
  const { kind, key, name, receipt } = source
  const item: VideoAsset = { id: uid(), kind, key, name, ...(receipt ? { receipt } : {}) }
  if (kind === 'image') return Promise.resolve(item)
  return new Promise((resolve, reject) => {
    const media = document.createElement(kind)
    const timeout = setTimeout(() => finish(false), 20000)
    function finish(ok: boolean) {
      const duration = media.duration
      clearTimeout(timeout)
      media.onloadedmetadata = null
      media.onerror = null
      media.removeAttribute('src')
      media.load()
      if (ok && Number.isFinite(duration) && duration > 0)
        resolve({ ...item, frames: Math.max(1, Math.round(duration * fps)) })
      else reject(new Error('Unsupported media'))
    }
    media.preload = 'metadata'
    media.onloadedmetadata = () => finish(true)
    media.onerror = () => finish(false)
    media.src = source.url
  })
}

export async function importSources(doc: VideoProject, items: VideoSource[]) {
  const assets = [...doc.assets]
  const urls: Record<string, string> = {}
  const added: VideoAsset[] = []
  for (const item of items) {
    let asset = assets.find((a) => a.key === item.key)
    if (!asset) {
      asset = await assetOf(item, doc.fps)
      assets.push(asset)
    }
    urls[asset.id] = item.url
    added.push(asset)
  }
  return { doc: { ...doc, assets }, urls, added }
}
