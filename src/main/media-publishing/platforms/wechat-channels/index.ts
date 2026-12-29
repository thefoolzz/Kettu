import type { AccountAdapter } from '../adapter'
import getIdentity from './identity.js?raw'

export const wechatChannels = {
  home: 'https://channels.weixin.qq.com/platform/',
  loginUrl: 'https://channels.weixin.qq.com/login.html',
  loginHosts: ['open.weixin.qq.com'],
  avatarDomains: ['qlogo.cn', 'qpic.cn'],
  getIdentity,
} satisfies AccountAdapter
