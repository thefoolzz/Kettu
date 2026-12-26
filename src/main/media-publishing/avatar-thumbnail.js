async function thumbnail(encoded, type, edge) {
  const blob = new Blob([Uint8Array.fromBase64(encoded)], { type })
  const image = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = edge
    const context = canvas.getContext('2d')
    const side = Math.min(image.width, image.height)
    const x = (image.width - side) / 2
    const y = (image.height - side) / 2
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, x, y, side, side, 0, 0, edge, edge)
    return canvas.toDataURL('image/png')
  } finally {
    image.close()
  }
}
