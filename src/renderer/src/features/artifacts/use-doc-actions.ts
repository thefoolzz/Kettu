import { useMemo, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ARTIFACT_ENTRY } from '@shared/artifact-files'
import type { ArtifactPngPage } from '@shared/ipc'
import { toast } from '@renderer/components/ui/toast'
import { artifactRefOf, errorMessage } from '@renderer/lib/host'
import { useHostHas } from '@renderer/lib/host-features'
import { takeVersion } from './saved-version'
import type { DocPageActions } from './canvas-editor'
import type { PageActions } from './canvas-view'
import type { ShownVersion } from './use-artifact'

/** A page's size for its image, within what a frame may be. */
function clampSize(width: number, height: number): { width: number; height: number } {
  const clamp = (n: number) => Math.min(8_000, Math.max(64, Math.round(n)))
  return { width: clamp(width), height: clamp(height) }
}

/** All page formats use the same save-before-export guard and image bounds. */
export function useDocActions({
  id,
  title,
  shown,
  latest,
  pageName,
  pageFile,
  area,
  present,
  askFrames,
}: {
  id: string
  title: string
  shown: ShownVersion | null
  latest: boolean
  pageName: ((index: number) => string) | null
  pageFile: string | undefined
  area: RefObject<HTMLDivElement | null>
  present: (key: string) => void
  askFrames: DocPageActions['handOff']
}) {
  const { t } = useTranslation('artifacts')
  const renders = useHostHas('thumbnails') === true
  return useMemo(() => {
    function download(page: ArtifactPngPage['page'], width: number, height: number, name: string) {
      if (!shown) return
      takeVersion(
        { id, version: shown.version, canvas: shown.canvas !== null, latest },
        (version) =>
          window.kettu.artifacts.png(
            artifactRefOf(id),
            version,
            page,
            clampSize(width, height),
            name,
          ),
        (error) =>
          toast(t('canvas.pngFailed', { error: errorMessage(error) }), undefined, {
            tone: 'warning',
          }),
      )
    }
    const canvasActions: DocPageActions = {
      download:
        renders && shown
          ? (page) => {
              const index = shown.canvas?.pages.findIndex((p) => p.id === page.id) ?? -1
              download(
                { group: 0, index: Math.max(0, index) + 1, file: page.file },
                page.width,
                page.height,
                `${title} - ${page.name}`,
              )
            }
          : null,
      hasFile: (page) => !!shown?.paths.has(page.file),
      present: (page) => present(page.id),
      handOff: askFrames,
    }
    const legacyActions: PageActions = {
      download: renders
        ? (index) => {
            const page = shown?.canvas?.pages[index]
            if (!page) return
            download(
              { group: page.group, index: page.index, file: page.file ?? undefined },
              page.width,
              page.height,
              pageName ? `${title} - ${pageName(index)}` : title,
            )
          }
        : null,
      present: (index) => present(String(index)),
    }
    const downloadWebPage =
      renders && pageFile
        ? () => {
            const rect = area.current?.getBoundingClientRect()
            const page = pageFile !== ARTIFACT_ENTRY ? { group: 0, index: 1, file: pageFile } : null
            download(page, rect?.width ?? 1280, rect?.height ?? 800, title)
          }
        : undefined
    return { canvasActions, legacyActions, downloadWebPage }
  }, [id, title, shown, latest, pageName, pageFile, area, present, askFrames, renders, t])
}
