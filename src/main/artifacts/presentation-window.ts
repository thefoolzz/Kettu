import { BrowserWindow, type Session, type WebContents } from 'electron'
import type { PresentationPage, PresentationPlan } from '@shared/artifact-presentation'
import { limitBroadcasts } from '../events'
import { locale } from '../i18n'
import { onPageGone } from '../page-cleanup'
import { loadRenderer, rendererPage } from '../renderer'
import { createPresentationWindow } from '../window'
import { artifactHost } from './origins'
import { guardPlayback } from './thumbnails'

const active = new WeakMap<WebContents, BrowserWindow>()

/** An independent local page with no app IPC. Only the position returns to the owner. */
export async function playPresentation(
  owner: WebContents,
  session: Session,
  origin: string,
  plan: PresentationPlan,
): Promise<string | null> {
  const existing = active.get(owner)
  if (existing && !existing.isDestroyed()) {
    existing.focus()
    return null
  }
  const window = createPresentationWindow({
    title: plan.title,
    webPreferences: {
      session,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      disableDialogs: true,
      spellcheck: false,
    },
  })
  active.set(owner, window)
  const contents = window.webContents
  limitBroadcasts(contents, [])
  guardPlayback(contents, artifactHost(origin)!)
  const close = () => {
    if (!window.isDestroyed()) window.destroy()
  }
  const detach = onPageGone(owner, close)
  owner.once('did-navigate', close)
  const positions = new Set(plan.sheets.map((sheet) => sheet.key))
  let last: string | null = null
  let crashed = false
  const closed = new Promise<void>((resolve) => window.once('closed', resolve))
  contents.once('render-process-gone', () => {
    crashed = true
    close()
  })
  contents.ipc.on('presentation:position', (event, key: unknown) => {
    if (
      event.senderFrame === contents.mainFrame &&
      rendererPage(event.senderFrame.url) === 'presentation' &&
      typeof key === 'string' &&
      positions.has(key)
    )
      last = key
  })
  try {
    if (window.isDestroyed()) return null
    await loadRenderer(window, 'presentation')
    if (window.isDestroyed()) return null
    contents.send('presentation:show', {
      ...plan,
      origin,
      locale: locale(),
    } satisfies PresentationPage)
    window.maximize()
    window.show()
    await closed
    if (crashed) throw new Error('Presentation closed unexpectedly')
    return last
  } finally {
    active.delete(owner)
    owner.off('did-navigate', close)
    detach()
    close()
  }
}
