import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Box, CanvasPage } from '@shared/canvas-doc'
import type { Camera, Size } from './camera'
import type { CanvasAgent, CanvasStates } from './canvas-editor'
import { contains } from './canvas-model'
import type { EditorFrame } from './editor'

export function useCanvasPresence({
  agents,
  states,
  camera,
  view,
  pages,
  shownKey,
  onViewPage,
  live,
  editorFrames,
}: {
  agents: readonly CanvasAgent[]
  states?: CanvasStates | null
  camera: RefObject<Camera>
  view: RefObject<Size>
  pages: readonly CanvasPage[]
  shownKey: string
  onViewPage?: (id: string | null) => void
  live: ReadonlySet<string>
  editorFrames: RefObject<Map<string, EditorFrame>>
}) {
  const [located, setLocated] = useState<Record<string, Box | null>>({})
  // The page in the middle of the view, for the faces of the user's other devices.
  const lastViewed = useRef<string | null>(null)
  useEffect(() => {
    if (!onViewPage) return
    const timer = setInterval(() => {
      const { x, y, z } = camera.current
      const cx = (view.current.width / 2 - x) / z
      const cy = (view.current.height / 2 - y) / z
      const page = pages.find((p) => contains(p, cx, cy))?.id ?? shownKey ?? null
      if (page !== lastViewed.current) {
        lastViewed.current = page
        onViewPage(page)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [pages, shownKey, onViewPage, camera, view])

  // Where each agent's pointer rests: on the element its write changed, else on its page.
  const agentPages = useMemo(() => {
    const out = new Map<string, CanvasPage>()
    for (const agent of agents) {
      const focus = agent.focus
      if (!focus) continue
      const page = pages.find((p) => (focus.page ? p.id === focus.page : p.file === focus.path))
      if (page) out.set(agent.sessionId, page)
    }
    return out
  }, [agents, pages])
  const locateKey = agents
    .map(
      (a) =>
        `${a.sessionId}:${a.focus?.path}:${a.focus?.offset}:${live.has(agentPages.get(a.sessionId)?.id ?? '')}`,
    )
    .join('|')
  useEffect(() => {
    let current = true
    for (const agent of agents) {
      const page = agentPages.get(agent.sessionId)
      const offset = agent.focus?.offset
      const frame = page && editorFrames.current.get(page.id)
      if (!page || offset === null || offset === undefined || !frame) continue
      void frame.locate(offset).then((box) => {
        if (current) setLocated((was) => ({ ...was, [agent.sessionId]: box }))
      })
    }
    return () => {
      current = false
    }
    // Located again when an agent's focus or its page's frame changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locateKey])

  const pointerAt = useCallback(
    (agent: CanvasAgent): { x: number; y: number; box: Box | null } | null => {
      const page = agentPages.get(agent.sessionId)
      if (!page) return null
      const box = agent.focus?.offset != null ? (located[agent.sessionId] ?? null) : null
      if (box) {
        const inPage = {
          x: page.x + box.x,
          y: page.y + box.y,
          width: box.width,
          height: box.height,
        }
        return {
          x: inPage.x + Math.min(inPage.width * 0.6, inPage.width - 4),
          y: inPage.y + inPage.height * 0.6,
          box: inPage,
        }
      }
      return { x: page.x + 28, y: page.y + 24, box: null }
    },
    [agentPages, located],
  )

  const writingPages = new Set([
    ...(agents
      .filter((a) => a.doing && a.doing !== 'read')
      .map((a) => agentPages.get(a.sessionId)?.id)
      .filter(Boolean) as string[]),
    ...(states?.held.keys() ?? []),
  ])
  // The Pages card marks every held or writing frame with its agent's colored mark badge.
  const writingMarks = states
    ? new Map([...states.held].map(([id, w]) => [id, w.badge]))
    : undefined
  const drawing = new Map<string, CanvasAgent>()
  for (const a of agents) {
    const p = agentPages.get(a.sessionId)
    if (a.doing === 'draw' && p) drawing.set(p.id, a)
  }
  return { agentPages, pointerAt, writingPages, writingMarks, drawing }
}
