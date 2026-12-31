import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useDraggable } from '@dnd-kit/react'
import {
  PlayIcon,
  PauseIcon,
  Add01Icon,
  MagicWand01Icon,
  Exchange01Icon,
} from '@hugeicons/core-free-icons'
import { SOUNDS, type Sound, type SoundId } from '@shared/video/audio-catalog'
import { cutSounds } from '@shared/video/audio'
import { clipLocked, type VideoAsset } from '@shared/video'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { toast } from '@renderer/components/ui/toast'
import { GlideList } from '@renderer/components/glide-list'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { useWorkspace } from './context'
import { Choice, Tool } from './controls'
import { Favorite, ResourceHeader } from './resource-controls'
import type { ResourceFilter } from './state/resources'
import { useAudio } from './use-audio'
import { Waveform } from './waveform'
import { soundPeaks } from './audio-wave'
import './resources.css'

type Tab = 'music' | 'sfx' | 'own'
type Genre = Sound['genre'] | 'all'

function Entry({
  name,
  source,
  kind,
  drag,
  playing,
  chosen,
  listen,
  toggle,
  add,
  replace,
  ask,
  locked,
}: {
  name: string
  source: Sound | VideoAsset
  kind: 'music' | 'sfx' | 'voice'
  drag: boolean
  playing: boolean
  chosen?: boolean
  listen: () => void
  toggle?: () => void
  add: () => void
  replace?: () => void
  ask?: () => void
  locked: boolean
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, peaks } = useWorkspace()
  const builtIn = 'genre' in source
  const wave = builtIn ? soundPeaks(source.id) : peaks[source.id]
  const { ref, isDragging } = useDraggable({
    id: 'audio:' + source.id,
    data: builtIn ? { sound: source.id } : { assetId: source.id, track: kind },
    disabled: !drag,
  })
  const seconds = builtIn ? source.seconds : (source.frames ?? 0) / doc.fps
  const detail = [
    builtIn ? t(`soundGroups.${source.genre}`) : null,
    'bpm' in source ? source.bpm + ' BPM' : null,
    Number(seconds.toFixed(2)) + 's',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="kv-audio-item" data-playing={playing || undefined} data-track={kind}>
      <div className="kv-audio-line">
        <Tool
          label={playing ? t('audioStop') : t('audioPreview', { name })}
          icon={playing ? PauseIcon : PlayIcon}
          action={listen}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate" title={name}>
            {name}
          </div>
          <div className="truncate text-meta text-secondary tabular-nums" title={detail}>
            {detail}
          </div>
        </div>
        {toggle && <Favorite saved={!!chosen} toggle={toggle} />}
        <Tool icon={Add01Icon} action={add} disabled={locked} label={t('audioInsert')} />
      </div>
      <div className="kv-audio-line">
        <button
          type="button"
          ref={drag ? ref : undefined}
          className="kv-audio-wave focus-ring"
          data-dragging={isDragging || undefined}
          data-draggable={drag || undefined}
          onClick={listen}
          aria-label={name}
        >
          {wave ? (
            <Waveform data={wave} frames={wave.length} width={185} />
          ) : (
            <span>{t('audioLibrary')}</span>
          )}
        </button>
        {replace && (
          <Tool
            icon={Exchange01Icon}
            label={t('audioReplace')}
            action={replace}
            disabled={locked}
          />
        )}
        {ask && (
          <Tool icon={MagicWand01Icon} label={t('templateAI')} action={ask} disabled={locked} />
        )}
      </div>
    </div>
  )
}

export function AudioPanel({ timeline, close }: { timeline: boolean; close: () => void }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, play, sources, selected, placeAsset, apply, referenceTemplate, importMedia } =
    useWorkspace()
  const { resources, insert } = useAudio()
  const [tab, choose] = useState<Tab>('music')
  const [track, chooseTrack] = useState<'music' | 'sfx' | 'voice'>('music')
  const [query, search] = useState('')
  const [filter, pick] = useState<ResourceFilter>('all')
  const [genre, setGenre] = useState<Genre>('all')
  const [from, setFrom] = useState<'start' | 'cursor'>('start')
  const [current, setCurrent] = useState('')
  const [failed, setFailed] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null)
  const library = useMemo(() => SOUNDS.filter((c) => c.track === tab), [tab])
  const groups: Genre[] = ['all', ...new Set(library.map((c) => c.genre))]
  const target = tab === 'own' ? track : tab
  const locked = doc.locked.includes(target)
  const replace = selected && selected.track === target && !clipLocked(doc, selected)
  const text = query.trim().toLowerCase()
  const sounds = resources
    .filter(library, filter)
    .filter(
      (c) =>
        (genre === 'all' || c.genre === genre) &&
        [
          t(`sounds.${c.id}`),
          c.id,
          t(`soundGroups.${c.genre}`),
          'bpm' in c ? String(c.bpm) : '',
        ].some((s) => s.toLowerCase().includes(text)),
    )
  const own = doc.assets.filter((c) => c.kind === 'audio' && c.name.toLowerCase().includes(text))
  const frame = () => (target === 'music' && from === 'start' ? 0 : play.frame())
  function stop() {
    audio.current?.pause()
    audio.current = null
    setCurrent('')
  }
  useEffect(
    () => () => {
      audio.current?.pause()
      audio.current = null
    },
    [],
  )
  useEffect(
    () =>
      play.store.subscribe(({ playing }) => {
        if (playing && audio.current) stop()
      }),
    [play],
  )
  function filterChanged() {
    stop()
    setFailed('')
  }
  async function listen(id: string, sound?: SoundId) {
    const was = current
    stop()
    if (was === id) return
    play.pause()
    const player = new Audio()
    audio.current = player
    setCurrent(id)
    setFailed('')
    player.onended = () => {
      if (audio.current === player) stop()
    }
    try {
      const src = sound ? await window.kettu.video?.sound(sound) : sources[id]
      if (audio.current !== player) return
      if (!src) throw new Error()
      player.src = src
      player.volume = 0.58
      await player.play()
    } catch {
      if (audio.current !== player) return
      stop()
      setFailed(id)
    }
  }
  return (
    <aside className="kv-media kv-resources">
      <ResourceHeader
        title={t('audioLibrary')}
        {...{ close, query, filter }}
        search={(value) => {
          filterChanged()
          search(value)
        }}
        pick={(value) => {
          filterChanged()
          pick(value)
        }}
        showFilter={tab !== 'own'}
      />
      <div className="mt-2 shrink-0 overflow-x-auto">
        <SegmentedControl<Tab>
          size="small"
          aria-label={t('audioLibrary')}
          value={tab}
          itemClassName="px-1.5 text-small"
          segments={[
            { value: 'music', label: t('audioMusic') },
            { value: 'sfx', label: t('audioFX') },
            { value: 'own', label: t('audioOwn') },
          ]}
          onChange={(next) => {
            stop()
            choose(next)
            setGenre('all')
            pick('all')
            search('')
            setFailed('')
          }}
        />
      </div>
      <div className="kv-audio-line mt-2">
        {tab === 'own' ? (
          <Choice
            items={['music', 'sfx', 'voice']}
            label={t('trackList')}
            value={track}
            display={(v) => t(`tracks.${v}`)}
            onChange={chooseTrack}
          />
        ) : (
          <Choice
            label={t('allGroups')}
            items={groups}
            value={genre}
            display={(g) => (g === 'all' ? t('allGroups') : t(`soundGroups.${g}`))}
            onChange={(value) => {
              filterChanged()
              setGenre(value)
            }}
          />
        )}
        {target === 'music' && (
          <Choice
            label={t('start')}
            items={['start', 'cursor']}
            value={from}
            display={(v) => t(v === 'start' ? 'audioStart' : 'audioFrom')}
            onChange={setFrom}
          />
        )}
      </div>
      {failed && (
        <p className="kv-info" role="alert">
          {t('audioMissing')}
        </p>
      )}
      <div className="kv-media-scroll">
        {!(tab === 'own' ? own : sounds).length ? (
          <Empty>
            <EmptyTitle>
              {t(tab === 'own' && !query ? 'audioNoSource' : 'resourceEmpty')}
            </EmptyTitle>
          </Empty>
        ) : (
          <GlideList rows=".kv-audio-item">
            {tab === 'own'
              ? own.map((a) => (
                  <Entry
                    key={a.id}
                    name={a.name}
                    source={a}
                    kind={track}
                    playing={current === a.id}
                    drag={timeline && !locked && !!sources[a.id]}
                    locked={locked || !sources[a.id]}
                    listen={() => void listen(a.id)}
                    add={() => {
                      stop()
                      placeAsset(a, track, frame())
                    }}
                    replace={
                      replace
                        ? () => {
                            stop()
                            placeAsset(a, 'replace')
                          }
                        : undefined
                    }
                  />
                ))
              : sounds.map((s) => (
                  <Entry
                    key={s.id}
                    name={t(`sounds.${s.id}`)}
                    source={s}
                    kind={s.track}
                    chosen={resources.favorites.includes(s.id)}
                    playing={current === s.id}
                    drag={timeline && !locked}
                    locked={locked}
                    toggle={() => resources.toggle(s.id)}
                    listen={() => void listen(s.id, s.id)}
                    add={() => {
                      stop()
                      insert(s.id, frame())
                    }}
                    replace={
                      replace
                        ? () => {
                            stop()
                            insert(s.id, undefined, selected.id)
                          }
                        : undefined
                    }
                    ask={() => {
                      stop()
                      referenceTemplate({ op: 'sound', sound: s.id, frame: frame() }, 'chat')
                    }}
                  />
                ))}
          </GlideList>
        )}
      </div>
      {tab === 'own' && (
        <Button size="sm" variant="outline" onClick={importMedia}>
          {t('import')}
        </Button>
      )}
      {tab === 'sfx' && (
        <Button
          size="sm"
          variant="outline"
          disabled={locked}
          onClick={() => {
            stop()
            const next = cutSounds(doc)
            if (next === doc) toast(t('audioNoCuts'))
            else apply(next, next.clips[doc.clips.length].id)
          }}
        >
          {t('audioAuto')}
        </Button>
      )}
    </aside>
  )
}
