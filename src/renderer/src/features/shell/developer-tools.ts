import { isWeb } from '@renderer/lib/platform'

// The desktop workspace is for creation. Web clients retain the host's developer tools.
export const showDeveloperTools = isWeb

const developerPanes = new Set(['terminal', 'devices', 'git', 'gitGraph', 'diff', 'requests'])

/** Only offer or restore these panes on clients that expose them. Live agent controls stay available. */
export function offersPane(pane: string): boolean {
  return showDeveloperTools || !developerPanes.has(pane)
}
