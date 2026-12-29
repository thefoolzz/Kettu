import type { CanvasPage } from './canvas-doc'
import { pictureAsset } from './artifact-pictures'

interface FrameContext {
  readOnly?: boolean
  writing?: boolean
  session?: boolean
}

/** A writer owns the content, but the layout still belongs to the user. */
export function frameActions(page: CanvasPage, context: FrameContext = {}) {
  const layout = !context.readOnly && !page.locked
  const content = layout && !context.writing
  const asset = pictureAsset(page)
  return {
    move: layout,
    remove: content,
    replace: content && !!asset,
    generate: content && !!asset && !!context.session,
    export: asset,
  }
}

export function canArrange(pages: readonly CanvasPage[]): boolean {
  return pages.length > 1 && pages.every((page) => frameActions(page).move)
}
