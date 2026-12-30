import { useLayoutEffect, useRef, useState } from 'react'
import type { PresentationPage } from '@shared/artifact-presentation'

/** A grid only mounts the visible previews, at the same aspect ratio as playback. */
export function Preview({
  src,
  sheet,
}: {
  src: string
  sheet: PresentationPage['sheets'][number]
}) {
  const root = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useLayoutEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting))
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <span ref={root} inert className="block size-full">
      {visible && (
        <iframe
          title={sheet.name}
          sandbox="allow-scripts allow-same-origin"
          src={src}
          style={{
            width: sheet.width,
            height: sheet.height,
            transformOrigin: 'top left',
            transform: `scale(${Math.min(360 / sheet.width, 160 / sheet.height)})`,
          }}
        />
      )}
    </span>
  )
}
