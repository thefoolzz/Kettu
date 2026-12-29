import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { toast } from '@renderer/components/ui/toast'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { ViewerSlot } from '../artifacts/viewer-shell'
import { useDockWidth } from '../artifacts/viewer-shell-context'
import { errorMessage } from '@renderer/lib/host'
import type { ViewerItem } from '../session/media/viewer-items'
import { PicturePanel, PictureRow } from './picture-controls'
import { readItem } from './picture-actions'

async function sample(file: File) {
  const bitmap = await createImageBitmap(file, {
    resizeWidth: 64,
    resizeHeight: 64,
    resizeQuality: 'high',
  })
  const ctx = new OffscreenCanvas(64, 64).getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = ctx.getImageData(0, 0, 64, 64)
  const buckets = new Map<number, number[]>()
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 128) continue
    const r = data[i]!,
      g = data[i + 1]!,
      b = data[i + 2]!
    const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
    const bin = buckets.get(key) ?? [0, 0, 0, 0]
    buckets.set(key, [bin[0]! + r, bin[1]! + g, bin[2]! + b, bin[3]! + 1])
  }
  const colors: number[][] = []
  for (const bin of [...buckets.values()].sort((a, b) => b[3]! - a[3]!)) {
    const rgb = bin.slice(0, 3).map((c) => Math.round(c / bin[3]!))
    if (colors.every((color) => rgb.some((v, i) => Math.abs(v - color[i]!) > 38))) colors.push(rgb)
    if (colors.length === 6) break
  }
  return colors.map((color) => '#' + color.map((c) => c.toString(16).padStart(2, '0')).join(''))
}

async function convert(file: File, format: string) {
  if (format === 'png') return file
  const bitmap = await createImageBitmap(file)
  const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', {
    alpha: format !== 'jpeg',
  })!
  if (format === 'jpeg') {
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, bitmap.width, bitmap.height)
  }
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return ctx.canvas.convertToBlob({ type: 'image/' + format, quality: 0.95 })
}
export default function PictureOutput({
  palette,
  sessionId,
  items,
  apply,
  close,
}: {
  palette: boolean
  sessionId: string | null
  items: ViewerItem[]
  apply: (value: string) => Promise<boolean>
  close: () => void
}) {
  const { t } = useTranslation('artifacts')
  const room = useDockWidth()
  const [targets] = useState(items)
  const [format, setFormat] = useState('png')
  const [name, setName] = useState('')
  const [left, setLeft] = useState(targets)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [colors, setColors] = useState<string[]>()
  const [locked, setLocked] = useState<string[]>([])
  useEffect(() => {
    if (!palette) return
    let alive = true
    void readItem({ sessionId, projectPath: null }, targets[0]!)
      .then(sample)
      .then((values) => {
        if (!alive) return
        setColors(values)
        setLocked(values)
        if (!values.length) setError(t('pictures.pickAgain'))
      })
      .catch((e) => {
        if (alive) setError(errorMessage(e))
      })
    return () => {
      alive = false
    }
  }, [palette, sessionId, targets, t])
  async function save() {
    setBusy(true)
    setError('')
    try {
      if (palette) {
        if (await apply(t('studio.paletteHint') + ' ' + locked.join(', '))) close()
        return
      }
      const retry: ViewerItem[] = []
      for (const [i, item] of left.entries()) {
        try {
          const file = await readItem({ sessionId, projectPath: null }, item)
          const blob = await convert(file, format)
          const base = name.trim()
            ? name.trim() + '-' + String(targets.indexOf(item) + 1).padStart(2, '0')
            : file.name.replace(/\.(png|jpe?g|webp)$/i, '')
          const saved = await window.kettu.media.saveAs({
            name: base.replace(/[\\/:*?"<>|]/g, '-') + '.' + format,
            mimeType: blob.type,
            bytes: new Uint8Array(await blob.arrayBuffer()),
          })
          if (!saved) {
            retry.push(...left.slice(i))
            break
          }
        } catch (e) {
          retry.push(item)
          setError(errorMessage(e))
        }
      }
      if (retry.length) setLeft(retry)
      else {
        toast(t('studio.exported', { count: targets.length }))
        close()
      }
    } finally {
      setBusy(false)
    }
  }
  const label = t(palette ? 'studio.pickPalette' : 'studio.export')
  return (
    <ViewerSlot slot="dock">
      <PicturePanel room={room} label={label}>
        <PictureRow>
          <span className="px-1 text-ui font-medium">{label}</span>
          <span className="text-meta text-secondary">
            {t('pictures.count', { count: targets.length })}
          </span>
        </PictureRow>
        {palette ? (
          <PictureRow>
            {!colors && !error ? (
              <Skeleton className="h-8 w-full" />
            ) : (
              colors?.map((color) => (
                <Button
                  key={color}
                  size="sm"
                  variant={locked.includes(color) ? 'secondary' : 'quiet'}
                  aria-pressed={locked.includes(color)}
                  onClick={() =>
                    setLocked((old) =>
                      old.includes(color) ? old.filter((c) => c !== color) : [...old, color],
                    )
                  }
                >
                  <span
                    className="size-4 rounded-sm border border-border"
                    style={{ background: color }}
                  />
                  {color}
                </Button>
              ))
            )}
          </PictureRow>
        ) : (
          <>
            <PictureRow>
              <Input
                aria-label={t('studio.name')}
                placeholder={t('studio.name')}
                value={name}
                onChange={(e) => setName(e.currentTarget.value)}
                maxLength={64}
                className="min-w-24 flex-1"
                disabled={busy}
              />
              {['png', 'jpeg', 'webp'].map((f) => (
                <Button
                  key={f}
                  size="xs"
                  disabled={busy}
                  variant={format === f ? 'secondary' : 'quiet'}
                  onClick={() => setFormat(f)}
                >
                  {f.toUpperCase()}
                </Button>
              ))}
            </PictureRow>
            <span className="text-meta text-secondary">{t('studio.exportHint')}</span>
          </>
        )}
        {error && (
          <span role="alert" className="text-meta text-danger">
            {error}
          </span>
        )}
        <PictureRow className="picture-panel__footer justify-end">
          <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t('pictures.cancel')}
          </Button>
          <Button
            size="sm"
            disabled={busy || (palette && !locked.length)}
            onClick={() => void save()}
          >
            {palette
              ? t('pictures.toChat')
              : left.length < targets.length || error
                ? t('studio.exportFailed', { count: left.length })
                : label}
          </Button>
        </PictureRow>
      </PicturePanel>
    </ViewerSlot>
  )
}
