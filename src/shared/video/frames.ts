export const MAX_INSPECTION_FRAMES = 4
export const FRAME_TIMEOUT_MS = 45_000
export const MAX_FRAME_BASE64 = 1024 * 1024

export interface VideoFrameRequest {
  id: string
  version: number
  ownerAccountId: string | null
  frames: number[]
}
export type VideoFrameResult =
  { images: string[] } | { error: 'failed' | 'browser' | 'busy' | 'cancelled' | 'timeout' }

export function validFrames(frames: unknown, length: number): frames is number[] {
  return (
    Array.isArray(frames) &&
    frames.length > 0 &&
    frames.length <= MAX_INSPECTION_FRAMES &&
    frames.every((f) => Number.isSafeInteger(f) && f >= 0 && f < length) &&
    new Set(frames).size === frames.length
  )
}
export function validImages(images: unknown, count: number): images is string[] {
  return (
    Array.isArray(images) &&
    images.length === count &&
    images.every(
      (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_FRAME_BASE64,
    )
  )
}
