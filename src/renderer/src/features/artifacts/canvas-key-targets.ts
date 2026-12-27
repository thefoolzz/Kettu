const SPACE_CONTROL_SELECTOR =
  'button, a[href], summary, [role="button"], [role="link"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="radio"], [role="checkbox"], [role="switch"], [role="tab"], [role="treeitem"]'

const ARROW_WIDGET_SELECTOR =
  '[role="tree"], [role="radiogroup"], [role="tablist"], [role="separator"]'

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="dialog"], [role="menu"], [role="listbox"]',
    ),
  )
}

export function isSpaceControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(SPACE_CONTROL_SELECTOR))
}

export function isArrowWidgetTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(ARROW_WIDGET_SELECTOR))
}
