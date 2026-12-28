import { PICTURE_BATCH, type CanvasPicture } from '@shared/artifact-pictures'
import { ATTACHMENT_LIMIT, PROMPT_BYTES } from '@shared/attachments'
import { SELECTED_IMAGES_HEADER } from '@shared/prompt-blocks'
import { NAME_CHARS } from '@shared/canvas-doc'
import { toDataUrl } from '@shared/inline-html'
import { isPlatformProvider } from '@shared/providers'
import type { UserContent } from '@shared/thread'
import { emitAppEvent } from '@renderer/app/events'
import { block, boundary } from '@renderer/features/artifacts/anchors'
import { prepareImage } from '@renderer/features/session/composer/image-work'
import { pictureFile } from '@renderer/features/session/media/picture-source'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import { errorMessage, host } from '@renderer/lib/host'
import { i18n } from '@renderer/lib/i18n'
import {
  setPaneSelection,
  useArtifactsStore,
  type PictureSelection,
} from '@renderer/stores/artifacts'
import { useSessionsStore } from '@renderer/stores/sessions'
import {
  artifactShown,
  openSession,
  openSessionWithArtifact,
  useViewStore,
} from '@renderer/stores/view'
import { closeViewer, useViewerStore, type ViewerRequest } from '@renderer/stores/viewer'
import { expansion, type Expansion } from './picture-geometry'
import { checkSize, encode, inkLayer, maskEmpty, maskLayer, raster, type Drawing } from './pixels'

export function readItem(
  request: Pick<ViewerRequest, 'sessionId' | 'projectPath'>,
  item: ViewerItem,
) {
  return pictureFile({
    sessionId: request.sessionId,
    projectPath: request.projectPath,
    source: item.source,
    name: item.name,
  })
}

export async function prepareSet(files: readonly File[]): Promise<CanvasPicture[]> {
  if (!files.length || files.length > PICTURE_BATCH)
    throw new Error(i18n.t('artifacts:pictures.limit', { count: PICTURE_BATCH }))
  const pictures: CanvasPicture[] = []
  for (const file of files) {
    const name =
      file.name
        .replace(/\.[^.]+$/, '')
        .trim()
        .slice(0, NAME_CHARS) || i18n.t('session:viewer.image')
    pictures.push({ name, png: await raster(file) })
  }
  return pictures
}

export async function createSet(sessionId: string, items: ViewerItem[]) {
  const session = useSessionsStore.getState().byId[sessionId]
  if (!session) throw new Error(i18n.t('session:media.pictureGone'))
  const files: File[] = []
  for (const item of items)
    files.push(await readItem({ sessionId, projectPath: session.projectPath }, item))
  const pictures = await prepareSet(files)
  const title =
    pictures.length === 1
      ? pictures[0]!.name
      : i18n.t('artifacts:pictures.set', { name: pictures[0]!.name.slice(0, 64) })
  const { id } = await host('artifacts.writePictures', { op: 'create', sessionId, title, pictures })
  openSessionWithArtifact(sessionId, session.projectPath, id)
}

function annotationPlan(drawing: Drawing) {
  const regions = drawing.regions.filter((r) => r.steps.length)
  const separateHints = regions.length > 1 && regions.some((r) => r.text.trim())
  const ink = drawing.ink.length ? 1 : 0
  return {
    regions,
    separateHints,
    marks: regions.length + ink,
    files: (regions.length ? 1 : 0) + (separateHints ? regions.length : 0) + ink,
  }
}

async function annotations(
  file: File,
  drawing: Drawing,
  files: File[],
  lines: string[],
  offset: number,
) {
  const image = await createImageBitmap(file)
  const { width, height } = image
  image.close()
  checkSize(width, height)
  const { regions, separateHints, marks } = annotationPlan(drawing)
  if (drawing.regions.some((r) => !r.steps.length && r.text.trim()))
    throw new Error(i18n.t('artifacts:pictures.emptyRegion'))
  async function addMask(mask: OffscreenCanvas, name: string) {
    // The editor marks the selection with opaque ink. Image edits use transparent pixels.
    const context = mask.getContext('2d')!
    context.globalCompositeOperation = 'xor'
    context.fillRect(0, 0, width, height)
    files.push(new File([await encode(mask)], name, { type: 'image/png' }))
    return offset + files.length
  }
  // One edit accepts one mask. Keep separate guides only to associate notes with their areas.
  const union = regions.length > 1 ? maskLayer(width, height, []) : null
  for (const [i, region] of regions.entries()) {
    const mask = maskLayer(width, height, region.steps)
    if (maskEmpty(mask)) throw new Error(i18n.t('artifacts:pictures.emptyRegion'))
    union?.getContext('2d')!.drawImage(mask, 0, 0)
    if (union && !separateHints) continue
    lines.push(
      i18n.t(union ? 'artifacts:pictures.areaGuide' : 'artifacts:pictures.regionHint', {
        number: i + 1,
        index: await addMask(mask, `region-${i + 1}.png`),
        source: offset,
        text: region.text.trim(),
      }),
    )
  }
  if (union)
    lines.push(
      i18n.t('artifacts:pictures.combinedMask', {
        source: offset,
        index: await addMask(union, 'selection.png'),
      }),
    )
  if (drawing.ink.length) {
    const ink = inkLayer(width, height, drawing.ink)
    files.push(new File([await encode(ink)], 'ink.png', { type: 'image/png' }))
    lines.push(i18n.t('artifacts:pictures.inkHint', { index: offset + files.length }))
  }
  return marks
}

type PictureRequest = Pick<ViewerRequest, 'sessionId' | 'projectPath' | 'reference'>

// The built-in gateway accepts 1.5 MB of JSON. Leave 500 KB for history, tools and text
// after base64 expansion. Only the copies sent to chat share this allowance.
const PLATFORM_PICTURE_BYTES = 750_000

/** A board pick follows the selection; explicit annotations are prepared before leaving the viewer. */
export async function selectPictures(
  request: PictureRequest,
  targets: ViewerItem[],
  drawings?: Map<string, Drawing>,
  asReference = false,
  inline = false,
  expand?: Expansion,
  combine = false,
) {
  const { sessionId, reference } = request
  const first = targets[0]?.source
  if (!sessionId || !first) return
  const session = useSessionsStore.getState().byId[sessionId]
  if (!session) throw new Error(i18n.t('session:media.pictureGone'))
  const artifactId = first.kind === 'picture' ? first.id : null
  const names = targets.map((item) => item.name || i18n.t('session:viewer.image'))
  const picked: PictureSelection = {
    sessionId,
    artifactId,
    pictures: {
      id: boundary(names),
      names: asReference ? [] : names,
      reference: asReference ? names.join(' · ') : (reference?.name ?? undefined),
      marks: 0,
      output: asReference || combine ? 'new' : 'edit',
      versions: new Map(
        targets.flatMap(({ key, source }) =>
          source.kind === 'picture' ? [[key, source.version] as const] : [],
        ),
      ),
    },
  }
  const current = () =>
    drawings && !inline
      ? useViewerStore.getState().request === request && !useViewerStore.getState().closing
      : useArtifactsStore.getState().paneSelection === picked
  if (!drawings || inline) setPaneSelection(picked)
  const masks: NonNullable<PictureSelection['pictures']['masks']> = new Map()
  const images: UserContent[] = []
  const lines: string[] = []
  let thumb = ''
  let bytes = 0
  let marks = 0
  const managed = session.provider && isPlatformProvider(session.provider.providerId)
  let count = targets.length + (reference && !asReference ? 1 : 0)
  for (const item of targets) {
    const drawing = drawings?.get(item.key)
    if (!drawing) continue
    count += annotationPlan(drawing).files
  }
  const maxBytes = managed ? Math.floor(PLATFORM_PICTURE_BYTES / count) : undefined
  async function append(file: File, maxSide?: number) {
    if (images.length >= ATTACHMENT_LIMIT) throw new Error(i18n.t('artifacts:pictures.noRoom'))
    const prepared = await prepareImage(file, {
      maxBytes,
      maxSide,
      preserveAnimated: !managed,
    })
    if (!current()) return
    const size = prepared.scaled ?? prepared
    if (maxSide && Math.max(size.width, size.height) !== maxSide)
      throw new Error(i18n.t('composer:attachments.imageTooLarge'))
    thumb ||= prepared.thumb
    const url = toDataUrl(new Uint8Array(prepared.bytes), prepared.mimeType)
    const data = url.slice(url.indexOf(',') + 1)
    bytes += data.length
    if (bytes > PROMPT_BYTES) throw new Error(i18n.t('composer:attachments.tooLarge'))
    images.push({ type: 'ref', ref: { kind: 'image', mimeType: prepared.mimeType, data } })
    return prepared
  }
  try {
    if (count > ATTACHMENT_LIMIT) throw new Error(i18n.t('artifacts:pictures.noRoom'))
    for (const [index, item] of targets.entries()) {
      if (!current()) return
      const file = await readItem(request, item)
      if (!current()) return
      const original = await append(file)
      if (!original || !current()) return
      lines.push(
        i18n.t(asReference ? 'artifacts:pictures.referenceHint' : 'artifacts:pictures.targetHint', {
          index: images.length,
          name: names[index],
        }),
      )
      if (expand) {
        const { width, height } = original
        const box = expansion(width, height, expand)
        lines.push(
          i18n.t('artifacts:pictures.expandPlacement', {
            ...box,
            sourceWidth: width,
            sourceHeight: height,
          }),
        )
      }
      const drawing = drawings?.get(item.key)
      if (drawing) {
        const layers: File[] = []
        marks += await annotations(file, drawing, layers, lines, images.length)
        if (item.source.kind === 'picture' && picked.pictures.output === 'edit' && !expand) {
          const regions = drawing.regions.map((r) => r.steps).filter((steps) => steps.length)
          if (regions.length) masks.set(item.key, regions)
        }
        const { width, height } = original.scaled ?? original
        for (const layer of layers) await append(layer, Math.max(width, height))
      }
    }
    if (!current()) return
    if (reference && !asReference) {
      await append(await readItem(request, reference))
      lines.push(
        i18n.t('artifacts:pictures.referenceHint', { index: images.length, name: reference.name }),
      )
    }
    if (!current()) return
    if (picked.pictures.output === 'edit') lines.push(i18n.t('artifacts:pictures.returnHint'))
    const hints = `${SELECTED_IMAGES_HEADER}\n${block(picked.pictures.id, lines)}`
    bytes += new TextEncoder().encode(hints).byteLength + 2
    const ready: PictureSelection = {
      ...picked,
      pictures: { ...picked.pictures, marks, masks, ready: { thumb, images, hints, bytes } },
    }
    setPaneSelection(ready)
    if (drawings && !inline) {
      closeViewer()
      const unsubscribe = useViewerStore.subscribe((state) => {
        if (state.request === request) return
        unsubscribe()
        if (!state.request) revealComposer(sessionId, session.projectPath, artifactId)
      })
    }
    return ready
  } catch (error) {
    if (drawings && !inline) throw error
    if (current())
      setPaneSelection({ ...picked, pictures: { ...picked.pictures, error: errorMessage(error) } })
  }
}

function revealComposer(sessionId: string, projectPath: string, artifactId: string | null) {
  const state = useViewStore.getState()
  if (artifactId && !artifactShown(state, sessionId, artifactId))
    openSessionWithArtifact(sessionId, projectPath, artifactId)
  else if (state.main.kind !== 'session' || state.main.sessionId !== sessionId)
    openSession(sessionId, projectPath)
  if (state.sidePaneMaximized) useViewStore.setState({ sidePaneMaximized: false })
  requestAnimationFrame(() => emitAppEvent({ kind: 'focus-composer', sessionId }))
}

export async function focusPictureChat(
  sessionId: string,
  artifactId: string,
  targets: ViewerItem[],
  reference?: ViewerItem,
  drawings?: Map<string, Drawing>,
  prompt?: string,
  expand?: Expansion,
  combine = false,
) {
  const session = useSessionsStore.getState().byId[sessionId]
  if (!session) return
  const { projectPath } = session
  revealComposer(sessionId, projectPath, artifactId)
  const ready = await selectPictures(
    { sessionId, projectPath, reference },
    targets,
    drawings,
    reference?.key === targets[0]?.key,
    true,
    expand,
    combine,
  )
  if (!ready || useArtifactsStore.getState().paneSelection !== ready) return false
  if (prompt)
    emitAppEvent({ kind: 'insert-into-composer', sessionId, text: prompt, picturePrompt: true })
  return true
}
