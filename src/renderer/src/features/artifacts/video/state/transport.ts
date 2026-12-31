import { createStore, useStore } from 'zustand'
import type { PlayerRef } from '@remotion/player'
import type { VideoProject, VideoTrack } from '@shared/video'
import { defaultAt } from '@shared/video/operations'

/** A project keeps its working view while the storyboard or the chat preview is open. */
export function createTimelineView() {
  return createStore(() => ({
    zoom: 1,
    snap: true,
    magnetic: true,
    allTracks: false,
    heights: {} as Partial<Record<VideoTrack, number>>,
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
  const frame = () => store.getState().frame
  function tick(e: { detail: { frame: number } }) {
    store.setState({ frame: e.detail.frame })
  }
  const play = () => {
    // The opening still is a real composition frame. Only the first play rewinds it.
    if (rewindTo !== undefined) {
      const at = rewindTo
      rewindTo = undefined
      player?.seekTo(at)
    }
    store.setState({ playing: true })
  }
  const pause = () => store.setState({ playing: false })
  const mute = (event: { detail: { isMuted: boolean } }) =>
    store.setState({ muted: event.detail.isMuted })
  const ref = (next: PlayerRef | null) => {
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
    frame,
    rewind: () => rewindTo,
    attach: ref,
    toggle: () => player?.toggle(),
    toggleMute: () => (player?.isMuted() ? player.unmute() : player?.mute()),
    pause: () => player?.pause(),
    showPoster: (at: number, rewind: number) => {
      player?.pause()
      rewindTo = rewind
      player?.seekTo(at)
      store.setState({ frame: at })
    },
    seek: (doc: VideoProject, at: number) => {
      rewindTo = undefined
      const target = defaultAt(doc, at)
      player?.seekTo(target)
      store.setState({ frame: target })
    },
  }
}
export type Transport = ReturnType<typeof transport>
export const useFrame = (play: Transport) => useStore(play.store, (s) => s.frame)
