// A picture frame stays a regular canvas page, with its own raster beside the HTML.
export const PICTURE_BATCH = 16
export const PICTURE_PIXELS = 24_000_000
export const PICTURE_EDGE = 8192

export interface CanvasPicture {
  name: string
  png: ArrayBuffer
}

export type PictureWrite =
  | { op: 'create'; sessionId: string; title: string; pictures: CanvasPicture[] }
  | { op: 'append'; id: string; canvas: string; pictures: CanvasPicture[] }
  | { op: 'replace'; id: string; frame: string; version: number; hash: string; png: ArrayBuffer }

export interface WrittenPictures {
  id: string
  version: number
  frames: { frame: string; hash: string }[]
}

export function pictureAsset(page: { id: string; file: string }): string | null {
  return /^p[a-z0-9]+$/.test(page.id) && page.file === `picture-${page.id}.html`
    ? `picture-${page.id}.png`
    : null
}

// Each page lists its pixel revisions, newest first. Skip layout-only saves.
export function pictureHistory(html: string, through: number): number[] {
  const line = /<meta name="picture-history" content="([0-9,]*)">/.exec(html)?.[1]
  if (!line) return []
  const versions = line.split(',').map(Number)
  return versions.every(
    (n, i) => Number.isSafeInteger(n) && n > 0 && n < (versions[i - 1] ?? Infinity),
  )
    ? versions.filter((n) => n < through)
    : []
}
