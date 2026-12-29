import type { AccountAdapter } from '../adapter'
import getIdentity from './identity.js?raw'

export const bilibili = {
  home: 'https://member.bilibili.com/platform/home',
  loginUrl: 'https://passport.bilibili.com/login',
  loginHosts: ['passport.bilibili.com'],
  avatarDomains: ['hdslb.com'],
  getIdentity,
} satisfies AccountAdapter
