// What an artifact is exported as and saved to, for the Export button and the bar's More.

import type { IconSvgElement } from '@hugeicons/react'
import {
  Copy01Icon,
  Csv01Icon,
  Doc01Icon,
  File02Icon,
  FolderExportIcon,
  FolderOpenIcon,
  Image01Icon,
  Pdf01Icon,
  PresentationBarChart01Icon,
  RefreshIcon,
  SourceCodeIcon,
  Svg01Icon,
  Unlink04Icon,
  Xls01Icon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import type { ArtifactOfficeFile } from '@shared/artifact-office-file'
import {
  CONTENT_ENTRIES,
  type ArtifactExportFormat,
  type ArtifactTypeName,
} from '@shared/artifact-types'
import { Icon, type MenuItem } from '@renderer/components/affect/app-shell'
import { toast } from '@renderer/components/ui/toast'
import { useExportActions } from './actions/use-export-actions'
import { copyOrTell } from '@renderer/lib/clipboard'
import { basename } from '@renderer/lib/format'
import { errorMessage, host } from '@renderer/lib/host'
import { useHostHasRecord } from '@renderer/lib/host-features'
import { askArtifactDialog } from '@renderer/stores/artifacts'
import { takeVersion } from './saved-version'

const FORMATS = {
  docx: { label: 'doc.export.word', icon: Doc01Icon },
  pptx: { label: 'export.powerpoint', icon: PresentationBarChart01Icon },
  xlsx: { label: 'export.excel', icon: Xls01Icon },
  csv: { label: 'export.csv', icon: Csv01Icon },
  pdf: { label: 'doc.export.pdf', icon: Pdf01Icon },
  md: { label: 'doc.export.markdown', icon: File02Icon },
  png: { label: 'export.png', icon: Image01Icon },
  svg: { label: 'export.svg', icon: Svg01Icon },
  mmd: { label: 'export.mermaid', icon: SourceCodeIcon },
} as const satisfies Record<ArtifactExportFormat, { label: string; icon: IconSvgElement }>

/** What of an artifact is exported, and what it can be exported as. */
export interface ExportProps {
  id: string
  title: string
  version: number
  /** `version` is the latest, not an earlier one picked in the history. */
  latest: boolean
  /** The version's files: Markdown with pictures, or a page of several, is saved as a folder. */
  files: number
  /** The type it was made from; null for a page. */
  type: ArtifactTypeName | null
  /** The page is a canvas. */
  canvas?: boolean
  /** The project's folder a document may be saved into; null for one under No project. */
  project: string | null
  /** The file of the project the document is kept in sync with, relative to the project. */
  projectFile: string | null
  /** The Office file of the project it was opened from, which it saves back to. */
  officeFile?: ArtifactOfficeFile | null
  /** The workbook's sheet shown, from 0, which CSV writes, or the diagram's page. */
  sheet?: number
  pageFile?: string
  /** Saves a single page as an image, where a host can render it. */
  onDownloadPng?: () => void
}

/** The formats an artifact is exported as, and the places it is saved to, as a menu's items. */
export function useExportItems({
  id,
  title,
  version,
  latest,
  files,
  type,
  canvas = false,
  project,
  projectFile,
  officeFile = null,
  sheet,
  pageFile,
  onDownloadPng,
}: ExportProps): MenuItem[] {
  const { t } = useTranslation('artifacts')
  const savesToProject = useHostHasRecord('projectFiles') === true
  const tile = (format: string, icon: IconSvgElement) => (
    <span className="ads-export__tile" data-format={format}>
      <Icon icon={icon} size={15} />
    </span>
  )
  const taken = { id, version, canvas, latest }
  const failed = (error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' })
  const { formats, plugins, office } = useExportActions({
    ...taken,
    title,
    type,
    sheet,
    files,
    officeFile,
    pageFile,
  })
  const added = plugins.map((format): MenuItem => ({
    label: format.label,
    logo: tile('plugin', format.icon),
    description: format.plugin.title,
    onSelect: format.open,
  }))
  const items: MenuItem[] = []
  for (const { format, blocked, run } of formats) {
    const shape = format
      ? FORMATS[format]
      : ({ label: 'export.files', icon: FolderOpenIcon } as const)
    items.push({
      label: t(shape.label),
      logo: tile(format ?? 'files', shape.icon),
      description: blocked ? t('menu.exportNoFolders') : undefined,
      shortcut: blocked
        ? undefined
        : !format
          ? t('export.fileCount', { count: files })
          : format === 'md' && files > 1
            ? t('doc.export.withPictures')
            : `.${format}`,
      disabled: blocked,
      onSelect: run,
    })
  }
  if (type) {
    items.push(...added)
    if (type === 'document' && project !== null && savesToProject) {
      const saveTo = (): void =>
        takeVersion(
          taken,
          (version) =>
            askArtifactDialog({
              kind: 'saveToProject',
              id,
              title,
              version,
              project,
              synced: projectFile,
            }),
          failed,
        )
      if (projectFile === null) {
        items.push({
          label: t('saveToProject.menu'),
          icon: FolderExportIcon,
          shortcut: basename(project),
          divider: true,
          onSelect: saveTo,
        })
      } else {
        items.push(
          {
            label: t('saveToProject.syncedTo', { path: projectFile }),
            icon: RefreshIcon,
            description: t('saveToProject.syncedDescription'),
            divider: true,
            onSelect: saveTo,
          },
          {
            label: t('saveToProject.stop'),
            icon: Unlink04Icon,
            onSelect: () =>
              void host('artifacts.stopSync', { id }).then(
                () => toast(t('saveToProject.stopped', { path: projectFile })),
                (error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' }),
              ),
          },
        )
      }
    }
    if (office) {
      const { file: officeFile, blocked, save, toggle } = office
      const file = basename(officeFile.path)
      const folder = officeFile.path.includes('/')
        ? officeFile.path.slice(0, officeFile.path.lastIndexOf('/') + 1)
        : project
          ? basename(project)
          : undefined
      items.push(
        {
          label: t('saveBack.menu', { file }),
          icon: FolderExportIcon,
          shortcut: blocked === undefined ? folder : undefined,
          divider: true,
          disabled: blocked !== undefined,
          description: blocked,
          onSelect: save,
        },
        {
          label: t('saveBack.sync'),
          icon: RefreshIcon,
          checked: officeFile.sync,
          disabled: blocked !== undefined,
          description:
            !officeFile.sync && officeFile.stopped === 'changed'
              ? t('saveBack.stoppedChanged')
              : undefined,
          onSelect: toggle,
        },
      )
    }
    if (type === 'document') {
      items.push({
        label: t('doc.export.copy'),
        icon: Copy01Icon,
        divider: !(project !== null && savesToProject),
        onSelect: () =>
          takeVersion(
            taken,
            async (version) => {
              const path = CONTENT_ENTRIES.document
              const { bytes } = await host('artifacts.file', { id, version, path })
              await copyOrTell(new TextDecoder().decode(bytes), () => toast(t('doc.export.copied')))
            },
            failed,
          ),
      })
    }
  } else {
    if (onDownloadPng) {
      items.push({
        label: t('canvas.downloadPng'),
        logo: tile('png', Image01Icon),
        shortcut: '.png',
        onSelect: onDownloadPng,
      })
    }
    items.push(...added)
  }
  return items
}
