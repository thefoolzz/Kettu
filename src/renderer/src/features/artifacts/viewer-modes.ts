import { ARTIFACT_MODES } from '@shared/artifact-types'
import type { ViewerMode } from '@renderer/stores/artifact-viewer'
import type { ArtifactKind } from './model'

const PAGE_MODES: readonly ViewerMode[] = ['view', 'comment', 'edit']
const READ_ONLY: readonly ViewerMode[] = ['view']

/** In toolbar order, including the modes that can be temporarily unavailable. */
export function modesOf(kind: ArtifactKind | null, pictureBoard = false): readonly ViewerMode[] {
  if (pictureBoard) return READ_ONLY
  if (kind === 'canvas' || kind === 'web') return PAGE_MODES
  return kind ? (ARTIFACT_MODES[kind] ?? READ_ONLY) : READ_ONLY
}

/** The toolbar, keys and content menus must agree, including during a version preview. */
export function availableModes(
  modes: readonly ViewerMode[],
  latest: boolean,
  offline: boolean,
): readonly ViewerMode[] {
  if (!latest) return READ_ONLY
  return offline ? modes.filter((mode) => mode !== 'edit') : modes
}
