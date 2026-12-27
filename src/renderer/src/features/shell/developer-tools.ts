import { isWeb } from '@renderer/lib/platform'
import { CREATOR_DESKTOP } from '@shared/creator-settings'

export const showDeveloperTools = isWeb || !CREATOR_DESKTOP

const developerPanes = new Set(['terminal', 'devices', 'git', 'gitGraph', 'diff', 'requests'])

/** Only offer or restore these panes on clients that expose them. Live agent controls stay available. */
export function offersPane(pane: string): boolean {
  return showDeveloperTools || !developerPanes.has(pane)
}
