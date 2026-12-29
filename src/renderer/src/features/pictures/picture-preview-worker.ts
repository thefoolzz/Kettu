interface Layers {
  source?: Blob
  mask?: Blob
  result: Blob
  width: number
  height: number
  thumbnail: boolean
}

const worker = self as unknown as Worker

// Keep the full resolution alpha scan and PNG encoding off the canvas thread.
async function compose({ source, mask, result, width, height, thumbnail }: Layers) {
  const options: ImageBitmapOptions = { resizeWidth: width, resizeHeight: height }
  const output = new OffscreenCanvas(width, height)
  const out = output.getContext('2d')!
  const edited = await createImageBitmap(result, options)
  out.drawImage(edited, 0, 0)
  edited.close()
  let split = 50
  if (source && mask) {
    const shape = await createImageBitmap(mask, options)
    const layer = new OffscreenCanvas(width, height)
    const ctx = layer.getContext('2d', { willReadFrequently: !thumbnail })!
    ctx.drawImage(shape, 0, 0)
    if (!thumbnail) {
      let left = width,
        right = -1
      for (let y = 0; y < height; y += 128) {
        const alpha = ctx.getImageData(0, y, width, Math.min(128, height - y)).data
        for (let i = 3; i < alpha.length; i += 4) {
          if (alpha[i] === 255) continue
          const x = (i >> 2) % width
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
      }
      split = Math.min(98, Math.max(2, Math.round((50 * (left + right + 1)) / width)))
    }
    const original = await createImageBitmap(source, options)
    ctx.globalCompositeOperation = 'source-in'
    ctx.drawImage(original, 0, 0)
    original.close()
    out.globalCompositeOperation = 'destination-out'
    out.drawImage(shape, 0, 0)
    shape.close()
    out.globalCompositeOperation = 'lighter'
    out.drawImage(layer, 0, 0)
  }
  const png = await (await output.convertToBlob()).arrayBuffer()
  worker.postMessage({ png, split }, [png])
}
worker.onmessage = ({ data }: MessageEvent<Layers>) => {
  void compose(data).catch(() => worker.postMessage(null))
}
