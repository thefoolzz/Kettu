import {
  emptyVideo,
  videoProblem,
  type VideoProject,
  type VideoAsset,
  type VideoMedia,
} from '@shared/video'
import { uid } from '@shared/video/operations'
import { readJson, writeJson } from '@renderer/lib/storage'

export interface SavedTemplate {
  id: string
  name: string
  ratio: VideoProject['ratio']
  fps: VideoProject['fps']
  clips: VideoProject['clips']
  media: VideoMedia[]
}

function usedMedia(doc: VideoProject) {
  return new Set(doc.clips.map((clip) => clip.asset))
}

// Store only positional media slots. Artifact paths and library keys belong to the source project.
export function captureTemplate(doc: VideoProject, name: string): SavedTemplate {
  const used = usedMedia(doc)
  const inputs = doc.assets.filter((a) => used.has(a.id))
  const slots = new Map(inputs.map((a, i) => [a.id, 'slot' + i]))
  const clips = doc.clips.map((c) => ({ ...c, asset: c.asset ? slots.get(c.asset) : undefined }))
  return {
    id: uid(),
    name: name.trim(),
    ratio: doc.ratio,
    fps: doc.fps,
    clips,
    media: inputs.map((a) => a.kind),
  }
}

function validSaved(value: unknown): value is SavedTemplate {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).some((k) => !['id', 'name', 'ratio', 'fps', 'clips', 'media'].includes(k))
  )
    return false
  const { id, name, ratio, fps, clips, media } = value as SavedTemplate
  if (
    typeof id !== 'string' ||
    !id ||
    id.length > 80 ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 80 ||
    !Array.isArray(media) ||
    media.length > 1000 ||
    !Array.isArray(clips) ||
    !clips.length
  )
    return false
  const assets = media.map((kind, i) => ({
    kind,
    id: 'slot' + i,
    name: 'slot',
    path:
      kind === 'image'
        ? 'images/' + i + '.png'
        : 'media/' + i + (kind === 'video' ? '.mp4' : '.wav'),
    frames: 5184000,
  }))
  return !videoProblem({ ...emptyVideo(), ratio, fps, clips, assets })
}
export function loadSaved(key: string): SavedTemplate[] {
  const items = readJson<unknown>(key, [])
  return Array.isArray(items) ? items.filter(validSaved) : []
}
export function saveTemplates(key: string, items: SavedTemplate[]) {
  return items.every(validSaved) && JSON.stringify(items).length <= 1000000 && writeJson(key, items)
}
export function restoreSavedLayout(doc: VideoProject, item: SavedTemplate): VideoProject | null {
  if (doc.lockedShots?.length || doc.locked.length || !validSaved(item)) return null
  if (doc.fps !== item.fps && doc.assets.some((a) => a.frames !== undefined)) return null
  // Match the same order used at capture before drawing on unused imports.
  const used = usedMedia(doc)
  const ordered = doc.assets.toSorted((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)))
  const available = new Map<VideoMedia, VideoAsset[]>()
  for (const a of ordered) {
    const list = available.get(a.kind) ?? []
    list.push(a)
    available.set(a.kind, list)
  }
  const ids = new Map<string, string>()
  for (const [i, kind] of item.media.entries()) {
    const asset = available.get(kind)?.shift()
    if (!asset) return null
    ids.set('slot' + i, asset.id)
  }
  const clips = item.clips.map((c) => ({ ...c, asset: c.asset ? ids.get(c.asset) : undefined }))
  const next = { ...doc, clips, ratio: item.ratio, fps: item.fps }
  return videoProblem(next) ? null : next
}
