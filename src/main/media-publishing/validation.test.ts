import { describe, expect, it } from 'vitest'
import { wechatEditor } from './platforms/wechat'
import { accountAdapters as adapters } from './platforms'
import { avatarUrl, creatorUrl, isLoginPage, loginRequest, selection } from './validation'

describe('media platform boundaries', () => {
  it('allows dashboard sign-ins without accepting article deliveries to them', () => {
    for (const platform of ['kuaishou', 'bilibili', 'wechat_channels']) {
      const request = { kind: 'add', platform }
      expect(loginRequest(request)).toEqual(request)
      expect(() => loginRequest({ ...request, home: 'https://example.com' })).toThrow()
      for (const action of ['fill_editor', 'save_draft', 'publish']) {
        expect(() =>
          selection({
            articleId: 'art_00000000000000000000000000',
            version: 1,
            targets: [{ platform, action, accountId: '00000000-0000-4000-8000-000000000001' }],
          }),
        ).toThrow('Invalid platform')
      }
    }
    expect(() => loginRequest({ kind: 'add', platform: 'unknown' })).toThrow()
  })

  it('accepts avatar images only from the matching platform CDN', () => {
    for (const [allowed, host] of [
      [[adapters.wechat, adapters.wechat_channels], 'wx.qlogo.cn'],
      [[adapters.xiaohongshu], 'sns-avatar.xhscdn.com'],
      [[adapters.douyin], 'p3.douyinpic.com'],
      [[adapters.kuaishou], 'p1.yximgs.com'],
      [[adapters.bilibili], 'i0.hdslb.com'],
    ] as const) {
      const url = `https://${host}/photo`
      for (const adapter of Object.values(adapters))
        expect(avatarUrl(adapter, url)).toBe(allowed.includes(adapter) ? url : null)
      for (const invalid of [
        undefined,
        'data:image/svg+xml,invalid',
        'file:///avatar.png',
        'https://127.0.0.1/avatar',
        `https://user@${host}/photo`,
        `https://${host}:444/photo`,
        `https://${host}.example.org/photo`,
      ])
        for (const adapter of allowed) expect(avatarUrl(adapter, invalid)).toBeNull()
    }
  })

  it('recognizes a signed-out dashboard only at the declared sign-in destination', () => {
    for (const [site, login] of [
      [adapters.bilibili, 'https://passport.bilibili.com/login'],
      [adapters.kuaishou, 'https://passport.kuaishou.com/pc/account/login/'],
      [adapters.wechat_channels, 'https://channels.weixin.qq.com/login.html'],
    ] as const) {
      expect(isLoginPage(site, login + '?return=home#code')).toBe(true)
      expect(isLoginPage(site, site.home)).toBe(false)
      expect(isLoginPage(site, login + '/done')).toBe(false)
      expect(isLoginPage(site, login.replace('https:', 'http:'))).toBe(false)
      expect(isLoginPage(site, login.replace('://', '://user@'))).toBe(false)
      for (const other of Object.values(adapters))
        if (other !== site) expect(isLoginPage(other, login)).toBe(false)
    }
  })

  it('keeps the login origins separate from destinations that receive an article', () => {
    for (const adapter of Object.values(adapters)) {
      expect(creatorUrl(adapter, adapter.home)).toBe(true)
      if (adapter.loginUrl) expect(creatorUrl(adapter, adapter.loginUrl, true)).toBe(true)
      for (const host of adapter.loginHosts) {
        expect(creatorUrl(adapter, `https://${host}/`, true)).toBe(true)
        expect(creatorUrl(adapter, `https://${host}/`)).toBe(false)
      }
      for (const other of Object.values(adapters)) {
        if (other !== adapter) expect(creatorUrl(adapter, other.home, true)).toBe(false)
      }
      const { hostname } = new URL(adapter.home)
      for (const url of [
        `http://${hostname}/`,
        `https://u@${hostname}/`,
        `https://${hostname}:444/`,
        `https://${hostname}.example.com/`,
      ])
        expect(creatorUrl(adapter, url, true)).toBe(false)
    }
    expect(creatorUrl(adapters.wechat, 'https://mp.weixin.qq.com/wxamp/home')).toBe(false)
  })

  it('only accepts the declared destinations and never accepts an action twice per account', () => {
    const request = { articleId: 'art_00000000000000000000000000', version: 1 }
    const accountId = '00000000-0000-4000-8000-000000000001'
    for (const [platform, action] of [
      ['wechat', 'publish'],
      ['douyin', 'publish'],
      ['xiaohongshu', 'save_draft'],
    ]) {
      expect(() => selection({ ...request, targets: [{ platform, action, accountId }] })).toThrow(
        'Unsupported media action',
      )
    }
    const target = { platform: 'xiaohongshu', action: 'fill_editor', accountId }
    expect(() =>
      selection({ ...request, targets: [target, { ...target, action: 'publish' }] }),
    ).toThrow('Invalid destination')
  })
})

describe('WeChat draft destinations', () => {
  const editor = 'https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit'

  it('only allows a new editor to receive an article and a positive draft id to acknowledge it', () => {
    expect(wechatEditor(editor)).toEqual({ state: 'new' })
    expect(wechatEditor(`${editor}&appmsgid=0`)).toEqual({ state: 'new' })
    expect(wechatEditor(`${editor}&appmsgid=12345678901234567890`)).toEqual({
      state: 'saved',
      draftId: '12345678901234567890',
    })
  })

  it('rejects other pages, ambiguous parameters and malformed draft identifiers', () => {
    for (const url of [
      'https://example.com/cgi-bin/appmsg?action=edit&appmsgid=42',
      'https://mp.weixin.qq.com/cgi-bin/home?action=edit&appmsgid=42',
      'https://mp.weixin.qq.com/cgi-bin/appmsg?action=list&appmsgid=42',
      `${editor}&action=list`,
      `${editor}&appmsgid=0&appmsgid=42`,
      `${editor}&appmsgid=error42`,
      `${editor}&appmsgid=-1`,
    ])
      expect(wechatEditor(url)).toBeNull()
  })
})
