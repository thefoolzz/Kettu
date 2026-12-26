import { join } from 'node:path'
import type { IpcMainInvokeEvent } from 'electron'
import type { MediaInvokes } from '@shared/media-publishing'
import type { Artifacts } from '../artifacts'
import { artifactUrl } from '../artifacts/origins'
import { broadcast } from '../events'
import { LocalMediaProvider } from './local'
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
  handle('publishing:accounts', 0, () => service.accounts())
  handle('publishing:login', 1, (_, request) => service.login(loginRequest(request)))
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
}
