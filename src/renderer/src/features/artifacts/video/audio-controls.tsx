import { useState } from 'react'
import { useStore } from 'zustand'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  DiamondIcon,
  Delete02Icon,
} from '@hugeicons/core-free-icons'
import { MAX_KEYFRAMES, type VideoClip } from '@shared/video'
import { alignToBeats, detectBeats, volumeAt } from '@shared/video/audio'
import { mainEnd, sourceLength, availableDuration, trimmedDuration } from '@shared/video/timing'
import { Switch } from '@renderer/components/ui/switch'
import { Button } from '@renderer/components/ui/button'
import { toast } from '@renderer/components/ui/toast'
import { useWorkspace } from './context'
import { clipPeaks } from './audio-wave'
import { Field, NumberField, Tool } from './controls'

export function AudioControls({ clip }: { clip: VideoClip }) {
  const { doc, play, change, apply, peaks, normalize } = useWorkspace()
  const [measuring, measure] = useState(false)
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const frame = useStore(play.store, ({ frame, playing }) => (playing ? -1 : frame - clip.start))
  const points = clip.volumePoints ?? []
  const active = points.find((p) => p.frame === frame)
  const prev = points.findLast((p) => p.frame >= 0 && p.frame < frame)
  const next = points.find((p) => p.frame > frame && p.frame < clip.duration)
  const enabled = frame >= 0 && frame < clip.duration
  const volume = Math.round(volumeAt(clip, Math.max(0, frame)))
  const duck = clip.duck !== undefined && clip.duck < 100
  const frames = sourceLength(doc, clip)
  const wave = clipPeaks(clip, peaks)
  const music = clip.track === 'music'
  const setVolume = (value?: number) => {
    const volumePoints = points.filter((p) => p.frame !== frame)
    if (value !== undefined) volumePoints.push({ frame, volume: value })
    change({ volumePoints: volumePoints.sort((a, b) => a.frame - b.frame) }, 'volume:' + frame)
  }
  const detect = () => {
    const result = wave && frames && detectBeats(wave, frames, doc.fps)
    if (!result) toast(t('audioNoTempo'))
    else change({ ...result, beats: true })
  }
  async function adjustGain() {
    if (!normalize) return
    measure(true)
    try {
      await normalize(clip)
    } catch {
      toast(t('audioLevelsFailed'))
    } finally {
      measure(false)
    }
  }
  function loopAudio(loop: boolean) {
    if (!frames) return
    const trim = (clip.trim ?? 0) % frames
    const max = availableDuration({ ...clip, trim }, frames)
    change({ loop, trim, ...(!loop && clip.duration > max ? trimmedDuration(clip, max) : {}) })
  }
  return (
    <>
      <section>
        <NumberField
          label={t('audioGain')}
          slider
          value={clip.gain ?? 0}
          min={-24}
          max={12}
          change={(gain) => change({ gain }, 'gain')}
        />
        {normalize && (
          <Button
            size="xs"
            className="w-full"
            variant="outline"
            disabled={measuring}
            onClick={() => void adjustGain()}
          >
            {t(measuring ? 'audioMeasuring' : 'audioNormalize')}
          </Button>
        )}
        <Field label={t('audioLoop')}>
          <Switch
            size="sm"
            aria-label={t('audioLoop')}
            checked={!!clip.loop}
            onCheckedChange={loopAudio}
          />
        </Field>
        {music && !clip.shot && clip.start === 0 && mainEnd(doc) > 0 && (
          <Field label={t('audioFit')}>
            <Switch
              size="sm"
              aria-label={t('audioFit')}
              checked={clip.followEnd ?? clip.duration === mainEnd(doc)}
              onCheckedChange={(followEnd) => {
                if (!followEnd) {
                  change({ followEnd })
                  return
                }
                const duration = mainEnd(doc)
                const loop = clip.loop || (!!frames && duration > availableDuration(clip, frames))
                change({ followEnd, loop, ...trimmedDuration(clip, duration) })
              }}
            />
          </Field>
        )}
        <div className="kv-heading">
          <b className="flex-1 truncate">{t('audioPoints')}</b>
          <Tool
            icon={ArrowLeft01Icon}
            label={t('prev')}
            disabled={!prev}
            action={() => prev && play.seek(doc, clip.start + prev.frame)}
          />
          <Tool
            icon={active ? Delete02Icon : DiamondIcon}
            label={t(active ? 'audioPointRemove' : 'audioPoint')}
            active={!!active}
            disabled={!enabled || (!active && points.length >= MAX_KEYFRAMES)}
            action={() => setVolume(active ? undefined : volume)}
          />
          <Tool
            icon={ArrowRight01Icon}
            label={t('next')}
            disabled={!next}
            action={() => next && play.seek(doc, clip.start + next.frame)}
          />
        </div>
        {active && (
          <NumberField
            label={t('audioVolumeAt')}
            slider
            value={volume}
            max={100}
            change={setVolume}
          />
        )}
      </section>
      {music && (
        <>
          <section>
            <Field label={t('audioDuck')}>
              <Switch
                size="sm"
                aria-label={t('audioDuck')}
                checked={duck}
                onCheckedChange={(v) => change({ duck: v ? 18 : 100 })}
              />
            </Field>
            {duck && (
              <>
                <NumberField
                  label={t('audioDuckLevel')}
                  slider
                  max={99}
                  value={clip.duck!}
                  change={(duck) => change({ duck }, 'duck')}
                />
                <NumberField
                  label={t('audioRecovery')}
                  min={1 / doc.fps}
                  max={600 / doc.fps}
                  step={0.05}
                  value={Number(
                    ((clip.recovery ?? Math.round(0.45 * doc.fps)) / doc.fps).toFixed(2),
                  )}
                  change={(s) => change({ recovery: Math.round(s * doc.fps) })}
                />
              </>
            )}
          </section>
          <section>
            <Field label={t('audioBeat')}>
              <Switch
                size="sm"
                aria-label={t('audioBeat')}
                checked={!!clip.beats}
                onCheckedChange={(beats) => change({ beats, bpm: clip.bpm ?? 120 })}
              />
            </Field>
            <NumberField
              label={t('audioTempo')}
              value={clip.bpm ?? 120}
              min={30}
              max={300}
              change={(bpm) => change({ bpm, beats: true })}
            />
            {clip.beats && (
              <NumberField
                label={t('audioPhase')}
                value={clip.beatOffset ?? 0}
                max={frames ?? 5184000}
                change={(beatOffset) => change({ beatOffset }, 'beatOffset')}
              />
            )}
            {!clip.sound && (
              <Button
                className="w-full"
                size="xs"
                variant="outline"
                disabled={!wave?.length}
                onClick={detect}
              >
                {t('audioDetect')}
              </Button>
            )}
            <Button
              className="w-full"
              size="xs"
              variant="outline"
              disabled={doc.locked.includes('main') || !clip.bpm}
              onClick={() => {
                const next = alignToBeats(doc, clip)
                if (next === doc) toast(t('audioNoCuts'))
                else apply(next)
              }}
            >
              {t('audioAlign')}
            </Button>
          </section>
        </>
      )}
    </>
  )
}
