import { createStore, useStore } from 'zustand'
import type { PlayerRef } from '@remotion/player'
import type { VideoProject, VideoTrack } from '@shared/video'
import { defaultAt } from '@shared/video/operations'
import type { FilmSettings, SlotInput, TemplateOperation } from '@shared/video/template-input'

export interface TemplateDraft {
  instance: string
  clip?: string
  operation: TemplateOperation
  overrides?: SlotInput[]
  settings: FilmSettings
  slot: number
}

interface TimelineView {
  zoom: number
  snap: boolean
  magnetic: boolean
  allTracks: boolean
  heights: Partial<Record<VideoTrack, number>>
  left: number
  top: number
  selection?: { anchor: string; ids: Set<string> }
  template?: { version: number; draft: TemplateDraft }
}

/** A project keeps its working view while the storyboard or the chat preview is open. */
export function createTimelineView() {
  return createStore<TimelineView>(() => ({
    zoom: 1,
    snap: true,
    magnetic: true,
    allTracks: false,
    heights: {},
    left: 0,
    top: 0,
  }))
}

export function transport(start: number, rewindTo?: number) {
  const store = createStore<{ frame: number; playing: boolean; muted: boolean }>(() => ({
    frame: start,
    playing: false,
    muted: false,
  }))
  let player: PlayerRef | null = null
  // Only the moving cursor needs subframes. Edits and timecodes stay on project frames.
  const cursor = createStore(() => start)
  let multiplier = 1
  const frame = () => store.getState().frame
  function tick(e: { detail: { frame: number } }) {
    const position = e.detail.frame / multiplier
    const next = Math.floor(position)
    cursor.setState(store.getState().playing ? position : next)
    if (next !== frame()) store.setState({ frame: next })
  }
  const play = () => {
    // The opening still is a real composition frame. Only the first play rewinds it.
    if (rewindTo !== undefined) {
      const at = rewindTo
      rewindTo = undefined
      player?.seekTo(at * multiplier)
    }
    store.setState({ playing: true })
  }
  const pause = () => {
    cursor.setState(frame())
    store.setState({ playing: false })
  }
  const mute = (event: { detail: { isMuted: boolean } }) =>
    store.setState({ muted: event.detail.isMuted })
  const ref = (next: PlayerRef | null, scale = 1) => {
    multiplier = scale
    player?.removeEventListener('frameupdate', tick)
    player?.removeEventListener('play', play)
    player?.removeEventListener('pause', pause)
    player?.removeEventListener('mutechange', mute)
    player = next
    if (!next) {
      pause()
      return
    }
    next.addEventListener('frameupdate', tick)
    next.addEventListener('play', play)
    next.addEventListener('pause', pause)
    next.addEventListener('mutechange', mute)
    if (store.getState().muted) next.mute()
  }
  return {
    store,
    cursor,
    frame,
    rewind: () => rewindTo,
    attach: ref,
    toggle: () => player?.toggle(),
    toggleMute: () => (player?.isMuted() ? player.unmute() : player?.mute()),
    pause: () => player?.pause(),
    showPoster: (at: number, rewind: number) => {
      player?.pause()
      rewindTo = rewind
      player?.seekTo(at * multiplier)
      cursor.setState(at)
      store.setState({ frame: at })
    },
    seek: (doc: VideoProject, at: number) => {
      rewindTo = undefined
      const target = defaultAt(doc, at)
      player?.seekTo(target * multiplier)
      cursor.setState(target)
      store.setState({ frame: target })
    },
  }
}
export type Transport = ReturnType<typeof transport>
export const useFrame = (play: Transport) => useStore(play.store, (s) => s.frame)
