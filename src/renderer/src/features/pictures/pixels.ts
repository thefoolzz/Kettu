import { DISK_FILE_BYTES } from '@shared/artifact-files'
import { PICTURE_EDGE, PICTURE_PIXELS } from '@shared/artifact-pictures'
import { oriented, type Framing } from './picture-geometry'
import { i18n } from '@renderer/lib/i18n'

export type Point = { x: number; y: number }
export type Shape = 'smart' | 'rect' | 'ellipse' | 'lasso' | 'brush' | 'pen' | 'arrow' | 'eraser'
export type Crop = { x: number; y: number; width: number; height: number }
export type Operation = 'new' | 'add' | 'subtract'
export interface Stroke {
  shape: Shape
  mask?: OffscreenCanvas
  points: Point[]
  color: string
  width: number
  /** A resized mask stroke can have an elliptical tip. */
  height?: number
}
export type MaskStep = { op: Operation; stroke: Stroke } | { op: 'invert' }
export interface Region {
  steps: MaskStep[]
  text: string
}
export interface Drawing {
  regions: Region[]
  active: number
  ink: Stroke[]
}
export const blank = (): Drawing => ({ regions: [{ steps: [], text: '' }], active: 0, ink: [] })
export const hasMask = (drawing: Drawing) => drawing.regions.some((r) => r.steps.length)
export function addStroke(drawing: Drawing, stroke: Stroke, op: Operation | null): Drawing {
  if (!op) return { ...drawing, ink: [...drawing.ink, stroke] }
  const regions = drawing.regions.map((r, i) =>
    i !== drawing.active
      ? r
      : {
          ...r,
          steps: [...(op === 'new' ? [] : r.steps), { op, stroke }],
        },
  )
  return { ...drawing, regions }
}

export function fitsPicture(width: number, height: number) {
  return !(
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > PICTURE_EDGE ||
    height > PICTURE_EDGE ||
    width * height > PICTURE_PIXELS
  )
}

export function checkSize(width: number, height: number) {
  if (!fitsPicture(width, height)) {
    throw new Error(i18n.t('artifacts:pictures.tooBig'))
  }
}

type Context = OffscreenCanvasRenderingContext2D
function layer(width: number, height: number): Context {
  const ctx = new OffscreenCanvas(width, height).getContext('2d')
  if (!ctx) throw new Error(i18n.t('session:media.pictureUnread'))
  return ctx
}

function paint(c: Context, stroke: Stroke, mask: boolean) {
  const { points, shape, color, width } = stroke
  const a = points[0]!,
    b = points.at(-1)!
  const dx = b.x - a.x,
    dy = b.y - a.y
  if (stroke.mask) {
    c.drawImage(stroke.mask, a.x, a.y, dx, dy)
    return
  }
  const stretch = stroke.height === undefined ? 1 : stroke.height / width
  if (stretch !== 1) {
    c.save()
    c.scale(1, stretch)
  }
  c.lineWidth = width
  c.lineJoin = 'round'
  c.lineCap = 'round'
  if (!mask) c.strokeStyle = color
  c.beginPath()
  if (shape === 'rect') c.rect(a.x, a.y, dx, dy)
  else if (shape === 'ellipse')
    c.ellipse(a.x + dx / 2, a.y + dy / 2, Math.abs(dx) / 2, Math.abs(dy) / 2, 0, 0, Math.PI * 2)
  else if (shape === 'arrow') {
    const angle = Math.atan2(dy, dx)
    const length = Math.min(4 * width, Math.hypot(dx, dy) * 0.5)
    c.moveTo(a.x, a.y)
    c.lineTo(b.x, b.y)
    for (const turn of [-Math.PI / 6, Math.PI / 6]) {
      c.moveTo(b.x, b.y)
      c.lineTo(b.x - length * Math.cos(angle + turn), b.y - length * Math.sin(angle + turn))
    }
  } else {
    c.moveTo(a.x, a.y / stretch)
    for (const p of points) c.lineTo(p.x, p.y / stretch)
    if (shape === 'lasso') c.closePath()
  }
  if (mask && shape !== 'brush') c.fill('evenodd')
  else c.stroke()
  if (stretch !== 1) c.restore()
}

// The mask is alpha only. Subtraction and inversion never change the original pixels or the ink.
export function maskLayer(width: number, height: number, steps: MaskStep[], scale = 1) {
  const c = layer(width, height)
  c.scale(scale, scale)
  for (const step of steps) {
    if (step.op === 'invert') {
      c.globalCompositeOperation = 'xor'
      c.fillRect(0, 0, width / scale, height / scale)
    } else {
      c.globalCompositeOperation = step.op === 'subtract' ? 'destination-out' : 'source-over'
      paint(c, step.stroke, true)
    }
  }
  return c.canvas
}

export function inkLayer(width: number, height: number, ink: Stroke[], scale = 1) {
  const c = layer(width, height)
  c.scale(scale, scale)
  for (const stroke of ink) {
    c.globalCompositeOperation = stroke.shape === 'eraser' ? 'destination-out' : 'source-over'
    paint(c, stroke, false)
  }
  return c.canvas
}

export function maskEmpty(mask: OffscreenCanvas): boolean {
  const c = mask.getContext('2d')!
  // Read strips rather than allocating another full-size raster just to check the alpha.
  for (let y = 0; y < mask.height; y += 128) {
    const { data } = c.getImageData(0, y, mask.width, Math.min(128, mask.height - y))
    for (let i = 3; i < data.length; i += 4) if (data[i]) return false
  }
  return true
}

export function tint(mask: OffscreenCanvas, color: string) {
  const c = mask.getContext('2d')!
  c.resetTransform()
  c.globalCompositeOperation = 'source-in'
  c.fillStyle = color
  c.fillRect(0, 0, mask.width, mask.height)
  return mask
}

export async function encode(canvas: OffscreenCanvas): Promise<ArrayBuffer> {
  const png = await canvas.convertToBlob({ type: 'image/png' })
  if (png.size > DISK_FILE_BYTES) throw new Error(i18n.t('artifacts:pictures.tooBig'))
  return png.arrayBuffer()
}

/** Replay the sent selection on the original, even when chat received a scaled copy. */
export async function selectedResult(original: Blob, result: Blob, regions: MaskStep[][]) {
  const base = await createImageBitmap(original)
  try {
    const { width, height } = base
    checkSize(width, height)
    const edited = await createImageBitmap(result)
    try {
      checkSize(edited.width, edited.height)
      // Allow one pixel of rounding when the model scales the image. Crops cannot be aligned.
      if (
        Math.abs(width * edited.height - height * edited.width) >
        Math.max(width, height, edited.width, edited.height)
      )
        return null
      const mask = maskLayer(width, height, regions[0]!)
      const patch = mask.getContext('2d')!
      patch.globalCompositeOperation = 'source-over'
      for (const steps of regions.slice(1)) patch.drawImage(maskLayer(width, height, steps), 0, 0)
      const output = layer(width, height)
      output.drawImage(base, 0, 0)
      output.globalCompositeOperation = 'destination-out'
      output.drawImage(mask, 0, 0)
      patch.globalCompositeOperation = 'source-in'
      patch.drawImage(edited, 0, 0, width, height)
      // Add the two premultiplied edges so a partially selected pixel is blended just once.
      output.globalCompositeOperation = 'lighter'
      output.drawImage(mask, 0, 0)
      return await encode(output.canvas)
    } finally {
      edited.close()
    }
  } finally {
    base.close()
  }
}

export async function raster(
  file: Blob,
  edit?: { ink: Stroke[] } | { crop: Framing } | { cutout: MaskStep[] },
): Promise<ArrayBuffer> {
  const image = await createImageBitmap(file)
  try {
    const { width, height } = image
    checkSize(width, height)
    if (edit && 'crop' in edit) {
      const { x, y, width: w, height: h } = edit.crop.box
      checkSize(w, h)
      const c = layer(w, h)
      const view = oriented(edit.crop, width, height)
      c.setTransform(...view.matrix, view.width / 2 - x, view.height / 2 - y)
      c.drawImage(image, -width / 2, -height / 2)
      return await encode(c.canvas)
    }
    const c = layer(width, height)
    c.drawImage(image, 0, 0)
    if (edit && 'cutout' in edit) {
      const mask = maskLayer(width, height, edit.cutout)
      if (maskEmpty(mask)) throw new Error(i18n.t('artifacts:pictures.emptyRegion'))
      c.globalCompositeOperation = 'destination-in'
      c.drawImage(mask, 0, 0)
    } else if (edit) c.drawImage(inkLayer(width, height, edit.ink), 0, 0)
    return await encode(c.canvas)
  } finally {
    image.close()
  }
}
