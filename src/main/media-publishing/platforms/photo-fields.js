function photoFields(
  { all, first, named, visible, wait, normalize, field },
  { tabs, titleSelector, bodySelector, gallery },
) {
  const gallerySources = (count) => {
    const pictures = all(gallery).filter(visible)
    if (
      pictures.length !== count ||
      pictures.some((el) => !el.complete || !el.naturalWidth || !el.currentSrc) ||
      first('[role=progressbar],[class*="uploading"],[class*="upload-error"]')
    )
      return null
    return pictures.map((image) => image.currentSrc)
  }
  const value = (el) => (el?.value ?? el?.innerText ?? '').trim()
  return async function fill(data, files) {
    const tab = await wait(() => named(tabs, 'button,[role=tab],span,div[class*="tab"]'))
    tab.click()
    const input = await wait(() =>
      all('input[type=file]').find((el) => /image|png|jpg/i.test(el.accept) && !el.disabled),
    )
    if (
      input.files.length ||
      first(gallery) ||
      value(first(titleSelector)) ||
      value(first(bodySelector))
    )
      return null
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(file)
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const title = await wait(() => first(titleSelector))
    const editor = await wait(() => first(bodySelector))
    if (value(title) || value(editor) || editor.querySelector('img')) return null
    field(title, data.title)
    title.blur()
    field(editor, data.caption)
    const uploaded = await wait(() => gallerySources(files.length), 45000)
    editor.blur()
    return () =>
      title.isConnected &&
      editor.isConnected &&
      value(title) === data.title &&
      normalize(value(editor)) === normalize(data.caption) &&
      gallerySources(files.length)?.every((src, index) => src === uploaded[index])
  }
}
