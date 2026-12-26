import type { AdapterFor } from '../adapter'
import { photoEditor, validatePhoto } from '../photo'
import editor from './editor.js?raw'
import getIdentity from './identity.js?raw'

const composer = '/publish/publish'

export const xiaohongshu: AdapterFor<'xiaohongshu'> = {
  platform: 'xiaohongshu',
  home: 'https://creator.xiaohongshu.com/new/home',
  history: 'https://creator.xiaohongshu.com/new/note-manager',
  loginHosts: ['www.xiaohongshu.com'],
  avatarDomains: ['xhscdn.com', 'sns-avatar.xiaohongshu.com'],
  getIdentity,
  editor: photoEditor(editor),
  isEditor: (url) => new URL(url).pathname === composer,
  prepare: (page) => page.load(new URL(composer + '?source=official', xiaohongshu.home).href),
  validate: validatePhoto,
  publish: {
    async reconcile(page) {
      if (/^\/publish\/success(?:\/|$)/.test(new URL(page.url).pathname))
        return { result: 'submitted' }
      if (!xiaohongshu.isEditor(page.url)) return null
      return (await page.edit('receipt')) === true ? { result: 'submitted' } : 'pending'
    },
  },
}
