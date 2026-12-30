import { progressToast, toast } from '@renderer/components/ui/toast'
import { errorMessage } from '@renderer/lib/host'
import { i18n } from '@renderer/lib/i18n'
import { fileManagerName, isWeb } from '@renderer/lib/platform'

/** Whether this browser can save a folder, which exporting a version of several files needs. */
export function canSaveFolders(): boolean {
  return (
    !isWeb ||
    typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  )
}

/** What an export's toast says while it runs, once it saved and when it failed. */
export interface ExportText {
  exporting: string
  exported: string
  failed: (error: string) => string
}

const artifactText = (title: string): ExportText => ({
  exporting: i18n.t('artifacts:menu.exporting', { title }),
  exported: i18n.t('artifacts:menu.exported', { title }),
  failed: (error) => i18n.t('artifacts:menu.exportFailed', { title, error }),
})

/**
 * Saves a copy where the user chooses, saying how it went; `save` gives the path written, true
 * where there is none to show, or false when cancelled.
 */
export function exportWith(
  title: string,
  save: () => Promise<string | boolean>,
  text: ExportText = artifactText(title),
): void {
  const shown = progressToast(text.exporting)
  save().then(
    (saved) => {
      if (saved === false) return shown.close()
      shown.done(
        text.exported,
        typeof saved === 'string'
          ? {
              label: i18n.t('artifacts:menu.showIn', { name: fileManagerName() }),
              onClick: () =>
                void window.kettu.shell
                  .showItem(saved)
                  .catch((error: unknown) =>
                    toast(errorMessage(error), undefined, { tone: 'warning' }),
                  ),
            }
          : undefined,
      )
    },
    (error: unknown) =>
      shown.failed(text.failed(errorMessage(error)), {
        label: i18n.t('common:actions.retry'),
        onClick: () => exportWith(title, save, text),
      }),
  )
}
