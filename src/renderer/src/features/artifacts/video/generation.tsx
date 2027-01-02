import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useWorkspace } from './context'
import type { DocumentHistory } from './state/project-history'
import { type VideoClip, type VideoProject } from '@shared/video'
import type { GenerateVideoMedia, VideoApi, VideoModels, VideoSource } from '@shared/video-api'
import { hostAt } from '@renderer/lib/host'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Switch } from '@renderer/components/ui/switch'
import { Choice, Field } from './controls'
import { assetOf } from './import-sources'

import { add, patch, resizeShot, shots } from '@shared/video/operations'
import { alignCaptions, shotCaptions } from '@shared/video/captions'

export interface RequestMedia {
  target: VideoClip
  kind: 'image' | 'voice'
}
type Result = { source: VideoSource; frames?: number }
function placeVoice(
  doc: VideoProject,
  c: VideoClip,
  duration: number,
  asset: string,
  sync: boolean,
  extend: boolean,
) {
  const longer = duration > c.duration
  let next = extend && longer ? resizeShot(doc, c, duration) : doc
  const previous = next.clips.find((x) => x.track === 'voice' && x.shot === c.shot)
  const options = {
    asset,
    start: c.start,
    duration,
    trim: 0,
    shot: c.shot,
    sourceDuration: undefined,
  }
  next = previous ? patch(next, previous.id, options) : add(next, 'voice', c.start, options)
  return sync ? alignCaptions(next, c, duration) : next
}

export function Generation({
  request,
  number,
  enqueue,
  readOnly,
  local,
  history,
  remember,
  close,
}: {
  request: RequestMedia
  number: number
  enqueue: (task: () => Promise<void>) => void
  readOnly: boolean
  local: VideoApi
  history: DocumentHistory
  remember: (urls: Record<string, string>) => void
  close: () => void
}) {
  const { id, doc, apply, select, posters } = useWorkspace()
  const { target, kind } = request
  const image = kind === 'image'
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const [models, setModels] = useState<VideoModels>()
  const [model, setModel] = useState('')
  const [voice, setVoice] = useState<'stella' | 'tide'>('stella')
  const [destination, setDestination] = useState('')
  const [mediaModel, editModel] = useState('')
  const [speaker, editSpeaker] = useState('')
  const [result, accept] = useState<Result>()
  const [status, setStatus] = useState<
    'billing' | 'queued' | 'generating' | 'generated' | 'genFailed'
  >('billing')
  const [hidden, hide] = useState<RequestMedia | null>(null)
  const open = hidden !== request
  const show = (next: boolean) => hide(next ? null : request)
  const cancelled = useRef(false)
  const dispatched = useRef(false)
  const [initialVoice] = useState(() =>
    doc.clips.find((x) => x.track === 'voice' && x.shot === target.shot),
  )
  const changedVoice = (video: VideoProject) =>
    !image &&
    JSON.stringify(initialVoice) !==
      JSON.stringify(video.clips.find((x) => x.track === 'voice' && x.shot === target.shot))
  useEffect(() => {
    cancelled.current = false
    return () => {
      cancelled.current = true
    }
  }, [])
  const [sync, setSync] = useState(!doc.locked.includes('subtitle'))
  const canSync =
    !doc.locked.includes('subtitle') &&
    !!result?.frames &&
    result.frames >= shotCaptions(doc, target.shot!).length
  const [details, setDetails] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const c = doc.clips.find((x) => x.id === target.id)
  const original = image && c?.asset && posters[c.asset]
  const text = (image ? target.prompt : target.narration)?.trim() ?? ''
  const stale =
    !c ||
    (c.shot && doc.lockedShots?.includes(c.shot)) ||
    doc.locked.includes(image ? 'main' : 'voice') ||
    c.shot !== target.shot ||
    (image && c.asset !== target.asset) ||
    changedVoice(doc) ||
    (image ? c.prompt : c.narration)?.trim() !== text
  useEffect(() => {
    void hostAt(null, 'artifacts.videoModels', undefined).then(
      (m) => {
        setModels(m)
        setModel(m.images[0]?.id ?? '')
      },
      () => setModels({ providers: [], images: [], speech: false, transcription: false }),
    )
  }, [])
  const price = image ? (models?.images.find((m) => m.id === model)?.price ?? null) : null
  const provider = models?.providers.find((item) => item.id === destination)
  const available = provider
    ? !!mediaModel.trim() && (image || !!speaker.trim())
    : image
      ? !!model
      : models?.speech
  const sourceLabel = (key: string) => {
    const found = models?.providers.find((item) => item.id === key)
    return found ? (found.local ? t('local') + ' · ' : '') + found.name : t('platform')
  }
  async function run() {
    if (cancelled.current) return
    try {
      if (!(await history.save())) throw new Error()
      if (cancelled.current) return
      const snapshot = history.read()!
      const current = snapshot.doc.clips.find((item) => item.id === target.id)
      if (
        !current ||
        current.shot !== target.shot ||
        (image && current.asset !== target.asset) ||
        changedVoice(snapshot.doc) ||
        (image ? current.prompt : current.narration)?.trim() !== text
      )
        throw new Error(t('changed'))
      const base = { id, version: snapshot.version, clip: target.id }
      const request: GenerateVideoMedia = provider
        ? {
            ...base,
            kind,
            provider: provider.id,
            updatedAt: provider.updatedAt,
            model: mediaModel.trim(),
            ...(image ? {} : { voice: speaker.trim() }),
          }
        : image
          ? { ...base, kind: 'image', model, price }
          : { ...base, kind: 'voice', voice }
      dispatched.current = true
      setStatus('generating')
      const receipt = await hostAt(null, 'artifacts.generateVideoMedia', request)
      const source = await local.reuse(id, receipt.key)
      const asset = await assetOf(source, doc.fps)
      accept({ source, frames: asset.frames })
      setStatus('generated')
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const code = message.match(/HTTP (\d{3})/)?.[1]
      const receipt = message.match(/request ([a-z0-9_-]{12,128})/i)?.[1]
      if (dispatched.current)
        setDetails(
          [code && 'HTTP ' + code, receipt && t('receipt') + ' ' + receipt]
            .filter(Boolean)
            .join(' · '),
        )
      setStatus('genFailed')
    }
  }
  function use(extend: boolean) {
    if (!result || !c || stale) return
    const { source, frames } = result
    const { key, name, kind, receipt } = source
    const existing = doc.assets.find((a) => a.key === key)
    const asset = existing ?? { id: key, key, name, kind, receipt, frames }
    const base = existing ? doc : { ...doc, assets: [...doc.assets, asset] }
    const next = image
      ? patch(base, c.id, { asset: asset.id, trim: 0, scene: undefined, sourceDuration: undefined })
      : placeVoice(base, c, frames!, asset.id, sync && canSync, extend)
    remember({ [asset.id]: source.url })
    if (apply(next, c.id)) close()
  }
  const busy = status === 'generating' || status === 'queued'
  const progress = cancelling && status === 'genFailed' ? 'genCancelled' : status
  const over = c && result?.frames ? result.frames - c.duration : 0
  const canExtend =
    c &&
    shots(doc).find((s) => s.first.shot === c.shot)?.pieces === 1 &&
    !doc.locked.includes('main') &&
    !doc.assets.find((a) => a.id === c.asset)?.frames
  return (
    <>
      <Button size="xs" variant="secondary" onClick={() => show(true)}>
        {number > 0 && t('shot', { n: number }) + ' · '}
        {t(image ? 'image' : 'voice')} · {t(progress)}
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) {
              if (status === 'billing') close()
              else show(false)
            }
          }}
        >
          <DialogContent showCloseButton>
            <DialogHeader>
              <DialogTitle>
                {t(image ? 'image' : 'voice')} · {t(progress)}
              </DialogTitle>
              <DialogDescription>
                {provider ? provider.origin : t('platform')}
                {provider
                  ? ' · ' + (image ? '/images/generations' : '/audio/speech')
                  : image
                    ? model && ' · ' + model
                    : ' · DeepSeek · ' + voice}
              </DialogDescription>
            </DialogHeader>
            <p className="max-h-28 overflow-auto rounded-lg bg-subtle p-3 text-ui whitespace-pre-wrap">
              {text}
            </p>
            {status === 'billing' && !!models?.providers.length && (
              <Field label={t('provider')}>
                <Choice
                  value={destination}
                  items={['', ...models.providers.map((p) => p.id)]}
                  label={t('provider')}
                  display={sourceLabel}
                  onChange={(v) => {
                    setDestination(v)
                    editModel('')
                    editSpeaker('')
                  }}
                />
              </Field>
            )}
            {status === 'billing' &&
              (!models ? (
                <Skeleton className="h-14" />
              ) : provider ? (
                <>
                  <Field label={t('model')}>
                    <Input
                      className="max-w-64"
                      aria-label={t('model')}
                      placeholder={t('modelId')}
                      value={mediaModel}
                      onChange={(e) => editModel(e.target.value)}
                      maxLength={256}
                    />
                  </Field>
                  {!image && (
                    <Field label={t('voiceName')}>
                      <Input
                        className="max-w-64"
                        aria-label={t('voiceName')}
                        placeholder={t('speakerId')}
                        value={speaker}
                        onChange={(e) => editSpeaker(e.target.value)}
                        maxLength={128}
                      />
                    </Field>
                  )}
                  <div className="text-small text-secondary">
                    {image ? t('oneImage') : t('chars', { count: Array.from(text).length })}
                    {' · '}
                    {t(image ? 'compatibleImage' : 'compatibleSpeech')}
                  </div>
                  <span className="text-small text-secondary">
                    {t('providerPrice', { name: provider.name })}
                  </span>
                </>
              ) : !available ? (
                <p>{t('modelsEmpty')}</p>
              ) : (
                <>
                  {image ? (
                    <Field label={t('model')}>
                      <Choice
                        value={model}
                        label={t('model')}
                        items={models.images.map((m) => m.id)}
                        onChange={setModel}
                      />
                    </Field>
                  ) : (
                    <Field label={t('voiceName')}>
                      <Choice
                        value={voice}
                        label={t('voiceName')}
                        items={['stella', 'tide'] as const}
                        onChange={setVoice}
                        display={(v) => t(v)}
                      />
                    </Field>
                  )}
                  {!image && <span>{t('chars', { count: Array.from(text).length })}</span>}
                  <div className="text-small text-secondary">
                    {price === null
                      ? (image ? t('oneImage') + ' · ' : '') + t('unknown')
                      : t('imageCost', { cost: (price / 1000000).toFixed(4) })}
                  </div>
                </>
              ))}
            {status === 'queued' && (
              <p className="text-small text-secondary">{t('waitForMedia')}</p>
            )}
            {status === 'genFailed' && (
              <p className="text-small text-warning">
                {t(details !== null ? 'checkUsage' : 'notSent')} {details}
              </p>
            )}
            {result && (
              <>
                {image ? (
                  <div className="flex gap-3">
                    {original && (
                      <figure className="min-w-0 flex-1">
                        <img
                          className="aspect-video w-full rounded-lg bg-subtle object-contain"
                          src={original}
                          alt=""
                        />
                        <figcaption className="mt-1 text-small text-secondary">
                          {t('original')}
                        </figcaption>
                      </figure>
                    )}
                    <figure className="min-w-0 flex-1">
                      <img
                        className="aspect-video max-h-60 w-full rounded-lg bg-subtle object-contain"
                        src={result.source.url}
                        alt={text}
                      />
                      {original && (
                        <figcaption className="mt-1 text-small text-secondary">
                          {t('candidate')}
                        </figcaption>
                      )}
                    </figure>
                  </div>
                ) : (
                  <>
                    <audio controls className="w-full" src={result.source.url} />
                    <Field label={t('voiceSync')}>
                      <Switch
                        aria-label={t('voiceSync')}
                        checked={sync && canSync}
                        onCheckedChange={setSync}
                        disabled={!canSync}
                      />
                    </Field>
                    {over > 0 && (
                      <span className="text-warning">
                        {t('overBy', { time: (over / doc.fps).toFixed(2) })}
                      </span>
                    )}
                  </>
                )}
                {result.source.receipt && (
                  <span className="text-small text-secondary">
                    {t('receipt')} {result.source.receipt}
                  </span>
                )}
              </>
            )}
            {stale && <p className="text-warning">{t(result ? 'stale' : 'changed')}</p>}
            <DialogFooter>
              <Button
                size="md"
                variant="outline"
                onClick={() => {
                  if (busy) show(false)
                  else close()
                }}
              >
                {t('close')}
              </Button>
              {busy && (
                <Button
                  variant="destructive"
                  size="md"
                  disabled={cancelling}
                  onClick={() => {
                    if (!dispatched.current) {
                      cancelled.current = true
                      close()
                      return
                    }
                    setCancelling(true)
                    void hostAt(null, 'artifacts.stopVideoMedia', { id, clip: target.id }).catch(
                      () => setCancelling(false),
                    )
                  }}
                >
                  {t('cancel')}
                </Button>
              )}
              {status === 'billing' && available && (
                <Button
                  size="md"
                  disabled={stale || readOnly}
                  onClick={() => {
                    setStatus('queued')
                    show(false)
                    enqueue(run)
                  }}
                >
                  {t('confirm')}
                </Button>
              )}
              {result && !stale && !readOnly && (
                <>
                  {over > 0 && (
                    <Button
                      size="md"
                      variant="outline"
                      onClick={() => {
                        select(c)
                        close()
                      }}
                    >
                      {t('shorten')}
                    </Button>
                  )}
                  <Button size="md" onClick={() => use(false)}>
                    {t(over > 0 ? 'keepLength' : 'apply')}
                  </Button>
                  {over > 0 && canExtend && (
                    <Button size="md" onClick={() => use(true)}>
                      {t('extend')}
                    </Button>
                  )}
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
