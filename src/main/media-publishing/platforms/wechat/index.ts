import { creatorUrl, isDraftId } from '../../validation'
import type { AdapterFor } from '../adapter'
import editor from './editor.js?raw'
import getIdentity from './identity.js?raw'

/** An existing draft is a receipt only after a save, never a destination for a new article. */
export function wechatEditor(
  url: string,
): { state: 'new' } | { state: 'saved'; draftId: string } | null {
  if (!creatorUrl(wechat, url)) return null
  const { pathname, searchParams } = new URL(url)
  if (
    pathname !== '/cgi-bin/appmsg' ||
    searchParams.getAll('action').length !== 1 ||
    searchParams.get('action') !== 'edit'
  )
    return null
  const ids = searchParams.getAll('appmsgid')
  if (ids.length > 1) return null
  const id = ids[0]
  if (!id || id === '0') return { state: 'new' }
  return isDraftId(id) ? { state: 'saved', draftId: id } : null
}

export const wechat: AdapterFor<'wechat'> = {
  platform: 'wechat',
  home: 'https://mp.weixin.qq.com/',
  loginHosts: ['open.weixin.qq.com'],
  avatarDomains: ['qlogo.cn', 'qpic.cn'],
  allowPath: (path) => !path.startsWith('/wxamp/'),
  getIdentity,
  editor,
  isEditor: (url) => wechatEditor(url)?.state === 'new',
  prepare: (page) => page.openNewEditor(),
  validate: (post) =>
    post.parts.length > 0 &&
    post.parts.every((part) => 'text' in part || !!post.images[part.image]),
  saveDraft: {
    async setCover(page, post) {
      const index = post.parts
        .filter((part) => 'image' in part)
        .findIndex((part) => part.image === post.cover)
      return index >= 0 && (await page.edit('cover', index)) === true
    },
    async observeManualSave(page) {
      return (await page.edit('manualSave')) === true
    },
    async reconcile(page) {
      const current = wechatEditor(page.url)
      if (!current) return null
      return current.state === 'new'
        ? 'pending'
        : { result: 'draft_saved', draftId: current.draftId }
    },
  },
}
