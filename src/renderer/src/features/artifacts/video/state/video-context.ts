import type { VideoClip } from '@shared/video'
import { end, shots } from '@shared/video/operations'
import { pairedTemplateClip, templateParts } from '@shared/video/templates'
import { templateFrames } from '@shared/video/template-input'
import { findTemplate } from '@shared/video/template-catalog'
import {
  catalogSound,
  catalogTemplate,
  templatePreset,
  type VideoResource,
} from '@shared/video/catalog'
import { setPaneSelection, useArtifactsStore } from '@renderer/stores/artifacts'
import type { Snapshot } from './project-history'
import type { TemplateAction, VideoSelection } from '../reference'

function target(id: string, panel: string, { doc, version, status }: Snapshot) {
  const pending: VideoSelection['pending'] =
    status === 'saved' ? undefined : status === 'conflict' ? 'changed' : status
  return { id, panel, version, fps: doc.fps, pending }
}

export function clipSelection(
  id: string,
  panel: string,
  state: Snapshot,
  clip: VideoClip,
  frame: number | undefined,
  pinned: boolean,
  posters: Record<string, string>,
  list = shots(state.doc),
): VideoSelection {
  const index = list.findIndex((s) => s.first.shot === clip.shot)
  const asset = list[index]?.first.asset
  const pair = pairedTemplateClip(state.doc, clip)
  return {
    ...target(id, panel, state),
    clip: clip.id,
    shot: clip.shot,
    track: clip.track,
    start: clip.start,
    end: end(clip),
    scene: clip.scene?.kind,
    sceneClip: pair?.scene ? pair.id : undefined,
    mainClip: pair?.track === 'main' ? pair.id : undefined,
    template: clip.template,
    frame: frame !== undefined && frame >= clip.start && frame < end(clip) ? frame : undefined,
    number: index + 1,
    pinned,
    thumb: asset ? posters[asset] : undefined,
  }
}

export function templateSelection(
  id: string,
  catalog: VideoResource[],
  panel: string,
  state: Snapshot,
  operation: TemplateAction,
  browsing: boolean,
  focusedSlot?: number,
): VideoSelection | null {
  const { doc } = state
  const resource =
    operation.op === 'template'
      ? catalogTemplate(catalog, operation.template.id, operation.template.version)
      : undefined
  const label =
    operation.op === 'sound' ? catalogSound(catalog, operation.sound, operation.version) : resource
  const base = {
    ...target(id, panel, state),
    operation,
    ratio: doc.ratio,
    browsing,
    pinned: false,
    ...(label && { resourceName: { name: label.name, nameZh: label.nameZh } }),
  }
  const clip = 'clip' in operation && doc.clips.find((c) => c.id === operation.clip)
  if ('clip' in operation && operation.clip && !clip) return null
  if (operation.op !== 'template') return base
  if (!resource) return null
  const input = templatePreset(resource, operation.template, operation.mode)
  const item = findTemplate(input.id)
  if (!item) return null
  if (operation.mode === 'fit') return doc.clips.some((c) => c.track === 'main') ? base : null
  if (
    'after' in operation &&
    operation.after &&
    !doc.clips.some((c) => c.track === 'main' && c.shot === operation.after)
  )
    return null
  const parts = operation.mode === 'customize' && clip ? templateParts(doc, clip) : null
  if (operation.mode === 'customize' && (!parts || !clip || clip.template?.id !== item.id))
    return null
  const frames = templateFrames(
    item,
    input,
    doc.fps,
    parts?.map(({ main, scene }) => main ?? scene),
    doc.assets,
  )
  if (!frames) return null
  const slots = item.slots.map(({ kind, role }, index) => {
    const part = parts?.[index]
    const duration = !parts && clip ? clip.duration : frames[index]
    return {
      kind,
      role,
      seconds: duration / doc.fps,
      clip: part?.scene.id,
      main: part?.main?.id,
    }
  })
  const focus = focusedSlot ?? (clip ? clip.template?.slot : undefined)
  return { ...base, slots, focusedSlot: slots.length > 1 ? focus : undefined }
}

export function offeredVideo(id: string, panel: string | null) {
  const current = useArtifactsStore.getState().paneSelection
  const video = current?.sessionId === panel && !current.pictures ? current.video : null
  return video?.id === id ? video : null
}

export function offeredTemplate(id: string, panel: string | null) {
  const video = offeredVideo(id, panel)
  return video && 'operation' in video ? video : null
}

export function offerVideo(
  title: string,
  frame: () => number,
  video: VideoSelection,
  inChat = false,
) {
  setPaneSelection({
    sessionId: video.panel,
    artifactId: video.id,
    title,
    anchor: {
      path: 'video.json',
      version: video.version,
      page: null,
      offset: null,
      tag: null,
      text: '',
      missing: false,
    },
    video: {
      ...video,
      inChat,
      // Sample at send time without subscribing the chat composer to playback ticks.
      get playhead() {
        return frame()
      },
    },
  })
}
