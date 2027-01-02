import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { videoLabels } from '@shared/video/resource-labels'
import { MagicWand01Icon } from '@hugeicons/core-free-icons'
import { clipLocked, isText, VIDEO_INKS, VIDEO_PALETTE, type VideoClip } from '@shared/video'
import { REVEALS } from '@shared/video/visual-catalog'
import { addText } from '@shared/video/operations'
import { applyCaptions, toSrt } from '@shared/video/captions'
import { TEXT_PRESETS, presetFields, type TextPreset } from '@shared/video/presets'
import { toast } from '@renderer/components/ui/toast'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { Textarea } from '@renderer/components/ui/textarea'
import { Switch } from '@renderer/components/ui/switch'
import { GlideList } from '@renderer/components/glide-list'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { downloadText } from '@renderer/features/session/markdown/download'
import { Choice, Field, Tool } from './controls'
import { RecognizeSpeech } from './recognize-speech'
import { useWorkspace } from './context'
import { useResources, type ResourceFilter } from './state/resources'
import { Favorite, ResourceHeader } from './resource-controls'
import './resources.css'

export function TextFields({ clip }: { clip: VideoClip }) {
  const { doc, change, apply } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  function copy() {
    const { size, face, stroke, ink, accent, reveal, background, align, badge } = clip
    const fields = { size, face, stroke, ink, accent, reveal, background, align, badge }
    const clips = doc.clips.map((c) =>
      c.track === 'subtitle' && c !== clip && !clipLocked(doc, c) ? { ...c, ...fields } : c,
    )
    apply({ ...doc, clips })
  }
  return (
    <>
      <Textarea
        value={clip.translation ?? ''}
        rows={2}
        maxLength={4000}
        aria-label={t('translation')}
        placeholder={t('translation')}
        onChange={(e) => change({ translation: e.target.value }, 'translation')}
      />
      <Field label={t('reveal')}>
        <Choice
          value={clip.reveal ?? 'none'}
          label={t('reveal')}
          items={REVEALS}
          display={(v) => t(`reveals.${v}`)}
          onChange={(reveal) => change({ reveal })}
        />
      </Field>
      <Field label={t('highlight')}>
        <Input
          className="min-w-0"
          maxLength={160}
          aria-label={t('highlight')}
          value={clip.highlight ?? ''}
          placeholder={t('keywordHint')}
          onChange={(e) => change({ highlight: e.target.value }, 'highlight')}
        />
      </Field>
      <Field label={t('accent')}>
        <Choice
          items={VIDEO_INKS}
          value={clip.accent ?? 'gold'}
          label={t('accent')}
          display={(v) => t(v)}
          onChange={(accent) => change({ accent })}
        />
      </Field>
      <Field label={t('badge')}>
        <Switch
          size="sm"
          aria-label={t('badge')}
          checked={!!clip.badge}
          onCheckedChange={(badge) => change({ badge })}
        />
      </Field>
      {clip.track === 'subtitle' &&
        doc.clips.some(
          (c) => c.track === 'subtitle' && c.id !== clip.id && !clipLocked(doc, c),
        ) && (
          <Button variant="outline" size="xs" onClick={copy}>
            {t('captionAll')}
          </Button>
        )}
    </>
  )
}

type Track = 'title' | 'subtitle'
export function TextPanel({ close, importSrt }: { close: () => void; importSrt: () => void }) {
  const { t, i18n } = useTranslation('artifacts', { keyPrefix: 'video' })
  const resourceNames = videoLabels(i18n.language)
  const { doc, selected, play, apply, inspectVisual, referenceTemplate } = useWorkspace()
  const resources = useResources('text')
  const [query, search] = useState('')
  const [filter, pick] = useState<ResourceFilter>('all')
  const selectedTrack =
    selected?.track === 'subtitle' || selected?.track === 'title' ? selected.track : undefined
  const [track, choose] = useState<Track>(selectedTrack ?? 'title')
  const targetKey = selectedTrack ? selectedTrack + ':' + selected?.id : undefined
  const [focused, focus] = useState(targetKey)
  if (focused !== targetKey) {
    focus(targetKey)
    if (selectedTrack) choose(selectedTrack)
  }
  const locked = doc.locked.includes(track)
  const target =
    selected && isText(selected.track) && selected.track === track ? selected : undefined
  const list = resources
    .filter(
      TEXT_PRESETS.map((id) => ({ id })),
      filter,
    )
    .filter(({ id }) =>
      (resourceNames.presetNames[id] + ' ' + id).toLowerCase().includes(query.trim().toLowerCase()),
    )
  const srt = toSrt(doc)
  const disabled = doc.locked.includes('subtitle')
  function add(preset?: TextPreset) {
    const existing = preset ? target : undefined
    const text = preset === 'statistic' ? '100%' : t(`tracks.${track}`)
    const next = existing ? doc : addText(doc, track, play.frame(), text)
    const clip = existing ?? next.clips.at(-1)!
    const fields = preset && presetFields(clip, preset)
    const clips = fields
      ? next.clips.map((c) => (c === clip ? { ...clip, ...fields } : c))
      : next.clips
    if (!apply({ ...next, clips }, clip.id)) return
    play.showPoster(clip.start + Math.floor(clip.duration * 0.6), clip.start)
    inspectVisual(clip.id, 'content')
    if (preset) resources.remember(preset)
  }
  function generate() {
    const next = applyCaptions(doc, { op: 'captions' })
    if (typeof next === 'string') {
      toast(t(doc.clips.some((c) => c.narration) ? 'captionSame' : 'captionNeeds'))
      return
    }
    const cue = next.clips.find((c) => c.track === 'subtitle' && !doc.clips.includes(c))
    if (apply(next, cue?.id) && cue) inspectVisual(cue.id, 'content')
  }
  return (
    <aside className="kv-media kv-resources">
      <ResourceHeader title={t('titlesLibrary')} {...{ close, query, search, filter, pick }} />
      <div className="kv-heading my-2">
        <SegmentedControl<Track>
          aria-label={t('titlesLibrary')}
          size="small"
          value={track}
          onChange={choose}
          segments={[
            { value: 'title', label: t('tracks.title') },
            { value: 'subtitle', label: t('tracks.subtitle') },
          ]}
        />
        <Button size="xs" variant="outline" disabled={locked} onClick={() => add()}>
          {t(track === 'title' ? 'addTitle' : 'addSubtitle')}
        </Button>
      </div>
      <div className="kv-media-scroll">
        {list.length ? (
          <GlideList rows=".kv-cut-tile" className="kv-media-grid">
            {list.map(({ id }) => {
              const label = resourceNames.presetNames[id]
              const style = presetFields(
                target ?? { id: 'sample', track, start: 0, duration: 30 },
                id,
              )!
              return (
                <div key={id} className="kv-cut-tile">
                  <button
                    className="kv-media-tile focus-ring"
                    title={label}
                    disabled={locked || !!(target && clipLocked(doc, target))}
                    onClick={() => add(id)}
                  >
                    <div className="kv-media-visual kv-type-preview">
                      <b
                        className="truncate"
                        style={{
                          background: style.background ? VIDEO_PALETTE.shade : undefined,
                          color: VIDEO_PALETTE[style.ink ?? 'light'],
                          fontFamily:
                            style.face === 'serif'
                              ? 'var(--font-prose)'
                              : style.face === 'mono'
                                ? 'var(--font-mono)'
                                : 'var(--font-sans)',
                          borderInlineStart: style.badge
                            ? 'var(--spacing) solid ' + VIDEO_PALETTE.mint
                            : undefined,
                        }}
                      >
                        {id === 'statistic' ? (
                          '78%'
                        ) : id === 'keyboard' ? (
                          'Aa|'
                        ) : id === 'singAlong' ? (
                          <>
                            <span style={{ color: VIDEO_PALETTE.mint }}>A</span>a
                          </>
                        ) : (
                          'Aa'
                        )}
                      </b>
                    </div>
                    <span className="w-full truncate">{label}</span>
                  </button>
                  <Favorite
                    saved={resources.favorites.includes(id)}
                    toggle={() => resources.toggle(id)}
                  />
                </div>
              )
            })}
          </GlideList>
        ) : (
          <Empty>
            <EmptyTitle>{t('resourceEmpty')}</EmptyTitle>
          </Empty>
        )}
      </div>
      <RecognizeSpeech />
      <div className="kv-heading mt-2">
        <Button
          variant="outline"
          size="xs"
          className="min-w-0 flex-1"
          disabled={disabled}
          onClick={generate}
        >
          <span className="truncate">{t('captionMake')}</span>
        </Button>
        <Tool
          label={t('templateAI')}
          icon={MagicWand01Icon}
          disabled={disabled}
          action={() => referenceTemplate({ op: 'captions', align: true })}
        />
      </div>
      <div className="kv-heading flex-wrap">
        <Button size="xs" variant="ghost" disabled={disabled} onClick={importSrt}>
          {t('captionImport')}
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={!srt}
          onClick={() => downloadText(srt, 'captions.srt', 'text/plain;charset=utf-8')}
        >
          {t('captionExport')}
        </Button>
      </div>
    </aside>
  )
}
