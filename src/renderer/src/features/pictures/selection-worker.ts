import type { Point } from './pixels'

const worker = self as unknown as Worker
let image: ImageData
let outside: Uint8Array | undefined

// Grow background from the image boundary. Crossing a sharp edge stops the flood,
// so adjacent folds of a multicolored subject can stay in the same component.
function foreground({ data, width, height }: ImageData, tolerance: number) {
  const count = width * height
  const outside = new Uint8Array(count)
  const stack = new Uint32Array(count)
  let length = 0
  // Small gradients also occur across the contour of a softly focused subject.
  const threshold = Math.max(3, 10 - tolerance * 0.125)
  const seed = (pixel: number) => {
    if (outside[pixel]) return
    outside[pixel] = 1
    stack[length++] = pixel
  }
  for (let x = 0; x < width; x++) {
    seed(x)
    seed(count - width + x)
  }
  for (let y = 0; y < count; y += width) {
    seed(y)
    seed(y + width - 1)
  }
  function visit(pixel: number, offset: number) {
    if (outside[pixel]) return
    const next = pixel * 4
    const a = data[next + 3]!
    if (!a) return seed(pixel)
    if (!data[offset + 3] || Math.abs(data[offset + 3]! - a) > threshold) return
    const dr = data[next]! - data[offset]!
    const dg = data[next + 1]! - data[offset + 1]!
    const db = data[next + 2]! - data[offset + 2]!
    if (
      Math.max(
        Math.abs(dr),
        Math.abs(dg),
        Math.abs(db),
        Math.abs(dr - db),
        Math.abs(dr - dg),
        Math.abs(dg - db),
      ) <= threshold
    )
      seed(pixel)
  }
  while (length) {
    const pixel = stack[--length]!
    if (pixel % width) visit(pixel - 1, pixel * 4)
    if ((pixel + 1) % width) visit(pixel + 1, pixel * 4)
    if (pixel >= width) visit(pixel - width, pixel * 4)
    if (pixel + width < count) visit(pixel + width, pixel * 4)
  }
  return outside
}

// Compare chroma separately so shading on a single object can vary more than its hue.
function connected(
  { data, width, height }: ImageData,
  point: Point,
  tolerance: number,
  background?: Uint8Array,
) {
  const seed =
    Math.max(0, Math.min(width - 1, Math.floor(point.x * width))) +
    Math.max(0, Math.min(height - 1, Math.floor(point.y * height))) * width
  const start = seed * 4
  if (background && (background[seed] || !data[start + 3])) return null
  const r = data[start]!,
    g = data[start + 1]!,
    b = data[start + 2]!,
    a = data[start + 3]!
  const limit = 12 + tolerance * 2
  const visited = new Uint8Array(width * height)
  const alpha = new Uint8ClampedArray(width * height)
  const stack = new Uint32Array(width * height)
  let n = 0,
    left = width,
    top = height,
    right = 0,
    bottom = 0
  function push(i: number) {
    if (!visited[i]) {
      visited[i] = 1
      stack[n++] = i
    }
  }
  push(seed)
  while (n) {
    const i = stack[--n]!,
      k = i * 4
    if (background) {
      if (background[i] || !data[k + 3]) continue
      // The original alpha is applied once by the cutout compositor.
      alpha[i] = 255
    } else {
      const dr = data[k]! - r,
        dg = data[k + 1]! - g,
        db = data[k + 2]! - b
      const distance = Math.max(
        Math.abs(data[k + 3]! - a),
        Math.abs(dr - dg),
        Math.abs(dg - db),
        Math.abs(dr - db),
        Math.abs(dr + dg + db) / 5,
      )
      if (distance >= limit) continue
      alpha[i] = 255 * Math.min(1, (limit - distance) / 9)
    }
    const x = i % width,
      y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    if (x) push(i - 1)
    if (x + 1 < width) push(i + 1)
    if (y) push(i - width)
    if (y + 1 < height) push(i + width)
  }
  const w = right - left + 1,
    h = bottom - top + 1
  const pixels = new ImageData(w, h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      pixels.data[4 * (y * w + x) + 3] = alpha[(top + y) * width + x + left]!
  return {
    mask: pixels,
    points: [
      { x: left / width, y: top / height },
      { x: (right + 1) / width, y: (bottom + 1) / height },
    ],
  }
}
worker.onmessage = ({
  data,
}: MessageEvent<
  ImageBitmap | { id: number; point: Point; tolerance: number; subject: boolean }
>) => {
  if (data instanceof ImageBitmap) {
    const ctx = new OffscreenCanvas(data.width, data.height).getContext('2d')!
    ctx.drawImage(data, 0, 0)
    outside = undefined
    image = ctx.getImageData(0, 0, data.width, data.height)
    data.close()
    return
  }
  if (data.subject) outside ??= foreground(image, data.tolerance)
  const result = connected(image, data.point, data.tolerance, data.subject ? outside : undefined)
  if (!result) return worker.postMessage({ id: data.id, mask: null })
  worker.postMessage({ ...result, id: data.id }, [result.mask.data.buffer])
}
