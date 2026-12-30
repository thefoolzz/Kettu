import { useLayoutEffect, useRef } from 'react'
import {
  PRESENT_KEYS,
  RUNTIME_VERSION,
  type DriveMessage,
  type PresentKey,
} from '@shared/artifact-runtime/page-messages'

/** An outgoing sheet may still be visible. Only the focused frame drives this player. */
export function PlayerFrame({
  title,
  src,
  onKey,
}: {
  title: string
  src: string
  onKey: (key: PresentKey, shift?: boolean) => void
}) {
  const port = useRef<MessagePort | null>(null)
  useLayoutEffect(() => () => port.current?.close(), [])
  function connect(frame: HTMLIFrameElement) {
    port.current?.close()
    const { port1, port2 } = new MessageChannel()
    port.current = port1
    port1.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (document.activeElement !== frame || !data || typeof data !== 'object' || !('key' in data))
        return
      const key = PRESENT_KEYS.find((k) => k === data.key)
      if (key) onKey(key, 'shift' in data && data.shift === true)
    }
    const message: DriveMessage = { v: RUNTIME_VERSION, kind: 'select-present-keys' }
    // The custom artifact scheme can have an opaque origin. The port only accepts player keys.
    frame.contentWindow?.postMessage(message, '*', [port2])
  }
  return (
    <iframe
      title={title}
      sandbox="allow-scripts allow-same-origin"
      src={src}
      onLoad={(e) => connect(e.currentTarget)}
    />
  )
}
