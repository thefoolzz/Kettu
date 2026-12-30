import { lazyPart } from '@renderer/components/lazy-part'

// The main area and side panel share the same pending import. Intent warms only code, never
// opens an artifact, starts a watch or marks a version as seen.
export const ArtifactsPage = lazyPart(() => import('./artifacts-page'))
export const ArtifactViewer = lazyPart(() => import('./artifact-viewer'))

function preloadLibrary() {
  void ArtifactsPage.preload().catch(() => {})
}

export function libraryIntent(key: string) {
  return key === 'artifacts' ? { onPointerEnter: preloadLibrary, onFocus: preloadLibrary } : {}
}

export function preloadViewer() {
  void ArtifactViewer.preload().catch(() => {})
}
