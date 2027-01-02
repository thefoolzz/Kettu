import { useCallback, useEffect, useMemo } from 'react'
import { ARTIFACT_ENTRY } from '@shared/artifact-files'
import { emitAppEvent } from '@renderer/app/events'
import { useDark } from '@renderer/hooks/use-dark'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { claimDrafts } from '@renderer/stores/artifact-drafts'
import { unsavedOf } from '@renderer/stores/artifact-unsaved'
import { setPaneSelection, useArtifactsStore } from '@renderer/stores/artifacts'
import { keepDoc } from '@renderer/stores/view'
import { anchorOf, anchorsOfGroup } from '../anchors'
import { keepsVideoQuote } from '../composers'
import { ArtifactEditor, useEditorState } from '../editor'
import type { ViewerSource } from './source'

/** Page editing owns its draft recovery, theme and selection in the adjacent composer. */
export function useViewerEditor({ id, title, panel, type, artifact, mode }: ViewerSource) {
  const { url, shown } = artifact
  const docShown = shown?.doc
  const editor = useMemo(() => (url ? new ArtifactEditor(url.slice(0, -1)) : null), [url])
  useEffect(() => () => editor?.dispose(), [editor])
  // A change that did not save before the viewer was left shows again where it was made.
  useEffect(() => {
    let live = true
    const show = (): void => {
      const kept = unsavedOf(id)
      if (!live || kept.length === 0) return
      const params = kept.find((change) => change.kind === 'params')
      if (params?.kind === 'params')
        setViewerState(id, { right: 'tweaks', selection: [params.frame] })
      if (kept.some((change) => change.kind !== 'params')) setViewerState(id, { mode: 'edit' })
      const element = kept.find((change) => change.kind === 'element')
      if (editor && element?.kind === 'element') editor.repick(element.page, element.src)
    }
    show()
    // A previous window may have left drafts on disk when the app quit.
    void claimDrafts(id).then((claimed) => claimed && show())
    return () => {
      live = false
    }
  }, [id, editor])
  // Pins and the picked outline take the theme's colors, again when the color mode changes.
  const dark = useDark()
  useEffect(() => editor?.restyle(), [editor, dark])
  const editing = useEditorState(editor)
  // Commenting on it or editing it keeps its tab, which a preview would give up to the next click;
  // a document opens ready to type in, so only what is typed in it keeps it.
  const besidePanel = panel?.panel ?? null
  useEffect(() => {
    if (besidePanel && mode !== 'view' && type !== 'document')
      keepDoc(besidePanel, `artifact:${id}`)
  }, [besidePanel, mode, id, type])
  // The canvas document sets the editor's mode itself, as a frame it enters is picked in.
  useEffect(() => {
    if (!editor || docShown) return
    editor.setMode(mode === 'comment' ? 'comment' : mode === 'edit' ? 'select' : null)
  }, [editor, mode, docShown])
  // What is picked beside a session is the context its composer offers, until something else is.
  useEffect(() => {
    if (!besidePanel || editing.mode !== 'select' || !shown) return
    if (editing.pickedGroup && editing.pickedGroup.selections.length > 0) {
      const anchors = anchorsOfGroup(editing.pickedGroup, shown)
      if (anchors[0]) {
        setPaneSelection({
          sessionId: besidePanel,
          artifactId: id,
          title,
          anchor: anchors[0],
          others: anchors.slice(1),
        })
        emitAppEvent({ kind: 'focus-composer', sessionId: besidePanel })
      }
      return
    }
    if (!editing.picked) return
    setPaneSelection({
      sessionId: besidePanel,
      artifactId: id,
      title,
      anchor: anchorOf(editing.picked, shown),
    })
  }, [besidePanel, editing.mode, editing.picked, editing.pickedGroup, shown, id, title])
  const choosePage = useCallback(
    (index: number) => {
      const page = shown?.canvas?.pages[index]
      if (!besidePanel || !page || !shown) return
      setPaneSelection({
        sessionId: besidePanel,
        artifactId: id,
        title,
        anchor: {
          version: shown.version,
          path: ARTIFACT_ENTRY,
          page: { number: page.number, name: page.name },
          offset: null,
          tag: null,
          text: '',
          missing: false,
        },
      })
    },
    [shown, besidePanel, id, title],
  )
  useEffect(
    () => () => {
      const picked = useArtifactsStore.getState().paneSelection
      if (!besidePanel || picked?.sessionId !== besidePanel || picked.artifactId !== id) return
      if (!keepsVideoQuote(picked)) setPaneSelection(null)
    },
    [id, besidePanel],
  )

  return { editor, editing, choosePage }
}

export type ViewerEditor = ReturnType<typeof useViewerEditor>
