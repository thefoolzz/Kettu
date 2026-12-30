import '@renderer/styles/globals.css'
import '../viewer-shell.css'
import { PlayerFrame } from './player-frame'
import { Preview } from './preview'
import { createRoot } from 'react-dom/client'
import type { PresentationPage, PresentationTarget } from '@shared/artifact-presentation'
import { DIAGRAM_PAGE_PARAM } from '@shared/artifact-types'
import { versionUrlPath } from '@shared/artifact-page'
import { applyLanguage } from '@renderer/lib/i18n'
import { PresentStage } from '../present-stage'

declare global {
  interface Window {
    presentation: {
      load(): Promise<PresentationPage>
      position(key: string): void
    }
  }
}

function address({ origin, version }: PresentationPage, target: PresentationTarget): string {
  const page = origin.slice(0, -1) + versionUrlPath(version)
  switch (target.kind) {
    case 'file':
      return origin.slice(0, -1) + versionUrlPath(version, target.file)
    case 'legacy':
      return page + `?page=${target.group}.${target.index}`
    case 'diagram':
      return (
        page + '?' + new URLSearchParams({ view: 'thumbnail', [DIAGRAM_PAGE_PARAM]: target.page })
      )
    case 'slide':
      return page + '?view=thumbnail&slide=' + target.number
  }
}

async function start() {
  const plan = await window.presentation.load()
  await applyLanguage(plan.locale)
  document.documentElement.dataset.theme = 'dark'
  document.documentElement.dataset.client = 'desktop'
  if (plan.reduceMotion) document.documentElement.dataset.reduceMotion = 'always'
  document.title = plan.title
  const pages = new Map(
    plan.sheets.map((sheet) => [sheet.key, { sheet, src: address(plan, sheet.target) }]),
  )
  createRoot(document.getElementById('root')!).render(
    <PresentStage
      title={plan.title}
      sheets={plan.sheets}
      start={plan.start}
      onChange={window.presentation.position}
      onExit={() => window.close()}
      renderSheet={({ key, name }, onKey) => (
        <PlayerFrame title={name} src={pages.get(key)!.src} onKey={onKey} />
      )}
      renderThumb={({ key }) => <Preview {...pages.get(key)!} />}
    />,
  )
}

void start().catch((error: unknown) => {
  console.error('Could not start the presentation', error)
  window.close()
})
