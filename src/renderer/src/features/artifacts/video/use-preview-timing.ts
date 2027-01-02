import { useEffect, useState } from 'react'
import { useReducedMotionConfig } from 'motion/react'
import { VIDEO_FPS, type VideoProject } from '@shared/video'
import { nextLoopFrame } from '@renderer/lib/beat'
import { readJson, removeKey, writeJson } from '@renderer/lib/storage'

type FrameRate = VideoProject['fps']

export function usePreviewRate(id: string, projectFps: FrameRate) {
  const preference = 'kettu.video.previewFps.' + id
  const [preferred, setPreferred] = useState(() => {
    const saved = readJson<unknown>(preference, null)
    return VIDEO_FPS.find((value) => value === saved)
  })
  const fps = preferred && preferred % projectFps === 0 ? preferred : projectFps
  function changeFps(value: FrameRate) {
    if (value === projectFps) removeKey(preference)
    else writeJson(preference, value)
    setPreferred(value === projectFps ? undefined : value)
  }
  return { fps, changeFps }
}

/** Sample the display clock directly, independent of the project's editing frame rate. */
export function useSampleTime(active: boolean) {
  const [time, setTime] = useState(0)
  const reduced = useReducedMotionConfig()
  const playing = active && !reduced
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    let cancel = nextLoopFrame(tick)
    function tick(now: number) {
      setTime(Math.max(0, now - start) / 1000)
      cancel = nextLoopFrame(tick)
    }
    return () => cancel()
  }, [playing])
  return playing ? time : null
}
