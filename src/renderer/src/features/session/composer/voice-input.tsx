import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AlertCircleIcon, FolderOpenIcon, Mic01Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { MAX_DICTATION_BYTES, MAX_DICTATION_SECONDS } from '@shared/dictation'
import { Button } from '@renderer/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@renderer/components/ui/popover'
import { Spinner } from '@renderer/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { Glyph } from '@renderer/features/shell/glyph'
import { usePaneFocused } from '@renderer/features/split/pane-context'
import { clock } from '@renderer/lib/format'
import { subscribePageVisibility } from '@renderer/lib/page-visibility'
import { isWeb, menuCollisionPadding } from '@renderer/lib/platform'
import { useSeconds } from '@renderer/lib/use-now'
import { mentionEndingAt } from './chips'
import { startDictation, type DictationState } from './dictation'
import type { PromptBoxState } from './use-prompt-box'

function betweenWords(left: string, right: string): boolean {
  return /[\p{Script=Latin}\d]$/u.test(left) && /^[\p{Script=Latin}\d]/u.test(right)
}

function RecordingClock() {
  const [since] = useState(Date.now)
  const elapsed = Math.floor((useSeconds() - since) / 1000)
  return (
    <span className="ml-auto text-caption text-secondary tabular-nums">
      {clock(Math.min(MAX_DICTATION_SECONDS, elapsed))} / {clock(MAX_DICTATION_SECONDS)}
    </span>
  )
}

function Transcript({ text, live }: { text: string; live: boolean }) {
  const preview = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const node = preview.current
    if (node && live) node.scrollTop = node.scrollHeight
  }, [live, text])
  return (
    <p
      ref={preview}
      dir="auto"
      className="max-h-36 overflow-y-auto overscroll-contain rounded-lg bg-subtle px-2.5 py-2 text-ui whitespace-pre-wrap wrap-anywhere select-text"
    >
      {text}
    </p>
  )
}

export function VoiceInput({ box }: { box: PromptBoxState }) {
  const mode = window.kettu.dictation?.mode
  if (isWeb || (mode !== 'local' && mode !== 'cloud')) return null
  return <VoiceButton key={box.draft} box={box} cloud={mode === 'cloud'} />
}

interface Recording {
  controller: ReturnType<typeof startDictation>
  accepted: boolean
}

function VoiceButton({ box, cloud }: { box: PromptBoxState; cloud: boolean }) {
  const { t } = useTranslation(['composer', 'common'])
  const { cancelDictationRef, disabled, hostId, source } = box
  const focused = usePaneFocused()
  const popup = useRef<HTMLDivElement>(null)
  const chooser = useRef<HTMLInputElement>(null)
  const active = useRef<Recording | null>(null)
  const [state, setState] = useState<DictationState | { phase: 'choosing' } | null>(null)
  const [fileName, setFileName] = useState<string>()
  const open = state !== null
  const cancel = useCallback(() => {
    const previous = active.current
    active.current = null
    previous?.controller.cancel()
    if (chooser.current) chooser.current.oncancel = null
    setFileName(undefined)
  }, [])
  const close = useCallback(() => {
    cancel()
    setState(null)
  }, [cancel])

  function discard() {
    close()
    box.focus()
  }

  function chooseFile() {
    const input = chooser.current
    if (!input) return
    // Release the microphone before the native file dialog can take focus.
    cancel()
    popup.current?.focus()
    setState({ phase: 'choosing' })
    input.oncancel = discard
    input.click()
  }

  // An Activity can keep the editor mounted while another session is visible.
  useLayoutEffect(() => {
    if (!open) return
    cancelDictationRef.current = close
    const initial = source.text
    const unwatch = source.subscribe(() => {
      if (source.text !== initial) close()
    })
    const unsubscribe = subscribePageVisibility((hidden) => {
      if (hidden) close()
    })
    return () => {
      unsubscribe()
      unwatch()
      cancelDictationRef.current = null
      close()
    }
  }, [open, close, cancelDictationRef, source, disabled, hostId, focused])

  function begin(file?: File) {
    const editor = box.editor.current
    if (disabled || !focused || !editor) return
    cancel()
    popup.current?.focus()
    const original = editor.text()
    const { from, to } = editor.selection()
    setFileName(file?.name)
    setState({ phase: 'starting' })
    const controller = startDictation((next) => {
      const recording = active.current
      if (!recording || recording.controller !== controller) return
      if (next.phase === 'error') {
        active.current = null
        setState(next)
        return
      }
      if (next.phase !== 'done') {
        if (!recording.accepted) setState(next)
        return
      }
      if (!recording.accepted) return
      active.current = null
      const words = next.text.trim()
      if (!words) {
        setState({ phase: 'error', reason: 'noSpeech' })
        return
      }
      close()
      if (!box.shows(box.draft) || editor !== box.editor.current || editor.text() !== original)
        return
      const selection = editor.selection()
      if (selection.from !== from || selection.to !== to) return
      // Keep spoken text from extending an adjacent mention, including a phone's serial.
      const left = original.slice(0, from)
      const right = original.slice(to)
      const before = mentionEndingAt(left) >= 0 || betweenWords(left, words) ? ' ' : ''
      const after = /^[@＠]/.test(right) || betweenWords(words, right) ? ' ' : ''
      editor.insert(before + words + after)
      editor.focus()
    }, file)
    active.current = { controller, accepted: false }
  }

  function accept() {
    const recording = active.current
    if (!recording || recording.accepted) return
    recording.accepted = true
    popup.current?.focus()
    setState({ phase: 'transcribing' })
    recording.controller.finish()
  }

  const listening = state?.phase === 'listening'
  const ready = state?.phase === 'ready'
  const busy = state?.phase === 'starting' || state?.phase === 'transcribing'
  const error = state?.phase === 'error' ? state.reason : null
  const canChoose =
    (state?.phase === 'starting' && !fileName) ||
    listening ||
    ready ||
    (error && !['busy', 'unavailable', 'balance'].includes(error))
  const limits = t('dictation.limits', {
    seconds: MAX_DICTATION_SECONDS,
    size: MAX_DICTATION_BYTES / (1024 * 1024),
  })
  const title =
    state?.phase === 'starting' && fileName
      ? t('dictation.reading')
      : busy || listening || ready
        ? t(`dictation.${state.phase}`)
        : t('controls.voiceInput')

  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        if (next) return begin()
        close()
        if (details.reason === 'escape-key' || details.reason === 'trigger-press') box.focus()
      }}
    >
      <Tooltip disabled={open}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              type="button"
              className="ui-ccc__icon-btn focus-ring"
              data-kettu-slot="composer-voice-input"
              aria-label={t('controls.voiceInput')}
              disabled={disabled}
            />
          }
        >
          <Glyph icon={Mic01Icon} className={listening ? 'text-danger' : undefined} />
        </TooltipTrigger>
        <TooltipContent>{t('controls.voiceInput')}</TooltipContent>
      </Tooltip>
      <PopoverContent
        ref={popup}
        initialFocus={popup}
        finalFocus={false}
        side="top"
        collisionPadding={menuCollisionPadding}
        className="max-h-(--available-height) w-80 max-w-(--available-width) overflow-y-auto p-3"
      >
        <input
          ref={chooser}
          hidden
          type="file"
          accept="audio/*"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file && cancelDictationRef.current && (canChoose || state?.phase === 'choosing'))
              begin(file)
          }}
        />
        <div className="flex items-center gap-2">
          {busy ? (
            <Spinner aria-hidden />
          ) : (
            <Glyph
              icon={error ? AlertCircleIcon : Mic01Icon}
              className={listening || error ? 'text-danger' : 'text-icon'}
            />
          )}
          <PopoverTitle aria-live="polite" className="text-ui">
            {title}
          </PopoverTitle>
          {listening && <RecordingClock />}
        </div>
        {error ? (
          <p role="alert" className="text-ui">
            {t(`dictation.error.${cloud && error === 'unavailable' ? 'noAccount' : error}`)}
          </p>
        ) : (
          <>
            {fileName && (
              <p className="truncate text-small text-secondary" title={fileName}>
                {fileName}
              </p>
            )}
            {(listening || ready) && state.text && (
              <Transcript text={state.text} live={listening} />
            )}
            <p className="text-small text-secondary">
              {cloud ? t('dictation.cloud') : t('dictation.local')}
            </p>
          </>
        )}
        {error && canChoose && <p className="text-small text-secondary">{limits}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canChoose && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size={error ? 'sm' : 'icon-sm'}
                    variant={error ? 'outline' : 'ghost'}
                    className="mr-auto"
                    aria-label={t('dictation.choose')}
                    onClick={chooseFile}
                  />
                }
              >
                {error ? t('dictation.choose') : <Glyph icon={FolderOpenIcon} />}
              </TooltipTrigger>
              <TooltipContent>
                {t('dictation.choose')} {limits}
              </TooltipContent>
            </Tooltip>
          )}
          <Button size="sm" variant="ghost" onClick={discard}>
            {(listening || ready) && !cloud && !fileName
              ? t('controls.discardRecording')
              : t('common:actions.cancel')}
          </Button>
          {error && (
            <Button size="sm" onClick={() => begin()}>
              {fileName ? t('dictation.recordAgain') : t('common:actions.retry')}
            </Button>
          )}
          {(listening || ready) && (
            <Button size="sm" onClick={accept}>
              {cloud ? t('dictation.transcribe') : t('controls.useRecording')}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
