import { useMemo, type CSSProperties } from 'react'
import { AbsoluteFill, useVideoConfig } from 'remotion'
import { textDefaults, VIDEO_PALETTE, type VideoClip } from '@shared/video'
import { clamp } from '@shared/video/timing'

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
function textRuns(text: string, highlight: string | undefined, letters: boolean) {
  const marks = new Set<number>()
  for (const term of (highlight ?? '')
    .split(/[,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean)) {
    let at = text.indexOf(term)
    while (at >= 0) {
      for (let i = at; i < at + term.length; i++) marks.add(i)
      at = text.indexOf(term, at + term.length)
    }
  }
  const segments = letters ? glyphs : words
  const parts: { text: string; highlight: boolean; order: number }[] = []
  let order = 0
  for (const { segment, index } of segments.segment(text)) {
    const visible = !!segment.trim()
    const last = parts.at(-1)
    if (!visible && last) last.text += segment
    else parts.push({ text: segment, highlight: marks.has(index), order: order++ })
  }
  return parts
}
function Copy({ clip, t }: { clip: VideoClip; t: number }) {
  const text = clip.text ?? ''
  const { highlight, reveal } = clip
  const accent = VIDEO_PALETTE[clip.accent ?? 'gold']
  const letters = reveal === 'type' || reveal === 'karaoke'
  const parts = useMemo(
    () => ((reveal && reveal !== 'none') || highlight ? textRuns(text, highlight, letters) : []),
    [text, highlight, letters, reveal],
  )
  if (!parts.length) return text
  if (reveal === 'count') {
    return text.replace(/-?\d+(?:\.\d+)?/, (n) => {
      const value = Number(n)
      return Number.isFinite(value)
        ? (value * (1 - (1 - t) ** 3)).toFixed(Math.min(6, n.split('.')[1]?.length ?? 0))
        : n
    })
  }
  const progress = t * parts.length
  const cursor = Math.min(parts.length - 1, Math.floor(progress))
  return parts.map(({ text, order, highlight }, i) => {
    const active = order === cursor
    const filled = reveal === 'karaoke' && order < cursor
    const current = active && (reveal === 'words' || reveal === 'punch' || reveal === 'karaoke')
    const style: CSSProperties = {
      color: highlight || filled || current ? accent : undefined,
      opacity: reveal === 'type' && order > cursor ? 0 : 1,
    }
    if (reveal === 'punch') {
      style.display = 'inline-block'
      style.transform = active
        ? `scale(${1 + Math.sin((progress - order) * Math.PI) * 0.25})`
        : undefined
    }
    return (
      <span key={i} style={style}>
        {text}
      </span>
    )
  })
}

export function TextLayer({
  clip,
  frame,
  style,
}: {
  clip: VideoClip
  frame: number
  style: CSSProperties
}) {
  const { width, height } = useVideoConfig()
  const size = clip.size ?? textDefaults(clip.track).size
  const subtitle = clip.track === 'subtitle'
  const color = VIDEO_PALETTE[clip.ink ?? 'light']
  const border = clip.ink === 'dark' ? VIDEO_PALETTE.light : VIDEO_PALETTE.dark
  const span = clip.motionWindow?.duration ?? clip.duration
  const elapsed = frame + (clip.motionWindow?.offset ?? 0)
  const length = clip.reveal === 'type' || clip.reveal === 'count' ? 0.76 : 1
  const progress = clamp(elapsed / Math.max(1, (span - 1) * length), 0, 1)
  const fontSize = useMemo(() => {
    if (!subtitle) return size
    const copy = [clip.text, clip.translation].filter(Boolean).join('\n')
    const maxHeight = height * 0.22
    const units = copy
      .split('\n')
      .map((line) => Array.from(line).reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.56 : 1), 0))
    let result = size
    while (result > 12) {
      const lines = units.reduce(
        (n, line) => n + Math.max(1, Math.ceil((line * result) / (width * 0.78))),
        0,
      )
      if (lines * 1.38 * result <= maxHeight) break
      result--
    }
    return result
  }, [clip.text, clip.translation, size, width, height, subtitle])
  return (
    <AbsoluteFill
      style={{ ...style, justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' }}
    >
      <div
        style={{
          width: '88%',
          textAlign: clip.align ?? 'center',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          textWrap: 'balance',
          color,
          fontWeight: subtitle ? 500 : 700,
          lineHeight: 1.35,
          fontSize,
          fontFamily:
            clip.face === 'serif' ? 'serif' : clip.face === 'mono' ? 'monospace' : 'system-ui',
          WebkitTextStroke: clip.stroke ? `${clip.stroke}px ${border}` : undefined,
          paintOrder: 'stroke fill',
          textShadow: '0 2px 8px ' + VIDEO_PALETTE.shade,
          fontVariantNumeric: clip.reveal === 'count' ? 'tabular-nums' : undefined,
        }}
      >
        <span
          data-video-layer={clip.id}
          style={{
            pointerEvents: 'auto',
            backgroundColor: (clip.background ?? subtitle) ? VIDEO_PALETTE.shade : undefined,
            borderRadius: '0.16em',
            padding: '0.1em 0.25em',
            boxDecorationBreak: 'clone',
            borderLeft: clip.badge
              ? `0.12em solid ${VIDEO_PALETTE[clip.accent ?? 'mint']}`
              : undefined,
          }}
        >
          <Copy clip={clip} t={progress} />
          {clip.translation && (
            <>
              <br />
              <span style={{ fontSize: '0.78em', fontWeight: 450 }}>{clip.translation}</span>
            </>
          )}
        </span>
      </div>
    </AbsoluteFill>
  )
}
