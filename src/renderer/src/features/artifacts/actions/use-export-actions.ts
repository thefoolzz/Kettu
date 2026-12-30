import type { ArtifactOfficeFile } from '@shared/artifact-office-file'
import {
  EXPORT_FORMATS,
  type ArtifactExportFormat,
  type ArtifactTypeName,
} from '@shared/artifact-types'
import { toast } from '@renderer/components/ui/toast'
import { useArtifactFormats } from '@renderer/features/slots/export-slot'
import { artifactRefOf, errorMessage } from '@renderer/lib/host'
import { useHostHas } from '@renderer/lib/host-features'
import { savedVersion, takeVersion, type VersionTaken } from '../saved-version'
import { saveBack, saveBackBlocked, stopSaveBackSync } from '../save-back'
import { canSaveFolders, exportWith } from './export-progress'

interface ExportTarget extends VersionTaken {
  title: string
  files: number
  type: ArtifactTypeName | null
  officeFile?: ArtifactOfficeFile | null
  sheet?: number
  pageFile?: string
}

/** Cards and viewers decorate these same choices. A null format takes the original files. */
export function useExportActions(target: ExportTarget | null) {
  const prints = useHostHas('thumbnails')
  const plugins = useArtifactFormats(
    target && {
      ...target,
      type: target.type ?? (target.canvas ? null : 'page'),
    },
  )
  if (!target) return { formats: [], plugins, office: null }
  const { id, title, sheet, type, officeFile: file } = target
  const noFolder = target.files > 1 && !canSaveFolders()
  const available: readonly (ArtifactExportFormat | null)[] = type ? EXPORT_FORMATS[type] : [null]
  const formats = available
    .filter((format) => format !== 'pdf' || prints)
    .map((format) => ({
      format,
      blocked: noFolder && (format === null || format === 'md'),
      run: () =>
        exportWith(title, async () => {
          const version = await savedVersion(target)
          const ref = artifactRefOf(id)
          return format === null
            ? window.kettu.artifacts.export(ref, version)
            : window.kettu.artifacts.exportAs(
                ref,
                version,
                format,
                type === 'diagram' || format === 'csv' ? sheet : undefined,
              )
        }),
    }))
  const failed = (error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' })
  const office = file && {
    file,
    blocked: saveBackBlocked(file),
    save: () => takeVersion(target, (version) => saveBack(id, version, file, file.sync), failed),
    toggle: () =>
      file.sync
        ? stopSaveBackSync(id, file)
        : takeVersion(target, (version) => saveBack(id, version, file, true), failed),
  }
  return { formats, plugins, office }
}
