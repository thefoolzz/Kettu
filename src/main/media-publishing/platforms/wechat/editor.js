function wechat({ all, first, named, visible, wait, normalize, field }) {
  const button = (label, root) => {
    const element = named([label], 'button', root)
    return element && !element.classList.contains('weui-desktop-btn_disabled') ? element : null
  }
  const pictures = (editor) => all('img:not(.ProseMirror-separator)', editor)
  const uploaded = (image) => {
    if (!image?.complete || !image.naturalWidth) return false
    const url = URL.parse(image.src)
    return (
      url &&
      ['http:', 'https:'].includes(url.protocol) &&
      (url.hostname === 'qpic.cn' || url.hostname.endsWith('.qpic.cn'))
    )
  }
  const imageMark = '\ufffc'
  const text = (editor) => {
    const copy = editor.cloneNode(true)
    copy
      .querySelectorAll('.editor_content_placeholder.ProseMirror-widget')
      .forEach((node) => node.remove())
    for (const image of pictures(copy)) image.replaceWith(' ' + imageMark + ' ')
    // A detached clone has no layout: textContent alone fuses adjacent paragraphs.
    copy
      .querySelectorAll('p,br,div,section,li,blockquote,pre,h1,h2,h3,h4,h5,h6')
      .forEach((node) => node.after('\n'))
    return normalize(copy.textContent)
  }
  // Let ProseMirror consume each native edit and update its selection before the next
  // transaction. A synchronous paste otherwise replaces text the editor hasn't seen yet.
  const commit = () => new Promise((resolve) => setTimeout(resolve, 0))
  const insertText = (parts) => {
    const plain = parts.map((part) => part.text).join('\n')
    if (!parts.some((part) => part.format)) {
      document.execCommand('insertText', false, plain)
      return
    }
    const tags = {
      heading: 'h2',
      quote: 'blockquote',
      code: 'pre',
      emphasis: 'strong',
      caption: 'em',
    }
    // Inserting each run separately leaves the caret inside the previous quote or code block.
    const body = document.createElement('div')
    for (const part of parts) {
      const tag = tags[part.format] ?? 'p'
      const block = document.createElement(tag)
      if (tag === 'pre') block.textContent = part.text
      else {
        for (const [i, line] of part.text.split('\n').entries()) {
          if (i) block.append(document.createElement('br'))
          block.append(line)
        }
      }
      if (tag === 'strong' || tag === 'em') {
        const paragraph = document.createElement('p')
        paragraph.append(block)
        body.append(paragraph)
      } else body.append(block)
    }
    if (!document.execCommand('insertHTML', false, body.innerHTML))
      document.execCommand('insertText', false, plain)
  }
  const dismissGuide = async () => {
    const guide = first('.weui-desktop-dialog__wrp.education-dialog')
    const close = guide?.querySelector('.weui-desktop-dialog__close-btn')
    if (!visible(close)) return
    close.click()
    await wait(() => !visible(guide))
  }
  const paste = async (editor, file) => {
    const before = pictures(editor).length
    const transfer = new DataTransfer()
    transfer.items.add(file)
    editor.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }),
    )
    return wait(() => {
      const images = pictures(editor)
      return images.length === before + 1 && uploaded(images[before]) && images[before].src
    }, 45000)
  }
  const hasCover = () =>
    first('#js_cover_area .js_cover_preview_new') && !first('#js_cover_area .js_cover_loading')
  const saveButton = () => button('保存为草稿')
  const currentButton = () => (!first('.weui-desktop-dialog') && hasCover() ? saveButton() : null)
  return {
    async newArticle() {
      const entry = await wait(() => named(['文章'], '.new-creation__menu-item'))
      entry.click()
    },
    async fill(data, files) {
      const title = await wait(() =>
        first('#js_title_main .title-editor__input .ProseMirror[contenteditable=true]'),
      )
      const editor = await wait(() => first('#ueditor_0 .ProseMirror[contenteditable=true]'))
      await dismissGuide()
      if (text(title) || text(editor) || pictures(editor).length) return null
      field(title, data.title)
      await commit()
      title.blur()
      const uploads = []
      editor.focus()
      for (let index = 0; index < data.parts.length; index++) {
        const part = data.parts[index]
        if (document.activeElement !== editor) editor.focus()
        if (index) {
          document.execCommand('insertParagraph')
          await commit()
        }
        if ('text' in part) {
          const from = index
          while (data.parts[index + 1]?.text !== undefined) index++
          insertText(data.parts.slice(from, index + 1))
          await commit()
        } else uploads.push(await paste(editor, files[part.image]))
      }
      editor.blur()
      const digest = first('#js_description')
      if (digest && data.summary) {
        field(digest, data.summary)
        digest.blur()
      }
      const expected = normalize(data.parts.map((part) => part.text ?? imageMark).join('\n'))
      return () => {
        const images = pictures(editor)
        return (
          title.isConnected &&
          editor.isConnected &&
          text(title) === normalize(data.title) &&
          text(editor) === expected &&
          (!digest ||
            !data.summary ||
            normalize(digest.value ?? digest.innerText) === normalize(data.summary)) &&
          images.length === uploads.length &&
          images.every((image, index) => uploaded(image) && image.src === uploads[index])
        )
      }
    },
    async cover(index) {
      await dismissGuide()
      const chooser = await wait(() =>
        document.querySelector('#js_cover_area .js_cover_null_pop a.js_selectCoverFromContent'),
      )
      chooser.click()
      const image = await wait(
        () => all('.weui-desktop-dialog .appmsg_content_img_list > li').filter(visible)[index],
      )
      const picker = image.closest('.weui-desktop-dialog')
      image.click()
      const next = await wait(() => button('下一步', picker))
      next.click()
      const confirm = await wait(() => {
        const crop = all('.weui-desktop-dialog').find(
          (dialog) =>
            visible(dialog) &&
            dialog.querySelector('.weui-desktop-dialog__title')?.innerText.trim() === '编辑封面',
        )
        return crop && button('确认', crop)
      })
      confirm.click()
      await wait(hasCover)
      return true
    },
    async saveDraft() {
      await dismissGuide()
      await wait(saveButton)
      return currentButton()
    },
    currentButton,
    manualSave() {
      return new Promise((resolve) => {
        const observe = (event) => {
          const button = event.target.closest?.('button')
          if (!event.isTrusted || !button || button !== currentButton()) return
          document.removeEventListener('click', observe, true)
          resolve(globalThis.matchesPost?.() === true)
        }
        document.addEventListener('click', observe, true)
      })
    },
  }
}
