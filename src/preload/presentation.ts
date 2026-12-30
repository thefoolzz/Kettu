import { contextBridge, ipcRenderer } from 'electron'
import type { PresentationPage } from '@shared/artifact-presentation'

const ready = new Promise<PresentationPage>((resolve) => {
  ipcRenderer.once('presentation:show', (_, page: PresentationPage) => resolve(page))
})

contextBridge.exposeInMainWorld('presentation', {
  load: () => ready,
  position: (key: string) => ipcRenderer.send('presentation:position', key),
})
