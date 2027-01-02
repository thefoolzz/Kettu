// Keep the editor catalog out of the host's deeply nested translation key types.
import 'i18next'
import type artifacts from '@shared/locales/en/artifacts.json'

declare module 'i18next' {
  interface ResourceNamespaceMap {
    artifacts: typeof artifacts
  }
}
