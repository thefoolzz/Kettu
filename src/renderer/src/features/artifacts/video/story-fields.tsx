import { useMemo } from 'react'
import { availableDuration } from '@shared/video/timing'
import { editClip } from '@shared/video/edit'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { HugeiconsIcon } from '@hugeicons/react'
import { ImageAdd01Icon, Mic01Icon, FolderOpenIcon } from '@hugeicons/core-free-icons'
import { clipLocked, videoTime, type VideoClip } from '@shared/video'
import { Button } from '@renderer/components/ui/button'
import { Textarea } from '@renderer/components/ui/textarea'
import { useWorkspace } from './context'
import { NumberField, Tool } from './controls'
import { add, end, patch, shots } from '@shared/video/operations'

/** Keep the individual title and subtitle cues when a shot has more than one. */
export function StoryFields() {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, play, selected, media, apply, generate, select } = useWorkspace()
  const list = useMemo(() => shots(doc), [doc])
  const index = useStore(play.store, ({ frame }) =>
    list.findLastIndex((shot) => shot.start <= frame && frame < shot.end),
  )
  const row = list[index] ?? list.find((shot) => shot.first.shot === selected?.shot)
  if (!row) return null
  const { first, start, end: through } = row
  const asset = doc.assets.find((a) => a.id === first.asset)
  const length = asset?.frames
    ? availableDuration(first, asset.frames)
    : doc.fps * 86400 - first.start
  const locked = clipLocked(doc, first)
  const lockedShot = !!doc.lockedShots?.includes(first.shot!)
  const fields = (track: 'title' | 'subtitle') => {
    const linked = doc.clips
      .filter((c) => c.shot === first.shot && c.track === track)
      .sort((a, b) => a.start - b.start)
    const label = t(track === 'title' ? 'shotTitle' : 'shotCaptions')
    function edit(cue: VideoClip | undefined, text: string) {
      const next = cue
        ? patch(doc, cue.id, { text })
        : add(doc, track, start, {
            text,
            shot: first.shot,
            duration: through - start,
          })
      apply(next, undefined, (cue?.id ?? next.clips.at(-1)!.id) + ':text')
    }
    function focus(cue?: VideoClip) {
      if (!cue) return play.pause()
      select(cue, true)
      const at = Math.max(start, cue.start)
      const until = Math.min(through, end(cue))
      if (at < until && (play.frame() < at || play.frame() >= until)) play.seek(doc, at)
    }
    return (
      <div className="kv-cues">
        {(linked.length ? linked : [undefined]).map((cue, i) => (
          <label key={i}>
            <span>
              {label}
              {cue && linked.length > 1 && <small>{videoTime(cue.start, doc.fps)}</small>}
            </span>
            <Textarea
              rows={1}
              disabled={lockedShot || doc.locked.includes(track)}
              value={cue?.text ?? ''}
              maxLength={4000}
              onFocus={() => focus(cue)}
              onChange={(e) => edit(cue, e.target.value)}
            />
          </label>
        ))}
      </div>
    )
  }
  const update = (field: 'prompt' | 'narration', value: string) =>
    apply(patch(doc, first.id, { [field]: value }), undefined, first.id + ':' + field)
  return (
    <section className="kv-story-fields" key={first.shot}>
      <div className="kv-heading">
        <b className="truncate">
          {t('shotName', { n: list.indexOf(row) + 1 })} ·{' '}
          {first.scene?.title || first.prompt || asset?.name || t(first.scene?.kind ?? 'blank')}
        </b>
        <span className="flex-1" />
        <NumberField
          label={t('shotLength')}
          min={1 / doc.fps}
          max={length / doc.fps}
          step={0.1}
          disabled={locked || row.pieces > 1}
          value={Number(((row.end - row.start) / doc.fps).toFixed(3))}
          change={(n) => apply(editClip(doc, first, { duration: Math.round(n * doc.fps) }))}
        />
        <Button
          size="xs"
          variant="secondary"
          disabled={locked}
          onClick={() => {
            select(first, true)
            media()
          }}
        >
          <HugeiconsIcon icon={FolderOpenIcon} size={14} strokeWidth={1.9} />
          {t('swapVisual')}
        </Button>
      </div>
      <div className="kv-story-rows">
        {fields('title')}
        {fields('subtitle')}
        <div className="kv-cues">
          <label>
            <span>{t('prompt')}</span>
            <Textarea
              rows={1}
              maxLength={4000}
              value={first.prompt ?? ''}
              disabled={locked}
              placeholder={asset?.name}
              onFocus={() => select(first, true)}
              onChange={(e) => update('prompt', e.target.value)}
            />
          </label>
          <Tool
            label={t('image')}
            icon={ImageAdd01Icon}
            disabled={locked || !first.prompt?.trim()}
            action={() => generate(first, 'image')}
          />
        </div>
        <div className="kv-cues">
          <label>
            <span>{t('narration')}</span>
            <Textarea
              rows={1}
              maxLength={4000}
              value={first.narration ?? ''}
              disabled={locked}
              onFocus={() => select(first, true)}
              onChange={(e) => update('narration', e.target.value)}
            />
          </label>
          <Tool
            label={t('voice')}
            icon={Mic01Icon}
            disabled={lockedShot || doc.locked.includes('voice') || !first.narration?.trim()}
            action={() => generate(first, 'voice')}
          />
        </div>
      </div>
    </section>
  )
}
