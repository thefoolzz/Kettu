import { frameActions } from '@shared/canvas-actions'
import { FRAME_COL_GAP, FRAME_ROW_GAP } from '@shared/canvas-arrange'
import { nextFramePosition, tidyBoxes, unionBoxes } from '@shared/space-geometry'
import { caseClash, VERSION_BYTES, VERSION_FILES } from '@shared/artifact-files'
import {
  pictureAsset,
  pictureHistory,
  type CanvasPicture,
  type PictureWrite,
  type WrittenPictures,
} from '@shared/artifact-pictures'
import {
  CANVAS_FILE,
  canvasId,
  NAME_CHARS,
  PAGE_MIN,
  parseCanvasDoc,
  stringifyCanvasDoc,
  type CanvasDoc,
} from '@shared/canvas-doc'
import { HostError } from '../errors'
import { t } from '../i18n'
import { contentHash } from './content'
import type { ArtifactStore, FoundVersion } from './store'

type File = { path: string; data: Uint8Array }

function conflict(): never {
  throw new HostError('conflict', t('artifacts.pictureChanged'))
}

function checkSize(files: File[], head?: FoundVersion): void {
  const sizes = new Map(head?.files.map((f) => [f.path, f.size]))
  for (const file of files) sizes.set(file.path, file.data.byteLength)
  if (
    sizes.size > VERSION_FILES ||
    [...sizes.values()].reduce((a, b) => a + b, 0) > VERSION_BYTES
  ) {
    throw new HostError('invalid_params', t('artifacts.pictureLimit'))
  }
  if (caseClash(sizes.keys())) conflict()
}

// Only host-generated ids and version numbers go in these pages. Names belong to canvas.json.
function pageFile(frame: string, versions: number[]): File {
  const html = `<!doctype html><meta charset="utf-8"><meta name="picture-history" content="${versions.join(',')}"><style>body{margin:0}img{display:block;width:100vw;height:100vh;object-fit:contain}</style><img alt="" src="picture-${frame}.png">`
  return { path: `picture-${frame}.html`, data: Buffer.from(html) }
}

function append(
  doc: CanvasDoc,
  canvas: string,
  pictures: CanvasPicture[],
  version: number,
  head?: FoundVersion,
) {
  if (!doc.canvases.some((c) => c.id === canvas)) conflict()
  const files: File[] = []
  const frames: WrittenPictures['frames'] = []
  const start = Math.max(0, ...doc.pages.map((p) => Number(/^(\d{1,4}) /.exec(p.name)?.[1] ?? 0)))
  const pages = pictures.map(({ name, png }, i) => {
    const frame = canvasId('p')
    const view = new DataView(png)
    const w = view.getUint32(16),
      h = view.getUint32(20)
    const scale = Math.min(1, 1280 / Math.max(w, h))
    const html = pageFile(frame, [version])
    const data = new Uint8Array(png)
    files.push(html, { path: `picture-${frame}.png`, data })
    frames.push({ frame, hash: contentHash(data) })
    return {
      id: frame,
      canvas,
      name: `${String(start + i + 1).padStart(2, '0')} ${name}`.slice(0, NAME_CHARS),
      file: html.path,
      width: Math.max(PAGE_MIN, Math.round(w * scale)),
      height: Math.max(PAGE_MIN, Math.round(h * scale)),
    }
  })
  if (files.some((f) => head?.files.some((old) => f.path === old.path))) conflict()
  // Lay out only the incoming batch. Existing frames and notes have user-chosen positions.
  const existing = doc.pages.filter((p) => p.canvas === canvas)
  const bounds = unionBoxes(existing)
  const beside = nextFramePosition(existing, FRAME_COL_GAP)
  const positions = tidyBoxes(
    pages.map((p, x) => ({ ...p, x, y: 0 })),
    {
      columnGap: FRAME_COL_GAP,
      rowGap: FRAME_ROW_GAP,
      ...(pages.length <= 3 ? { aspect: 5 } : {}),
    },
  )
  const origin =
    bounds && existing.length + pages.length > 4 && pages.length > 1
      ? { x: bounds.x, y: bounds.y + bounds.height + FRAME_ROW_GAP }
      : beside
  const placed = pages.map((page, i) => ({
    ...page,
    x: origin.x + positions[i]!.x,
    y: origin.y + positions[i]!.y,
  }))
  const next = parseCanvasDoc(JSON.stringify({ ...doc, pages: [...doc.pages, ...placed] }))
  files.push({ path: CANVAS_FILE, data: Buffer.from(stringifyCanvasDoc(next)) })
  checkSize(files, head)
  return { files, frames, pages: next.pages.length }
}

export function pictureSet(title: string, pictures: CanvasPicture[]) {
  const canvas = canvasId('c')
  const doc: CanvasDoc = {
    format: 1,
    board: 'pictures',
    canvases: [{ id: canvas, name: title.slice(0, NAME_CHARS) }],
    pages: [],
    notes: [],
  }
  return append(doc, canvas, pictures, 1)
}

export async function writePictures(
  store: ArtifactStore,
  input: PictureWrite,
  projectOf?: (sessionId: string) => string,
): Promise<WrittenPictures> {
  if (input.op === 'create') {
    const project = projectOf?.(input.sessionId)
    if (!project) throw new HostError('not_found', t('agentRun.noSession', { id: input.sessionId }))
    const { files, pages, frames } = pictureSet(input.title, input.pictures)
    const written = await store.create({
      project,
      sessionId: input.sessionId,
      title: input.title,
      files,
      pages,
      note: null,
    })
    return { ...written, frames }
  }
  const { id } = input
  const account = store.account()
  // Serialize with incoming canvas operations and flush pending moves before reading the head.
  return store.canvases.agentWrite(id, [], async () => {
    const head = await store.get(id)
    store.refuseDeleted(head)
    const entry = head.files.find((f) => f.path === CANVAS_FILE)
    if (head.type || !entry) conflict()
    const doc = parseCanvasDoc((await store.bytes(head, entry)).toString('utf8'))
    const baseVersion = head.version.version
    let changes: File[],
      frames: WrittenPictures['frames'],
      pages = doc.pages.length
    if (input.op === 'append') {
      store.refuseHeld(id, baseVersion, () => false)
      const added = append(doc, input.canvas, input.pictures, baseVersion + 1, head)
      changes = added.files
      frames = added.frames
      pages = added.pages
    } else {
      const { frame, png } = input
      const page = doc.pages.find((p) => p.id === frame)
      if (
        !page ||
        !frameActions(page).replace ||
        doc.pages.some((p) => p.id !== frame && p.file === page.file)
      )
        conflict()
      const path = pictureAsset(page)
      const file = head.files.find((f) => f.path === page.file)
      if (!path || !file || head.files.find((f) => f.path === path)?.hash !== input.hash) conflict()
      const html = (await store.bytes(head, file)).toString('utf8')
      const versions = pictureHistory(html, baseVersion + 1)
      // A restore can bring back identical pixels. Only intervening edits to this frame matter.
      if (
        !versions.length ||
        input.version > baseVersion ||
        versions[0]! > input.version ||
        contentHash(pageFile(frame, versions).data) !== file.hash
      )
        conflict()
      store.refuseHeld(id, baseVersion, (piece) => piece.kind === 'frame' && piece.id === frame)
      store.refuseWritingFrames(id, baseVersion, new Set([frame]))
      const data = new Uint8Array(png)
      const hash = contentHash(data)
      frames = [{ frame, hash }]
      if (hash === input.hash) return { id, version: baseVersion, frames }
      changes = [pageFile(frame, [baseVersion + 1, ...versions]), { path, data }]
      checkSize(changes, head)
    }
    if (store.account() !== account) conflict()
    const { version } = await store.write({
      id,
      baseVersion,
      changes,
      pages,
      author: null,
      note: null,
    })
    return { id, version, frames }
  })
}
