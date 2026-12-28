// Removing a connected background from a large image must not stall the canvas.
import type { Point } from './pixels'

export interface BackdropJob {
  image: ImageBitmap
  sample: Point
  tolerance: number
}

const scope = self as unknown as Worker

// Work in horizontal runs so a large flat background needs few pending seeds.
// Compare with the picked color, not the previous pixel, to avoid walking up a gradient.
function removeBackdrop({ data, width, height }: ImageData, point: Point, tolerance: number) {
  const start =
    Math.min(width - 1, Math.floor(width * point.x)) +
    Math.min(height - 1, Math.floor(height * point.y)) * width
  const offset = start * 4
  if (!data[offset + 3]) return false
  const r = data[offset]!,
    g = data[offset + 1]!,
    b = data[offset + 2]!
  const limit = (255 * tolerance) / 100
  const feather = Math.min(12, limit / 2)
  const seen = new Uint8Array(width * height)
  const distance = (i: number) =>
    Math.max(
      Math.abs(data[4 * i]! - r),
      Math.abs(data[4 * i + 1]! - g),
      Math.abs(data[4 * i + 2]! - b),
    )
  const matches = (i: number) => !seen[i] && !!data[4 * i + 3] && distance(i) <= limit
  const pending = [start]
  while (pending.length) {
    const seed = pending.pop()!
    if (!matches(seed)) continue
    const row = seed - (seed % width)
    let i = seed
    while (i > row && matches(i - 1)) i--
    let above = false,
      below = false
    for (; i < row + width && matches(i); i++) {
      seen[i] = 1
      const keep = feather ? Math.max(0, 1 - (limit - distance(i)) / feather) : 0
      data[4 * i + 3] = data[4 * i + 3]! * keep
      const up = i >= width && matches(i - width)
      const down = i + width < seen.length && matches(i + width)
      if (up && !above) pending.push(i - width)
      if (down && !below) pending.push(i + width)
      above = up
      below = down
    }
  }
  // A PNG may already have transparent margins before the first pick.
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data[alpha]) return true
  }
  return false
}

scope.onmessage = async ({ data }: MessageEvent<BackdropJob>) => {
  const { image, sample, tolerance } = data
  try {
    const surface = new OffscreenCanvas(image.width, image.height)
    const ctx = surface.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(image, 0, 0)
    image.close()
    const pixels = ctx.getImageData(0, 0, surface.width, surface.height)
    if (!removeBackdrop(pixels, sample, tolerance)) {
      scope.postMessage('empty')
      return
    }
    ctx.putImageData(pixels, 0, 0)
    scope.postMessage(await surface.convertToBlob({ type: 'image/png' }))
  } catch {
    scope.postMessage('error')
  } finally {
    image.close()
  }
}
