import type { AccountAdapter } from '../adapter'
import getIdentity from './identity.js?raw'

export const kuaishou = {
  home: 'https://cp.kuaishou.com/',
  loginUrl: 'https://passport.kuaishou.com/pc/account/login/',
  loginHosts: ['id.kuaishou.com', 'passport.kuaishou.com'],
  avatarDomains: ['yximgs.com', 'kwai.net', 'kwaicdn.com'],
  getIdentity,
} satisfies AccountAdapter
