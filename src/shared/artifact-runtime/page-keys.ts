import { MODE_KEYS, PAGE_KEYS, PRESENT_KEYS, type ModeKey, type PageKey } from './page-messages'

/** A focused frame keeps typing and its own controls. Only navigation goes to a player. */
export function pageKey(
  event: KeyboardEvent,
  passKeys: boolean,
  passModes: boolean,
  player?: MessagePort,
): PageKey | ModeKey | undefined {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.keyCode === 229)
    return
  const pressed = event.key.length === 1 ? event.key.toLowerCase() : event.key
  const target = event.target as HTMLElement | null
  if (target?.closest?.('input, textarea, select, [data-kettu-keys]')) return
  const editable = target?.closest?.('[contenteditable]:not([contenteditable="false"])')
  if (player) {
    if (!event.isTrusted || editable) return
    const key = PRESENT_KEYS.find((k) => k === pressed)
    if (!key) return
    event.preventDefault()
    event.stopImmediatePropagation()
    player.postMessage({ key, shift: event.shiftKey })
    return
  }
  // By the key's place, as the viewer reads it. A script cannot switch modes.
  const mode =
    passModes && event.isTrusted && !event.shiftKey && !event.repeat
      ? MODE_KEYS.find((k) => event.code === `Key${k.toUpperCase()}`)
      : undefined
  if (editable) {
    // A sheet in View may focus an editable cell that takes no typing.
    if (!mode || !target?.closest('[data-kettu-mode-keys]')) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  return mode ?? (passKeys ? PAGE_KEYS.find((k) => k === pressed) : undefined)
}
