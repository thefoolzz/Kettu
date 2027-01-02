import { useEffect, useState, type CSSProperties, type RefObject } from 'react'
import type { CanvasPage } from '@shared/canvas-doc'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { ViewerSlot } from '@renderer/features/artifacts/viewer-shell'
import { errorMessage } from '@renderer/lib/host'
import type { PictureMode, ViewerRequest } from '@renderer/stores/viewer'
import type { Drawing } from './pixels'
import { readItem } from './picture-actions'
import PictureEditor from './picture-editor'

// A frame may be resized, or contain a letterboxed image. Keep marks in original pixel coordinates.
function ImageLayer({
  request,
  item,
  page,
  onLayer,
  onImage,
}: {
  request: ViewerRequest
  item: ViewerItem
  page: CanvasPage
  onImage: (image: HTMLImageElement | null) => void
  onLayer: (node: HTMLDivElement | null) => void
}) {
  const [image, setImage] = useState<{ src: string; width: number; height: number } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    let src: string | undefined
    void readItem(request, item)
      .then(async (file) => {
        if (!alive) return
        const img = new Image()
        src = URL.createObjectURL(file)
        img.src = src
        await img.decode()
        if (alive) {
          setImage({ src, width: img.naturalWidth, height: img.naturalHeight })
          onImage(img)
        }
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
    return () => {
      alive = false
      onImage(null)
      if (src) URL.revokeObjectURL(src)
    }
  }, [request, item, onImage])
  if (error)
    return (
      <ViewerSlot slot="pill">
        <span role="alert" className="avs-pill__in text-danger">
          {error}
        </span>
      </ViewerSlot>
    )
  if (!image)
    return (
      <Skeleton
        className="absolute"
        style={{ left: page.x, top: page.y, width: page.width, height: page.height }}
      />
    )
  const { width, height, src } = image
  const scale = Math.min(page.width / width, page.height / height)
  return (
    <div
      ref={onLayer}
      data-item={item.key}
      className="pointer-events-none absolute origin-top-left overflow-hidden bg-canvas"
      style={
        {
          left: page.x + (page.width - width * scale) / 2,
          top: page.y + (page.height - height * scale) / 2,
          width,
          height,
          transform: `scale(${scale})`,
          '--picture-unscale': 1 / scale,
        } as CSSProperties
      }
    >
      <img src={src} alt="" draggable={false} className="size-full" />
    </div>
  )
}

export default function BoardEditor({
  request,
  pages,
  index,
  onStep,
  onDrawings,
  onAppend,
  mode,
  setMode,
  stage,
  beside,
  spaceHeld,
}: {
  request: ViewerRequest
  pages: readonly CanvasPage[]
  index: number
  onStep: (index: number) => void
  onDrawings: (drawings: Map<string, Drawing>) => void
  onAppend: (png: ArrayBuffer, name: string, select: boolean) => Promise<void>
  mode: PictureMode | null
  setMode: (mode: PictureMode | null) => void
  stage: RefObject<HTMLDivElement | null>
  beside: boolean
  spaceHeld: boolean
}) {
  const [items, setItems] = useState(() => request.items?.slice() ?? [request.item])
  const [original, setOriginal] = useState<HTMLImageElement | null>(null)
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null)
  const item = items[index]!
  const page = pages.find((p) => p.id === item.key)
  if (!page || item.source.kind !== 'picture') return null
  return (
    <>
      {mode && (
        <ImageLayer
          key={item.key + item.source.hash}
          request={request}
          page={page}
          item={item}
          onLayer={setOverlay}
          onImage={setOriginal}
        />
      )}
      <ViewerSlot slot="dock">
        <PictureEditor
          request={request}
          mode={mode}
          item={item}
          items={items}
          overlay={overlay?.dataset.item === item.key ? overlay : null}
          board={{ original, setMode, stage, beside, spaceHeld, onDrawings, onAppend }}
          onStep={onStep}
          onSaved={(updated) =>
            setItems((old) => old.map((i) => (i.key === updated.key ? updated : i)))
          }
        />
      </ViewerSlot>
    </>
  )
}
