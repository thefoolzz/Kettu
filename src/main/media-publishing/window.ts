import { setTimeout as delay } from 'node:timers/promises'
import { BaseWindow, session, WebContentsView, type Session } from 'electron'
import { restrictPermissions } from '../permissions'
import { loadAvatar } from './avatar'
import type { AccountAdapter, EditorPage, MediaPlatformAdapter } from './platforms/adapter'
import type { Identity } from './service'
import { displayText } from './store'
import { creatorUrl, isLoginPage, record } from './validation'
import editorScript from './creator-page.js?raw'
import identityScript from './identity.js?raw'

const secured = new WeakSet<Session>()
const EDITOR_WORLD = 1001

export function privateSession(profile: string) {
  const isolated = session.fromPartition('persist:kettu-media-' + profile)
  if (!secured.has(isolated)) {
    restrictPermissions(
      isolated,
      () => false,
      () => false,
    )
    isolated.on('will-download', (event) => event.preventDefault())
    secured.add(isolated)
  }
  return isolated
}

async function bounded<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Creator timeout')), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

type Operation =
  'newArticle' | 'chunk' | 'fill' | 'cover' | 'prepare' | 'submit' | 'receipt' | 'manualSave'

export class CreatorWindow implements EditorPage {
  private readonly window: BaseWindow
  private readonly view: WebContentsView
  private readonly origin: string
  private openingEditor = false
  readonly closed: Promise<'closed'>

  constructor(
    private readonly adapter: AccountAdapter | MediaPlatformAdapter,
    readonly profile: string,
    onClose: () => void,
  ) {
    this.origin = new URL(adapter.home).origin
    this.view = new WebContentsView({
      webPreferences: {
        session: privateSession(profile),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        webviewTag: false,
        devTools: false,
      },
    })
    const contents = this.view.webContents
    const window = (this.window = new BaseWindow({
      width: 1100,
      height: 800,
      show: false,
      title: new URL(this.origin).hostname,
      autoHideMenuBar: true,
    }))
    window.contentView.addChildView(this.view)
    const resize = () => {
      const [width, height] = window.getContentSize()
      this.view.setBounds({ x: 0, y: 0, width, height })
    }
    resize()
    window.on('resize', resize)
    this.closed = new Promise((resolve) =>
      window.once('closed', () => {
        if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
        resolve('closed')
        onClose()
      }),
    )
    contents.on('render-process-gone', () => this.close())
    contents.on('will-navigate', (event) => {
      if (!creatorUrl(adapter, event.url, true)) event.preventDefault()
    })
    contents.on('will-redirect', (event) => {
      if (event.isMainFrame && !creatorUrl(adapter, event.url, true)) event.preventDefault()
    })
    contents.setWindowOpenHandler(({ url }) => {
      if (this.openingEditor && creatorUrl(adapter, url) && this.editorAdapter.isEditor(url)) {
        this.openingEditor = false
        void this.load(url).catch(() => this.close())
      }
      return { action: 'deny' }
    })
  }

  get url() {
    const contents = this.view.webContents
    return contents.isDestroyed() ? '' : contents.getURL()
  }

  show() {
    if (this.window.isDestroyed()) return false
    if (this.window.isMinimized()) this.window.restore()
    this.window.show()
    this.window.focus()
    return true
  }

  close() {
    if (!this.window.isDestroyed()) this.window.destroy()
  }

  async load(url = this.adapter.home) {
    if (!creatorUrl(this.adapter, url)) throw new Error('Invalid destination')
    const contents = this.view.webContents
    // A slow dashboard image need not hold up the account check.
    const ready = Promise.withResolvers<void>()
    contents.once('dom-ready', ready.resolve)
    try {
      const load = contents.loadURL(url).catch((error: unknown) => {
        // A signed-out dashboard can redirect to sign-in before DOM ready.
        if (
          this.adapter.loginUrl &&
          url === this.adapter.home &&
          record(error) &&
          error.code === 'ERR_ABORTED'
        )
          return Promise.race([ready.promise, this.closed])
        throw error
      })
      await bounded(Promise.race([load, ready.promise]), 30_000)
    } finally {
      contents.removeListener('dom-ready', ready.resolve)
    }
  }

  private async readProfile() {
    if (this.window.isDestroyed()) return null
    const contents = this.view.webContents
    // A redirect can leave the old document's script pending until its timeout.
    const navigation = Promise.withResolvers<null>()
    const cancel = () => navigation.resolve(null)
    contents.once('did-navigate', cancel)
    try {
      const result = await Promise.race([
        this.closed,
        navigation.promise,
        this.getIdentity(true).catch(() => null),
      ])
      return result === 'closed' ? null : result
    } finally {
      contents.off('did-navigate', cancel)
    }
  }

  async dashboardIdentity() {
    let user = await this.readProfile()
    if ('editor' in this.adapter) return user
    // Creator sites can briefly show a signed-out page while restoring the session.
    for (const ms of [500, 1500]) {
      if (user && user !== 'expired') return user
      await Promise.race([this.closed, delay(ms)])
      if (this.window.isDestroyed()) return null
      user = await this.readProfile()
    }
    if (this.window.isDestroyed()) return null
    if (!user && isLoginPage(this.adapter, this.url)) return 'expired' as const
    return user
  }

  async getIdentity(withAvatar = false): Promise<Identity | 'expired' | null> {
    if (!creatorUrl(this.adapter, this.url)) return null
    const script = `(${identityScript})(${JSON.stringify(this.origin)},${this.adapter.getIdentity})`
    const value = await bounded(this.view.webContents.mainFrame.executeJavaScript(script), 6500)
    if (value === 'expired') return value
    if (
      !record(value) ||
      typeof value.identity !== 'string' ||
      !/^[a-zA-Z0-9_.@-]{2,256}$/.test(value.identity)
    )
      return null
    return {
      identity: value.identity,
      name: displayText(value.name),
      avatar: withAvatar
        ? await bounded(
            loadAvatar(this.view.webContents, this.adapter, value.avatarUrl),
            4000,
          ).catch(() => null)
        : null,
    }
  }

  async login() {
    this.show()
    try {
      // External sign-in pages need the return URL supplied by the creator site.
      const { loginUrl } = this.adapter
      await this.load(loginUrl && creatorUrl(this.adapter, loginUrl) ? loginUrl : this.adapter.home)
      const deadline = Date.now() + 5 * 60_000
      while (Date.now() < deadline && !this.window.isDestroyed()) {
        const result = await this.readProfile()
        if (result && result !== 'expired') return result
        await Promise.race([this.closed, delay(1800)])
      }
    } catch {
      // Closing the window also cancels its pending navigation.
    }
    return this.window.isDestroyed() ? ('cancelled' as const) : ('unavailable' as const)
  }

  get editorAdapter() {
    if (!('editor' in this.adapter)) throw new Error('Unsupported editor')
    return this.adapter
  }

  async edit(operation: Operation, data?: unknown): Promise<unknown> {
    const adapter = this.editorAdapter
    const url = this.url
    if (!creatorUrl(adapter, url) || (operation !== 'newArticle' && !adapter.isEditor(url)))
      throw new Error('Invalid editor')
    const args = [url, operation, data].map((value) => JSON.stringify(value)).join(',')
    return bounded(
      this.view.webContents.executeJavaScriptInIsolatedWorld(EDITOR_WORLD, [
        { code: `(${editorScript})(${adapter.editor},${args})` },
      ]),
      operation === 'manualSave' ? 30 * 60_000 : 90_000,
    )
  }

  async openNewEditor() {
    const adapter = this.editorAdapter
    this.openingEditor = true
    try {
      // The navigation may destroy the document that handled the click.
      await this.edit('newArticle').catch(() => false)
      const deadline = Date.now() + 20_000
      while (this.url && Date.now() < deadline) {
        if (creatorUrl(adapter, this.url) && adapter.isEditor(this.url)) return
        await delay(200)
      }
      throw new Error('Editor did not open')
    } finally {
      this.openingEditor = false
    }
  }
}
