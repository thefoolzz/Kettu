import { pictureAsset } from './artifact-pictures'
import { CANVAS_FILE, type CanvasDoc } from './canvas-doc'
import { isHtmlPath } from './artifact-files'

type FileIndex = ReadonlySet<string> | ReadonlyMap<string, string>

const pictureFile = /^picture-p[a-z0-9]+\.(?:html|png)$/

/** Legacy boards had no marker. A loose PNG alone does not identify an empty board. */
export function isPictureBoard(doc: CanvasDoc, files: FileIndex): boolean {
  // Removing a frame leaves its HTML available for undo. It can still load arbitrary assets.
  for (const path of files.keys()) {
    if (isHtmlPath(path) && !pictureFile.test(path)) return false
  }
  if (doc.pages.length) {
    return doc.pages.every((page) => {
      const asset = pictureAsset(page)
      return !!asset && files.has(asset) && files.has(page.file)
    })
  }
  if (doc.board === 'pictures') return true
  let pair = false
  for (const path of files.keys()) {
    if (path === CANVAS_FILE) continue
    if (!pictureFile.test(path)) return false
    if (path.endsWith('.png') && files.has(path.slice(0, -4) + '.html')) pair = true
  }
  return pair
}

/** Only managed picture boards have a known dependency graph. Other HTML may use any file. */
export function pictureBoardFiles(doc: CanvasDoc, paths: readonly string[]): Set<string> | null {
  if (!isPictureBoard(doc, new Set(paths))) return null
  const include = new Set(paths.filter((path) => !pictureFile.test(path)))
  for (const page of doc.pages) {
    include.add(page.file)
    include.add(pictureAsset(page)!)
  }
  return include
}
