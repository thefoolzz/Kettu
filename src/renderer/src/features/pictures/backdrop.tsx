import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { DISK_FILE_BYTES } from '@shared/artifact-files'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { PictureRange, PictureRow } from './picture-controls'
import { cn } from '@renderer/lib/utils'
import { checkSize, type Point } from './pixels'
import BackdropWorker from './backdrop-worker?worker'
import type { BackdropJob } from './backdrop-worker'

interface Pick {
  sample: Point
  tolerance: number
}

export function Backdrop({
  image,
  overlay,
  disabled,
  panning,
  preview,
  reviewing,
}: {
  image: HTMLImageElement
  overlay: HTMLDivElement
  disabled: boolean
  panning: boolean
  reviewing: boolean
  preview: (load: () => Promise<ArrayBuffer>, label: string) => void
}) {
  const { t } = useTranslation('artifacts')
  const [pick, setPick] = useState<Pick | null>(null)
  const [result, setResult] = useState<{ pick: Pick; blob: Blob; url: string } | null>(null)
  const [error, setError] = useState('')
  const pending = !!pick && pick !== result?.pick && !error
  useEffect(() => {
    if (!pick) return
    let alive = true
    let url: string | undefined
    let worker: Worker | undefined
    const fail = () => {
      if (alive) setError(t('media.pictureUnread', { ns: 'session' }))
      worker?.terminate()
    }
    async function render() {
      checkSize(image.naturalWidth, image.naturalHeight)
      worker = new BackdropWorker()
      worker.onerror = fail
      worker.onmessage = ({ data }: MessageEvent<Blob | 'empty' | 'error'>) => {
        worker?.terminate()
        if (!alive) return
        if (data === 'error') return fail()
        if (data === 'empty') return setError(t('pictures.pickAgain'))
        if (data.size > DISK_FILE_BYTES) return setError(t('pictures.tooBig'))
        url = URL.createObjectURL(data)
        setResult({ pick: pick!, blob: data, url })
      }
      const bitmap = await createImageBitmap(image)
      if (!alive) return bitmap.close()
      worker.postMessage({ ...pick!, image: bitmap } satisfies BackdropJob, [bitmap])
    }
    const timer = setTimeout(() => void render().catch(fail), 100)
    return () => {
      alive = false
      clearTimeout(timer)
      worker?.terminate()
      if (url) URL.revokeObjectURL(url)
    }
  }, [image, pick, t])
  const update = (next: Pick | null) => {
    setError('')
    setPick(next)
  }
  const hint = t('pictures.pickBackground')
  return (
    <>
      {!reviewing &&
        createPortal(
          <button
            type="button"
            title={hint}
            aria-label={hint}
            disabled={disabled}
            className={cn(
              'absolute inset-0 size-full cursor-crosshair focus-ring',
              !panning && 'pointer-events-auto',
            )}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              const sample = e.detail
                ? {
                    x: Math.max(0, (e.clientX - box.left) / box.width),
                    y: Math.max(0, (e.clientY - box.top) / box.height),
                  }
                : { x: 0, y: 0 }
              update({ sample, tolerance: pick?.tolerance ?? 12 })
            }}
          >
            {pick && result && !error && (
              <span className="pointer-events-none absolute inset-0 bg-card">
                <img src={result.url} draggable={false} alt="" className="size-full checkerboard" />
              </span>
            )}
          </button>,
          overlay,
        )}
      {!pick ? (
        <span className="px-2 text-meta text-muted-foreground">{hint}</span>
      ) : (
        <>
          <PictureRow className="px-1">
            <PictureRange
              label={t('pictures.tolerance')}
              min={0}
              max={60}
              value={pick.tolerance}
              disabled={disabled}
              onChange={(tolerance) => update({ ...pick, tolerance })}
            />
          </PictureRow>
          <PictureRow className="picture-panel__footer justify-between">
            <Button size="sm" variant="ghost" disabled={disabled} onClick={() => update(null)}>
              {t('pictures.resetPick')}
            </Button>
            <Button
              size="sm"
              disabled={disabled || pending || !result || !!error}
              onClick={() => {
                if (result) preview(() => result.blob.arrayBuffer(), t('pictures.keyOut'))
              }}
            >
              {t('pictures.preview')}
            </Button>
          </PictureRow>
          {pending && <Skeleton className="h-1 w-full" />}
          {error && (
            <span role="alert" className="px-1 text-meta text-danger">
              {error}
            </span>
          )}
        </>
      )}
    </>
  )
}
