function douyin(_tools, photoFields) {
  return {
    fill: photoFields({
      tabs: ['发布图文', '上传图文'],
      titleSelector: 'input[placeholder*="标题"],textarea[placeholder*="标题"]',
      bodySelector:
        '.zone-container[contenteditable=true],.tiptap[contenteditable=true],.ProseMirror[contenteditable=true]',
      gallery:
        '[class*="image-list"] img,[class*="imageList"] img,[class*="image-item"] img,[class*="imageItem"] img,[class*="upload-list"] img',
    }),
  }
}
