import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { canArrange, frameActions } from '@shared/canvas-actions'
import type { CanvasPage } from '@shared/canvas-doc'
import { prefersReducedMotion } from '@renderer/stores/settings'
import type { CanvasDocState } from './use-canvas-doc'
import type { CanvasStates } from './canvas-editor'
import type { Size } from './camera'
import { dismissToast, toast, undoToast } from '@renderer/components/ui/toast'
import type { ToastId } from '@renderer/components/affect/toaster'
import { showHeldLockToast } from './held-lock'
import {
  buildAddFrameOp,
  buildDeleteOps,
  buildFramePropOps,
  buildTidyOps,
  splitDeletableFrames,
  animateTidy,
  type FramePreset,
  type FramePropPatch,
} from './canvas-arrange'

export function useFrameLayout({
  canvas,
  shownKey,
  pages,
  shownSelection,
  setSelection,
  focused,
  setFocused,
  readOnly,
  states,
  root,
  view,
  atFitRef,
  revealAskedRef,
  fitAllTidied,
}: {
  canvas: CanvasDocState
  shownKey: string
  pages: readonly CanvasPage[]
  shownSelection: readonly string[]
  setSelection: (ids: readonly string[]) => void
  focused: string | null
  setFocused: (id: string | null) => void
  readOnly: boolean
  states?: CanvasStates | null
  root: RefObject<HTMLDivElement | null>
  view: RefObject<Size>
  atFitRef: RefObject<boolean>
  revealAskedRef: RefObject<string | null>
  fitAllTidied: () => void
}) {
  const { t } = useTranslation('artifacts')
  const doc = canvas.doc
  const pendingFlipRef = useRef<ReadonlyMap<string, { x: number; y: number }> | null>(null)
  const fitAfterTidyRef = useRef(false)
  const deleteToastsRef = useRef(new Map<number, ToastId>())
  // Arrange actions: add empty frame, tidy rows (with FLIP animation), delete with undo & lock check,
  // and update frame properties from the right card.
  const addFrame = useCallback(
    (preset: FramePreset) => {
      if (!doc || readOnly || !shownKey) return
      const built = buildAddFrameOp(doc, shownKey, preset, t(`canvas.presets.${preset.id}`))
      revealAskedRef.current = built.id
      atFitRef.current = false
      canvas.apply([built.op])
      setSelection([built.id])
    },
    [doc, readOnly, shownKey, t, canvas, setSelection, revealAskedRef, atFitRef],
  )

  const tidyFrames = useCallback(
    (subsetIds?: readonly string[]) => {
      if (readOnly) return
      const targets = subsetIds ? pages.filter((p) => subsetIds.includes(p.id)) : pages
      if (!canArrange(targets)) return
      const wholePage = !subsetIds || targets.length === pages.length
      const aspect = view.current.height > 0 ? view.current.width / view.current.height : 1.5
      const plan = buildTidyOps(targets, aspect)
      if (plan.ops.length === 0) {
        if (wholePage) fitAllTidied()
        return
      }
      pendingFlipRef.current = plan.movedFrom
      if (wholePage) fitAfterTidyRef.current = true
      canvas.apply(plan.ops)
    },
    [readOnly, pages, canvas, fitAllTidied, view],
  )

  // Dismiss any delete toast as soon as its deletion step is undone via Cmd+Z or another control.
  useEffect(() => {
    const off = canvas.onStepUndone((stepId) => {
      const toastId = deleteToastsRef.current.get(stepId)
      if (toastId !== undefined) {
        deleteToastsRef.current.delete(stepId)
        dismissToast(toastId)
      }
    })
    return off
  }, [canvas])

  useEffect(
    () => () => {
      for (const toastId of deleteToastsRef.current.values()) dismissToast(toastId)
      deleteToastsRef.current.clear()
    },
    [],
  )

  const deleteFrames = useCallback(
    (ids: readonly string[]) => {
      if (!doc || readOnly || ids.length === 0) return
      const targets = pages.filter((page) => ids.includes(page.id))
      if (targets.some((page) => !frameActions(page).remove)) {
        toast(t('canvas.arrange.locked'))
        return
      }
      const { deletable, blocked } = splitDeletableFrames(ids, pages, states?.held)
      if (blocked.length > 0) {
        const first = blocked[0]!
        const heldEntry = states?.held.get(first.page.id)
        showHeldLockToast(t, {
          agent: first.agent,
          where: blocked.length === 1 ? first.page.name : null,
          live: heldEntry?.live ?? false,
          action: 'delete',
          onFollow:
            heldEntry && states?.onFollowSession
              ? () => states.onFollowSession!(heldEntry.sessionId)
              : null,
        })
      }
      if (blocked.length > 0 || !deletable.length) return
      if (deletable.some((page) => page.id === states?.writing?.frame)) {
        toast(t('canvas.arrange.cannotDeleteWritingGeneric'))
        return
      }
      const delIds = deletable.map((p) => p.id)
      const delSet = new Set(delIds)
      const stepId = canvas.apply(buildDeleteOps(delIds))
      setSelection(shownSelection.filter((id) => !delSet.has(id)))
      if (focused && delSet.has(focused)) setFocused(null)
      const toastId = undoToast(
        {
          title:
            deletable.length === 1
              ? t('canvas.arrange.deletedOne', { name: deletable[0]!.name })
              : t('canvas.arrange.deletedMany', { count: deletable.length }),
        },
        {
          label: t('board.undo'),
          onClick: () => {
            if (stepId !== null && canvas.undoStep(stepId)) setSelection(delIds)
          },
        },
        {
          onDismiss: () => {
            if (stepId !== null) deleteToastsRef.current.delete(stepId)
          },
        },
      )
      if (stepId !== null) deleteToastsRef.current.set(stepId, toastId)
    },
    [doc, readOnly, pages, states, t, canvas, shownSelection, setSelection, focused, setFocused],
  )

  const updateFrameProps = useCallback(
    (page: CanvasPage, patch: FramePropPatch) => {
      if (!frameActions(page, { readOnly }).move) return
      const ops = buildFramePropOps(page, patch)
      if (ops.length === 0) return
      atFitRef.current = false
      canvas.apply(ops)
    },
    [readOnly, canvas, atFitRef],
  )

  // FLIP animation after Tidy, and smooth camera fit for whole-page tidy.
  useLayoutEffect(() => {
    const movedFrom = pendingFlipRef.current
    if (movedFrom) {
      pendingFlipRef.current = null
      if (!prefersReducedMotion() && root.current) {
        animateTidy(root.current, pages, movedFrom)
      }
    }
    if (fitAfterTidyRef.current) {
      fitAfterTidyRef.current = false
      fitAllTidied()
    }
  }, [pages, fitAllTidied, root])

  return { addFrame, tidyFrames, deleteFrames, updateFrameProps }
}
