function xiaohongshu({ named, wait }, photoFields) {
  const success = () =>
    named(['发布成功', '笔记发布成功', '已提交审核'], '[role=status],[role=alert]')
  const currentButton = () => !success() && named(['发布'], 'button,[role=button]')
  return {
    fill: photoFields({
      tabs: ['上传图文', '发布图文'],
      titleSelector: 'input[placeholder*="标题"],textarea[placeholder*="标题"]',
      bodySelector: '.tiptap[contenteditable=true],.ProseMirror[contenteditable=true]',
      gallery:
        '[class*="image-list"] img,[class*="imageList"] img,[class*="image-item"] img,[class*="imageItem"] img,[class*="upload-list"] img',
    }),
    currentButton,
    async publish() {
      if (success()) throw new Error('Stale submission status')
      return wait(currentButton)
    },
    receipt: () => Boolean(success()),
  }
}
