// Runs in the editor's isolated world. Only the confirmed post crosses into it.
async function edit(adapter, destination, operation, data) {
  if (location.href !== destination) throw new Error('Wrong editor')
  if (operation === 'chunk') {
    const uploads = (globalThis.uploads ??= [])
    const parts = (uploads[data.index] ??= [])
    parts.push(Uint8Array.fromBase64(data.bytes))
    return true
  }
  const visible = (el) =>
    el && el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector))
  const first = (selector) => all(selector).find(visible)
  const named = (labels, selector, root) =>
    all(selector, root).find(
      (el) =>
        visible(el) &&
        labels.includes(el.innerText?.trim()) &&
        !el.disabled &&
        el.getAttribute('aria-disabled') !== 'true',
    )
  const wait = async (read, ms = 15000) => {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      const result = read()
      if (result) return result
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    throw new Error('Editor unavailable')
  }
  const normalize = (text) => text.replace(/[\s\u200b\ufeff]+/g, ' ').trim()
  const field = (el, text) => {
    el.focus()
    if (el.isContentEditable) {
      document.execCommand('insertText', false, text)
    } else {
      const prototype =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(el, text)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
  const page = adapter({ all, first, named, visible, wait, normalize, field })
  if (operation === 'fill') {
    delete globalThis.matchesPost
    const files = data.types.map(
      (type, i) =>
        new File(globalThis.uploads[i], 'picture-' + (i + 1) + '.' + type.slice(6), { type }),
    )
    delete globalThis.uploads
    const matches = await page.fill(data, files)
    if (!matches || !(await wait(matches).catch(() => false))) return false
    globalThis.matchesPost = matches
    return true
  }
  if (operation === 'prepare') {
    delete globalThis.preparedSubmit
    if (data !== 'save_draft' && data !== 'publish') return false
    const submit = data === 'save_draft' ? await page.saveDraft() : await page.publish()
    if (!submit) return 'manual'
    if (!globalThis.matchesPost?.()) return false
    globalThis.preparedSubmit = { action: data, submit }
    return true
  }
  if (operation === 'submit') {
    const prepared = globalThis.preparedSubmit
    delete globalThis.preparedSubmit
    if (
      !prepared ||
      prepared.action !== data ||
      prepared.submit !== page.currentButton() ||
      !globalThis.matchesPost?.()
    )
      return false
    delete globalThis.matchesPost
    prepared.submit.click()
    return true
  }
  if (operation === 'manualSave') return page.manualSave()
  if (operation === 'newArticle') return page.newArticle()
  if (operation === 'cover') return page.cover(data)
  if (operation === 'receipt') return page.receipt()
  throw new Error('Invalid editor operation')
}
