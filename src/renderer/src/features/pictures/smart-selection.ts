import { useEffect, useEffectEvent, useRef } from 'react'
import type { Point, Stroke, Operation } from './pixels'
import Picker from './selection-worker?worker'
import { toast } from '@renderer/components/ui/toast'
import { i18n } from '@renderer/lib/i18n'

export function useSmartSelection(
  src: string | undefined,
  width: number,
  height: number,
  tolerance: number,
  subject: boolean,
  draw: (stroke?: Stroke, op?: Operation) => void,
) {
  const paint = useEffectEvent(draw)
  const pick = useRef<(point?: Point, op?: Operation) => void>(() => {})
  useEffect(() => {
    if (!src) return
    const worker = new Picker()
    let active = true,
      id = 0,
      ready = false,
      inFlight = false
    let current: { point: Point; op?: Operation; id: number } | undefined
    const flush = () => {
      if (!ready || !current || inFlight) return
      inFlight = true
      worker.postMessage({ ...current, tolerance, subject })
    }
    const fail = () => {
      if (active) toast(i18n.t('session:media.pictureUnread'))
    }
    worker.onerror = fail
    worker.onmessage = ({
      data,
    }: MessageEvent<{ mask: ImageData | null; points: Point[]; id: number }>) => {
      inFlight = false
      if (!active || current?.id !== data.id) {
        flush()
        return
      }
      if (!data.mask) {
        if (current.op) toast(i18n.t('artifacts:studio.noObject'))
        current = undefined
        paint()
        return
      }
      const points = data.points.map((p) => ({ x: p.x * width, y: p.y * height }))
      // The committed selection must survive termination of the hover worker.
      const mask = new OffscreenCanvas(data.mask.width, data.mask.height)
      mask.getContext('2d')!.putImageData(data.mask, 0, 0)
      paint({ shape: 'smart', points, mask, width: 1, color: '' }, current.op)
      current = undefined
    }
    pick.current = (point, op) => {
      if (current?.op) return
      current = point ? { point, op, id: ++id } : undefined
      if (!point) paint()
      flush()
    }
    const image = new Image()
    image.src = src
    const scale = Math.min(1, 1600 / Math.max(width, height))
    void image
      .decode()
      .then(() =>
        createImageBitmap(image, {
          resizeWidth: Math.max(1, Math.round(width * scale)),
          resizeHeight: Math.max(1, Math.round(height * scale)),
        }),
      )
      .then((bitmap) => {
        if (!active) return bitmap.close()
        worker.postMessage(bitmap, [bitmap])
        ready = true
        flush()
      })
      .catch(fail)
    return () => {
      active = false
      pick.current = () => {}
      worker.terminate()
      paint()
    }
  }, [src, width, height, tolerance, subject])
  return pick
}
