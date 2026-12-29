import { join } from 'node:path'
import { BrowserWindow, dialog, nativeImage, type IpcMainInvokeEvent } from 'electron'
import type { MediaInvokes } from '@shared/media-publishing'
import type { Artifacts } from '../artifacts'
import { artifactUrl } from '../artifacts/origins'
import { broadcast, sendEvent } from '../events'
import { t } from '../i18n'
import { liveContents } from '../live-contents'
import { LocalMediaProvider } from './local'
import { MediaProposals } from './proposals'
import { PublishingService } from './service'
import { MediaStore } from './store'
import { localArticle, loginRequest, mediaId, selection } from './validation'

type Register = <C extends keyof MediaInvokes>(
  channel: C,
  arity: number,
  fn: (
    caller: { event: Pick<IpcMainInvokeEvent, 'sender'> },
    ...args: unknown[]
  ) => Promise<MediaInvokes[C]['result']>,
) => void

export function registerPublishingIpc(handle: Register, artifacts: Artifacts, dataPath: string) {
  const store = new MediaStore(join(dataPath, 'media-publishing.json'), () =>
    broadcast('publishing:changed', null),
  )
  const service = new PublishingService(store, new LocalMediaProvider(), (id, version) =>
    artifacts.publishingSource(id, version),
  )
  const proposals = new MediaProposals(service, (sessionId, windowId) => {
    sendEvent(liveContents(BrowserWindow.fromId(windowId)), 'publishing:proposal', sessionId)
  })
  handle('publishing:pending', 1, async ({ event }, sessionId) =>
    proposals.pending(BrowserWindow.fromWebContents(event.sender)?.id ?? -1, sessionId),
  )
  handle('publishing:decide', 3, ({ event }, sessionId, id, accept) =>
    proposals.decide(BrowserWindow.fromWebContents(event.sender)?.id ?? -1, sessionId, id, accept),
  )
  handle('publishing:accounts', 0, () => service.accounts())
  handle('publishing:login', 1, ({ event }, value) => {
    const request = loginRequest(value)
    const parent = BrowserWindow.fromWebContents(event.sender)
    if (!parent) throw new Error('Media window unavailable')
    return service.login(request, async ({ name, avatar }, platform) => {
      if (parent.isDestroyed() || event.sender.isDestroyed()) return false
      const answer = await dialog.showMessageBox(parent, {
        message: t('mediaAccounts.confirm', { platform: t(`mediaAccounts.${platform}`) }),
        detail: name,
        ...(avatar && { icon: nativeImage.createFromDataURL(avatar) }),
        buttons: [
          t(request.kind === 'add' ? 'mediaAccounts.add' : 'mediaAccounts.reconnect'),
          t('mediaAccounts.cancel'),
        ],
        cancelId: 1,
        defaultId: 0,
      })
      return answer.response === 0 && !parent.isDestroyed() && !event.sender.isDestroyed()
    })
  })
  handle('publishing:set-favorite', 2, (_, id, favorite) => {
    if (typeof favorite !== 'boolean') throw new Error('Invalid favorite')
    return service.setFavorite(mediaId(id), favorite)
  })
  handle('publishing:remove', 1, (_, id) => service.remove(mediaId(id)))
  handle('publishing:open-account', 1, (_, id) => service.openAccount(mediaId(id)))
  handle('publishing:review', 1, ({ event }, request) => {
    const checked = selection(request)
    if (!artifacts.origins.isOpenedIn(event.sender, artifactUrl(checked.articleId)))
      throw new Error('Article is closed')
    return service.review(event.sender.id, checked)
  })
  handle('publishing:confirm', 1, ({ event }, id) => service.confirm(event.sender.id, mediaId(id)))
  handle('publishing:history', 1, ({ event }, value) => {
    const id = localArticle(value)
    if (!artifacts.origins.isOpenedIn(event.sender, artifactUrl(id)))
      throw new Error('Article is closed')
    return service.history(id)
  })
  handle('publishing:open-editor', 1, (_, id) => service.openEditor(mediaId(id)))
  handle('publishing:verify', 1, (_, id) => service.verify(mediaId(id)))
  return proposals
}
