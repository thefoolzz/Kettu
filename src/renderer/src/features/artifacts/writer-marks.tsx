import type { ReactNode } from 'react'
import type { CanvasDoc } from '@shared/canvas-doc'
import type { CommentThread } from '@shared/artifact-comments'
import { AgentMark } from '@renderer/components/agents/agent-mark'
import type { CanvasStates } from './canvas-editor'
import { WriterBadge } from './row-marks'
import type { Writer } from './use-present-agents'
import { writerCanvasFrameIds } from './viewer-follow'

export function documentWriterMarks(writers: readonly Writer[], latest: boolean) {
  const map = new Map<string, ReactNode>()
  if (!latest) return map
  for (const w of writers) {
    const badge = <WriterBadge agentId={w.agentId} hostId={w.hostId} name={w.name} />
    if (w.writing?.place?.kind === 'section') map.set(w.writing.place.slug, badge)
    for (const piece of w.pieces ?? []) {
      if (piece.kind === 'section' && piece.slug && !map.has(piece.slug)) {
        map.set(piece.slug, badge)
      }
    }
  }
  return map
}

export function fileWriterMarks(writers: readonly Writer[], latest: boolean) {
  const fileWriterBadges = new Map<string, ReactNode>()
  if (latest) {
    for (const w of writers) {
      if (w.writing?.place?.kind === 'file' && !fileWriterBadges.has(w.writing.place.path)) {
        fileWriterBadges.set(
          w.writing.place.path,
          <WriterBadge agentId={w.agentId} hostId={w.hostId} name={w.name} />,
        )
      }
    }
  }
  return fileWriterBadges
}

export function canvasWriterMarks(
  writers: readonly Writer[],
  latest: boolean,
  doc: CanvasDoc | null,
  threads: readonly CommentThread[] | null,
): Pick<CanvasStates, 'held' | 'writing'> {
  const held = new Map<
    string,
    {
      sessionId: string
      name: string
      mark: ReactNode
      badge: ReactNode
      live: boolean
    }
  >()
  if (latest) {
    for (const w of writers) {
      const mark = <AgentMark agent={w.agentId} size={13} hostId={w.hostId} mono dot={null} />
      const badge = <WriterBadge agentId={w.agentId} hostId={w.hostId} name={w.name} />
      const { ids, liveId } = writerCanvasFrameIds(w, doc, threads)
      for (const fid of ids) {
        if (!held.has(fid) || fid === liveId) {
          held.set(fid, {
            sessionId: w.sessionId,
            name: w.name,
            mark,
            badge,
            live: fid === liveId || Boolean(w.activeThreadId),
          })
        }
      }
    }
  }
  const liveWriter = writers.find((w) => w.writing?.live && w.writing.place?.kind === 'frame')
  return {
    held,
    writing:
      latest && liveWriter && liveWriter.writing?.place?.kind === 'frame'
        ? { frame: liveWriter.writing.place.id, session: liveWriter.sessionId }
        : null,
  }
}
