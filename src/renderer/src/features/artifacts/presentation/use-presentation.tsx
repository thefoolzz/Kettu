import { slideSheets, diagramSheets } from './sheets'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PresentationPlan } from '@shared/artifact-presentation'
import type { Diagram } from '@shared/diagram/format'
import type { CanvasDoc } from '@shared/canvas-doc'
import { toast } from '@renderer/components/ui/toast'
import { artifactRefOf } from '@renderer/lib/host'
import { i18n } from '@renderer/lib/i18n'
import { isWeb } from '@renderer/lib/platform'
import { setDeckSlide } from '@renderer/stores/artifact-deck'
import { setViewerState, type ViewerState } from '@renderer/stores/artifact-viewer'
import { prefersReducedMotion } from '@renderer/stores/settings'
import type { CanvasControls, CanvasState } from '../canvas-controls'
import { canvasSheets } from '../canvas-sheets'
import { CanvasPresent } from '../canvas-present'
import { DeckPresent } from '../deck-present'
import { DiagramPresent } from '../diagram-present'
import { takeVersion } from '../saved-version'
import type { ShownVersion } from '../use-artifact'
import type { DeckOutline } from '../use-deck'

interface PresentationInput {
  id: string
  title: string
  url: string | null
  showing: boolean
  latest: boolean
  shown: ShownVersion | null | undefined
  deck: DeckOutline | null | undefined
  deckSlide: number
  diagram: Diagram | null
  diagramPageId: string | null
  doc: CanvasDoc | null
  controls: CanvasControls
  canvasState: CanvasState
  state: Pick<ViewerState, 'opened' | 'selection' | 'page'>
  pageName: ((index: number) => string) | null
}

export function usePresentation({
  id,
  title,
  url,
  showing,
  latest,
  shown,
  deck,
  deckSlide,
  diagram,
  diagramPageId,
  doc,
  controls,
  canvasState,
  state,
  pageName,
}: PresentationInput) {
  const [inline, setInline] = useState<string | null>(null)
  const frames = useMemo(
    () =>
      canvasSheets(
        doc,
        shown?.doc ? null : (shown?.canvas?.pages ?? null),
        pageName ?? (() => title),
        title,
      ).filter((frame) => !frame.file || shown?.paths.has(frame.file)),
    [doc, shown, pageName, title],
  )
  const sheets = useMemo<PresentationPlan['sheets']>(() => {
    if (deck)
      return slideSheets(deck).map((s) => ({
        ...s,
        target: { kind: 'slide', number: Number(s.key) },
      }))
    if (diagram)
      return diagramSheets(diagram.pages).map((s) => ({
        ...s,
        target: { kind: 'diagram', page: s.key },
      }))
    return frames.map(({ file, page, ...s }) => ({
      ...s,
      target: file
        ? { kind: 'file', file }
        : { kind: 'legacy', group: page!.group, index: page!.index },
    }))
  }, [deck, diagram, frames])

  const finish = useCallback(
    (key: string) => {
      setInline(null)
      const sheet = sheets.find((s) => s.key === key)
      if (!sheet) return
      switch (sheet.target.kind) {
        case 'slide':
          setDeckSlide(id, sheet.target.number)
          break
        case 'diagram':
          setViewerState(id, { page: key })
          break
        case 'legacy':
          controls.commands?.focus(Number(key))
          break
        case 'file':
          setViewerState(id, (was) => ({
            page: sheet.group,
            selection: [key],
            opened: was.opened ? key : null,
          }))
      }
    },
    [id, sheets, controls],
  )

  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [id])
  const from = useCallback(
    (key: string) => {
      if (!showing || !shown || !url || !sheets.length) return
      const start = sheets.some((s) => s.key === key) ? key : sheets[0]!.key
      if (isWeb) {
        setInline(start)
        return
      }
      takeVersion(
        { id, version: shown.version, canvas: !!shown.canvas, latest },
        async (version) => {
          if (!active.current) return
          const last = await window.kettu.artifacts.present(artifactRefOf(id), {
            title,
            start,
            sheets,
            version,
            reduceMotion: prefersReducedMotion(),
          })
          if (last && active.current) finish(last)
        },
        () => toast(i18n.t('artifacts:present.failed'), undefined, { tone: 'warning' }),
      )
    },
    [showing, shown, url, sheets, id, title, latest, finish],
  )

  function start() {
    if (deck) return from(String(Math.min(deckSlide, deck.slides.length)))
    if (diagram) return from(diagramPageId ?? '')
    if (!doc) return from(String(canvasState.focused ?? canvasState.selected))
    const selected = state.opened ?? state.selection[0]
    const page = state.page ?? doc.canvases[0]?.id
    from(
      frames.find((frame) => frame.key === selected && frame.group === page)?.key ??
        frames.find((frame) => frame.group === page)?.key ??
        '',
    )
  }

  const player =
    !inline || !shown || !url ? null : deck ? (
      <DeckPresent
        artifactId={id}
        url={url}
        deck={deck}
        title={title}
        start={Number(inline)}
        onExit={(last) => finish(String(last))}
      />
    ) : diagram ? (
      <DiagramPresent
        read={{ version: shown.version, diagram }}
        title={title}
        start={inline}
        onExit={finish}
      />
    ) : (
      <CanvasPresent
        artifactId={id}
        url={url}
        shown={shown}
        title={title}
        sheets={frames}
        start={inline}
        onExit={finish}
      />
    )
  return { present: showing && sheets.length ? start : null, from, player }
}
