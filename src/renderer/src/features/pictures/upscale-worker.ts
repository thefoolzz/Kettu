import { DISK_FILE_BYTES } from '@shared/artifact-files'
import { crc32Update } from '@shared/crc32'

const worker = self as unknown as Worker

// Keep an untouched scanline above and below each strip for the sharpening kernel.
function sharpen(ctx: OffscreenCanvasRenderingContext2D, strength: number) {
  const { width, height } = ctx.canvas
  if (!strength || width < 3 || height < 3) return
  const stride = width * 4
  let previous: Uint8ClampedArray | undefined
  const amount = strength / 100
  for (let y = 1; y < height - 1; y += 128) {
    const rows = Math.min(128, height - 1 - y)
    const strip = ctx.getImageData(0, y - 1, width, rows + 2)
    const original = strip.data.slice()
    if (previous) original.set(previous)
    previous = original.subarray(rows * stride, (rows + 1) * stride)
    for (let row = 1; row <= rows; row++) {
      const end = (row + 1) * stride - 4
      for (let i = row * stride + 4; i < end; i += 4) {
        if (
          original[i + 3] !== 255 ||
          original[i - 1] !== 255 ||
          original[i + 7] !== 255 ||
          original[i - stride + 3] !== 255 ||
          original[i + stride + 3] !== 255
        )
          continue
        for (let k = i; k < i + 3; k++) {
          const sample = original[k]!
          const edges =
            4 * sample -
            original[k - 4]! -
            original[k + 4]! -
            original[k - stride]! -
            original[k + stride]!
          strip.data[k] = sample + edges * amount
        }
      }
    }
    ctx.putImageData(strip, 0, y - 1, 0, 1, width, rows)
  }
}

// Chromium favors speed when encoding canvases. Recompress just its image data
// when it exceeds the file limit, preserving scanlines, alpha and color metadata.
async function compactPng(png: ArrayBuffer) {
  const view = new DataView(png)
  const parts: Blob[] = []
  const source = new Blob([png])
  const idat = 0x49444154
  let first = 0
  let end = 0
  for (let i = 8; i + 12 <= png.byteLength;) {
    const length = view.getUint32(i)
    if (view.getUint32(i + 4) === idat) {
      if (!first) first = i
      end = i + length + 12
      parts.push(source.slice(i + 8, end - 4))
    }
    i += length + 12
  }
  if (!parts.length) return png
  const stream = new Blob(parts)
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .pipeThrough(new CompressionStream('deflate'))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  const output = new Uint8Array(first + 12 + compressed.length + png.byteLength - end)
  const data = new DataView(output.buffer)
  output.set(new Uint8Array(png, 0, first))
  data.setUint32(first, compressed.length)
  data.setUint32(first + 4, idat)
  output.set(compressed, first + 8)
  const checksum = first + 8 + compressed.length
  data.setUint32(checksum, crc32Update(0, output.subarray(first + 4, checksum)))
  output.set(new Uint8Array(png, end), checksum + 4)
  return output.buffer
}

async function scaleImage(image: ImageBitmap, factor: number, strength: number) {
  const canvas = new OffscreenCanvas(image.width * factor, image.height * factor)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  sharpen(ctx, strength)
  const png = await canvas.convertToBlob({ type: 'image/png' })
  const raw = await png.arrayBuffer()
  const bytes = png.size > DISK_FILE_BYTES ? await compactPng(raw) : raw
  if (bytes.byteLength > DISK_FILE_BYTES) return worker.postMessage('tooBig')
  worker.postMessage(bytes, [bytes])
}

worker.onmessage = ({
  data,
}: MessageEvent<{ image: ImageBitmap; factor: number; strength: number }>) => {
  void scaleImage(data.image, data.factor, data.strength).catch(() => worker.postMessage('failed'))
}
