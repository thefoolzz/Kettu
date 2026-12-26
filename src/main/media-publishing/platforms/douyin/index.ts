import type { AdapterFor } from '../adapter'
import { photoEditor, validatePhoto } from '../photo'
import editor from './editor.js?raw'
import getIdentity from './identity.js?raw'

const composer = '/creator-micro/content/upload'

export const douyin: AdapterFor<'douyin'> = {
  platform: 'douyin',
  home: 'https://creator.douyin.com/creator-micro/home',
  loginHosts: ['sso.douyin.com', 'www.douyin.com'],
  avatarDomains: ['douyinpic.com', 'byteimg.com', 'ibyteimg.com', 'pstatp.com'],
  getIdentity,
  editor: photoEditor(editor),
  isEditor: (url) => new URL(url).pathname === composer,
  prepare: (page) => page.load(new URL(composer, douyin.home).href),
  validate: validatePhoto,
}
