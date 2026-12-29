import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  AiMagicIcon,
  ArrowLeft01Icon,
  ArrowLeftRightIcon,
  Delete02Icon,
  EraserAutoIcon,
  ScissorRectangleIcon,
  ViewIcon,
  ViewOffIcon,
  ArrowRight01Icon,
  Cancel01Icon,
  Move01Icon,
  PlusSignIcon,
  Redo02Icon,
  Undo02Icon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { iconSize } from '@shared/raster-image'
import { usePictureGeneration } from './use-picture-generation'
import { replacePicture } from './picture-writes'
import { pictureHistory } from '@shared/artifact-pictures'
import type { NoteColor } from '@shared/canvas-doc'
import { Button } from '@renderer/components/ui/button'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Input } from '@renderer/components/ui/input'
import { Skeleton } from '@renderer/components/ui/skeleton'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import { PaneIcon, PanelButton } from '@renderer/features/shell/panel-button'
import { cn } from '@renderer/lib/utils'
import { host, errorMessage } from '@renderer/lib/host'
import { isMac, isMod, formatShortcut } from '@renderer/lib/platform'
import {
  closeViewer,
  editPicture,
  type PictureMode,
  type ViewerRequest,
} from '@renderer/stores/viewer'
import { useArtifactsStore } from '@renderer/stores/artifacts'
import { useViewerStore } from '@renderer/stores/viewer'
import { useDockWidth } from '@renderer/features/artifacts/viewer-shell-context'
import { modeIcons } from './picture-modes'
import { estimate, pricedEdit } from './picture-pricing'
import { usePictureJobs } from '@renderer/stores/picture-jobs'
import { createSet, readItem, selectPictures, focusPictureChat } from './picture-actions'
import { CompareControls, Comparison } from './comparison'
import { History } from './picture-history'
import { Lighting } from './lighting'
import { Upscale } from './upscale'
import { Backdrop } from './backdrop'
import { PictureResults } from './picture-results'
import { areaBox, moveBox, reframeArea } from './area-geometry'
import { AreaPreview, Painting } from './painting'
import { CropLayer, CropTools } from './framing'
import { centerCrop, oriented, type Framing } from './picture-geometry'
import { blank, raster, selectedResult, type Drawing, type Shape, type Operation } from './pixels'
import { PicturePanel, PictureRange, PictureRow } from './picture-controls'
import { Brushes, Choice, Divider } from './picture-tools'

interface Edits<T = Drawing> {
  past: T[]
  now: T
  future: T[]
}
function pushEdit<T>({ past, now }: Edits<T>, next: T): Edits<T> {
  return { past: [...past.slice(-79), now], now: next, future: [] }
}
function undoEdit<T>({ past, now, future }: Edits<T>): Edits<T> {
  return { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future] }
}
function redoEdit<T>({ past, now, future }: Edits<T>): Edits<T> {
  return { past: [...past, now], now: future[0]!, future: future.slice(1) }
}

interface Candidate {
  revision?: number
  newImage?: boolean
  changed?: boolean
  misaligned?: boolean
  requestedVersion?: number
  png: ArrayBuffer
  label: string
}
const fresh = (): Edits => ({ past: [], now: blank(), future: [] })
export default function PictureEditor({
  request,
  imageUrl,
  board,
  mode,
  item,
  items,
  overlay,
  onStep,
  onSaved,
}: {
  request: ViewerRequest
  imageUrl?: string
  board?: {
    original: HTMLImageElement | null
    stage: RefObject<HTMLDivElement | null>
    setMode: (mode: PictureMode | null) => void
    beside: boolean
    spaceHeld: boolean
    onDrawings: (drawings: Map<string, Drawing>) => void
    onAppend: (png: ArrayBuffer, name: string, select: boolean) => Promise<void>
  }
  mode: PictureMode | null
  item: ViewerItem
  items: ViewerItem[]
  overlay: HTMLDivElement | null
  onStep: (i: number) => void
  onSaved: (item: ViewerItem, png: ArrayBuffer) => void
}) {
  const { t } = useTranslation('artifacts')
  const [edits, setEdits] = useState(() => new Map<string, Edits>())
  const [candidates, setCandidates] = useState(() => new Map<string, Candidate>())
  const [fallback] = useState(fresh)
  const [operation, setOperation] = useState<Operation>('new')
  const [select, setSelect] = useState<'smart' | 'rect' | 'ellipse' | 'brush' | 'lasso'>('rect')
  const [tolerance, setTolerance] = useState(28)
  const [method, setMethod] = useState<'subject' | 'colorArea'>('subject')
  const [draw, setDraw] = useState<Shape>('pen')
  const room = useDockWidth()
  const switchMode = board?.setMode ?? editPicture
  const [color, setColor] = useState<NoteColor>('red')
  const [width, setWidth] = useState(5)
  const [brushSize, setBrushSize] = useState(36)
  const [hiddenMask, setHiddenMask] = useState(false)
  const [pan, setPan] = useState(false)
  const [split, setSplit] = useState(0)
  const [inspect, setInspect] = useState(false)
  const [framings, setFramings] = useState(() => new Map<string, Edits<Framing>>())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [newImage, setAsReference] = useState(false)
  const styleOnly = request.reference?.key === item.key
  const asReference = styleOnly || newImage
  const { key, source } = item
  const history = edits.get(key) ?? fallback
  const { now } = history
  const region = now.regions[now.active]!
  const candidate = candidates.get(key)
  const frame = source.kind === 'picture' ? source : null
  const targets = request.multiple ? items : [item]
  const { requestGeneration, confirmation } = usePictureGeneration(request.sessionId, targets)
  const canReplace =
    frame && !frame.readOnly && !styleOnly && !candidate?.newImage && !candidate?.changed
  const many = targets.length > 1
  const selecting = mode === 'select'
  const { models } = usePictureJobs(
    board && (selecting || mode === 'relight') ? request.sessionId : null,
  )
  const adjustment = mode === 'relight' || mode === 'keyOut' || mode === 'upscale'
  const hasArea = !!region.steps.length
  const instruction = useRef<HTMLInputElement>(null)
  const box = useMemo(
    () =>
      selecting && !hiddenMask && overlay
        ? areaBox(region.steps, overlay.clientWidth, overlay.clientHeight)
        : null,
    [selecting, hiddenMask, overlay, region.steps],
  )
  const op = !hasArea && operation === 'subtract' ? (select === 'brush' ? 'add' : 'new') : operation
  function chooseShape(shape: Shape) {
    if (
      shape !== 'smart' &&
      shape !== 'rect' &&
      shape !== 'ellipse' &&
      shape !== 'brush' &&
      shape !== 'lasso'
    )
      return
    setPan(false)
    setHiddenMask(false)
    setSelect(shape)
    setOperation(shape === 'brush' || hasArea ? 'add' : 'new')
  }
  function invert() {
    if (hasArea) setRegion({ ...region, steps: [...region.steps, { op: 'invert' }] })
  }
  function clearArea() {
    if (operation === 'subtract') setOperation(select === 'brush' ? 'add' : 'new')
    if (now.regions.length === 1) {
      if (hasArea) setRegion({ steps: [], text: '' })
    } else {
      const regions = now.regions.filter((_, i) => i !== now.active)
      commit({ ...now, regions, active: Math.min(now.active, regions.length - 1) })
    }
  }
  const enabled = !!overlay && !busy
  const brush =
    pan || board?.spaceHeld || !enabled
      ? null
      : selecting
        ? { shape: select, op, width: brushSize, color }
        : mode === 'draw'
          ? { shape: draw, op: null, width: draw === 'eraser' ? brushSize : width, color }
          : null
  const src = board?.original?.src ?? imageUrl
  const cropping = mode === 'crop'
  const crops =
    framings.get(key) ??
    (cropping && overlay
      ? { past: [], now: centerCrop(overlay.clientWidth, overlay.clientHeight, null), future: [] }
      : null)
  const framing = crops?.now
  const updateCrop = (state: Edits<Framing>) =>
    setFramings((previous) => new Map(previous).set(key, state))
  const setFraming = (next: Framing) => {
    if (!crops) return
    const { box, ratio, turns, mirrored } = crops.now
    const unchanged =
      next.ratio === ratio &&
      next.turns === turns &&
      next.mirrored === mirrored &&
      next.box.x === box.x &&
      next.box.y === box.y &&
      next.box.width === box.width &&
      next.box.height === box.height
    updateCrop(unchanged ? crops : pushEdit(crops, next))
  }
  const activeHistory = cropping ? crops : selecting || mode === 'draw' ? history : null
  const change = (state: Edits) => {
    const next = new Map(edits).set(key, state)
    setEdits(next)
    const drawings = new Map([...next].map(([k, v]) => [k, v.now]))
    board?.onDrawings(drawings)
    if (!board?.beside || !request.sessionId) return
    const current = useArtifactsStore.getState().paneSelection
    if (current && (current.sessionId !== request.sessionId || current.artifactId !== frame?.id))
      return
    void selectPictures(request, targets, drawings, false, true).catch((e) =>
      setError(errorMessage(e)),
    )
  }
  const commit = (next: Drawing) => {
    setHiddenMask(false)
    change(pushEdit(history, next))
  }
  const undo = () => {
    if (!activeHistory?.past.length) return
    if (cropping && crops) updateCrop(undoEdit(crops))
    else {
      setHiddenMask(false)
      change(undoEdit(history))
    }
  }
  const redo = () => {
    if (!activeHistory?.future.length) return
    if (cropping && crops) updateCrop(redoEdit(crops))
    else {
      setHiddenMask(false)
      change(redoEdit(history))
    }
  }
  const setRegion = (r: typeof region, record = true) => {
    const next = { ...now, regions: now.regions.map((old, i) => (i === now.active ? r : old)) }
    if (record) commit(next)
    else change({ ...history, now: next })
  }
  useEffect(() => {
    if (!mode) return
    const handle = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey)
        return
      const target = event.target
      if (
        !(target instanceof Element) ||
        target.closest('textarea,input:not([type=range]),[contenteditable=true],[role=menu]')
      )
        return
      if (
        board &&
        (useViewerStore.getState().request ||
          !board.stage.current?.closest('.avs')?.contains(target))
      )
        return
      const k = event.key.toLowerCase()
      if (overlay?.querySelector('[data-adjusting], [data-painting]')) {
        // The canvas owns Escape. Other editing shortcuts cannot change a drag in progress.
        if (
          k !== 'escape' &&
          (isMod(event) || k.startsWith('arrow') || k === 'delete' || k === 'backspace')
        ) {
          event.preventDefault()
          event.stopPropagation()
        }
        return
      }
      if (k === 'escape' && (board || candidate)) {
        if (!busy) {
          if (candidate) dismiss()
          else leave()
        }
      } else if (
        selecting &&
        !candidate &&
        !busy &&
        !isMod(event) &&
        (k === '[' || k === ']') &&
        select === 'brush'
      ) {
        setBrushSize((size) => Math.max(1, Math.min(96, size + (k === '[' ? -4 : 4))))
      } else if (
        box &&
        overlay &&
        !candidate &&
        !busy &&
        !pan &&
        !board?.spaceHeld &&
        k.startsWith('arrow') &&
        !isMod(event) &&
        !target.closest('input,[role=slider],[data-slot=toggle-group],[data-picture-versions]')
      ) {
        const step = event.shiftKey ? 10 : 1
        const delta = {
          x: step * (Number(k === 'arrowright') - Number(k === 'arrowleft')),
          y: step * (Number(k === 'arrowdown') - Number(k === 'arrowup')),
        }
        const next = reframeArea(
          now,
          box,
          moveBox(box, delta, overlay.clientWidth, overlay.clientHeight),
        )
        if (next !== now) commit(next)
      } else if (board && (k === 'delete' || k === 'backspace')) {
        if (!event.repeat && selecting && !busy && !candidate) clearArea()
      } else if (
        mode === 'crop' &&
        !candidate &&
        !busy &&
        overlay &&
        framing &&
        !isMod(event) &&
        !target.closest('[data-slot=toggle-group]') &&
        k.startsWith('arrow')
      ) {
        const { box } = framing
        const view = oriented(framing, overlay.clientWidth, overlay.clientHeight)
        const step = event.shiftKey ? 10 : 1
        const dx = step * (Number(k === 'arrowright') - Number(k === 'arrowleft'))
        const dy = step * (Number(k === 'arrowdown') - Number(k === 'arrowup'))
        setFraming({
          ...framing,
          box: {
            ...box,
            x: Math.max(0, Math.min(view.width - box.width, box.x + dx)),
            y: Math.max(0, Math.min(view.height - box.height, box.y + dy)),
          },
        })
      } else if (
        board &&
        many &&
        (k === 'arrowleft' || k === 'arrowright') &&
        !target.closest(
          'input, [role=slider], [data-slot=toggle-group], [data-picture-versions]',
        ) &&
        !isMod(event)
      ) {
        if (!busy) step(neighbor(k === 'arrowleft' ? -1 : 1))
      } else if (isMod(event) && !busy && !candidate) {
        if (k === 'z' || (k === 'y' && event.ctrlKey)) {
          if (event.shiftKey || k === 'y') redo()
          else undo()
        } else if (selecting && k === 'i') {
          invert()
        } else if (selecting && k === 'd') {
          clearArea()
        } else if (selecting && k === 'a') {
          setRegion({ ...region, steps: [{ op: 'invert' }] })
        } else return
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', handle, true)
    return () => window.removeEventListener('keydown', handle, true)
  })
  function run(task: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    void task()
      .catch((e) => setError(errorMessage(e)))
      .finally(() => setBusy(false))
  }
  function preview(load: () => Promise<ArrayBuffer>, label: string, revision?: number) {
    run(async () => {
      const png = await load()
      if (revision === undefined || candidate?.revision === undefined)
        setSplit(mode === 'history' || adjustment ? 50 : 0)
      setInspect(false)
      setCandidates((map) => new Map(map).set(key, { png, label, revision }))
    })
  }
  function leave() {
    setHiddenMask(false)
    setError('')
    setCandidates(new Map())
    switchMode(null)
  }
  function previewFrames(edit: (target: ViewerItem) => Promise<ArrayBuffer>, label: string) {
    run(async () => {
      setSplit(0)
      const next = new Map<string, Candidate>()
      next.set(item.key, { png: await edit(item), label })
      setCandidates(next)
    })
  }
  const applyCrop = () => {
    if (!framing) return
    previewFrames(
      async (target) => raster(await readItem(request, target), { crop: framing }),
      t('pictures.crop'),
    )
  }
  function dismiss() {
    const remaining = new Map(candidates)
    remaining.delete(key)
    setCandidates(remaining)
    const next = items.findIndex((i) => remaining.has(i.key))
    if (next >= 0) onStep(next)
    setError('')
    setSplit(remaining.size ? 50 : 0)
    if (!document.activeElement?.closest('[data-picture-versions]'))
      board?.stage.current?.focus({ preventScroll: true })
  }
  function cutout() {
    run(async () => {
      const png = await raster(await readItem(request, item), { cutout: region.steps })
      setSplit(0)
      setCandidates(new Map([[key, { png, label: t('pictures.cutout'), newImage: true }]]))
    })
  }
  function accept() {
    if (!candidate) return
    run(async () => {
      const { png } = candidate
      if (canReplace) {
        const written = await replacePicture(
          { ...frame, version: candidate.requestedVersion ?? frame.version },
          png,
        )
        const updated = {
          ...item,
          source: { ...frame, version: written.version, hash: written.frames[0]!.hash },
        }
        onSaved(updated, png)
        const next = new Map(edits).set(key, fresh())
        const drawings = new Map([...next].map(([k, v]) => [k, v.now]))
        setEdits(next)
        board?.onDrawings(drawings)
        setFramings((old) => {
          const boxes = new Map(old)
          boxes.delete(key)
          return boxes
        })
        syncPanel(
          targets.map((target) => (target.key === key ? updated : target)),
          drawings,
        )
      } else {
        const name = `${item.name?.replace(/\.[^.]+$/, '') || t('pictures.copy')}.png`
        if (
          !(await window.kettu.media.saveAs({
            name,
            bytes: new Uint8Array(png),
            mimeType: 'image/png',
          }))
        )
          return
      }
      dismiss()
      if (board && candidates.size === 1) leave()
    })
  }
  function syncPanel(updated: ViewerItem[], drawings: Map<string, Drawing>) {
    if (board?.beside && updated.length) {
      void selectPictures(request, updated, drawings, false, true).catch((e) =>
        setError(errorMessage(e)),
      )
    }
  }
  const toChat = (prompt?: string, marked = true, instruction?: string) =>
    run(async () => {
      const drawings = new Map([...edits].map(([k, v]) => [k, v.now]))
      if (instruction !== undefined) {
        drawings.set(key, {
          ...now,
          regions: now.regions.map((r, i) => (i === now.active ? { ...r, text: instruction } : r)),
        })
      }
      if (board && frame && request.sessionId) {
        const ready = await focusPictureChat(
          request.sessionId,
          frame.id,
          targets,
          request.reference,
          marked ? drawings : undefined,
          prompt,
          undefined,
          false,
          request.references,
        )
        if (ready) leave()
      } else await selectPictures(request, targets, drawings, asReference)
    })
  if (!mode) return null
  const local =
    board?.original && overlay && adjustment
      ? {
          image: board.original,
          overlay,
          disabled: busy,
          panning: board.spaceHeld,
          preview,
          reviewing: !!candidate,
        }
      : null
  const available: PictureMode[] = board ? [] : ['select', 'draw', 'crop']
  if (!board && (frame || request.sessionId)) available.push('history')
  const index = items.findIndex((each) => each.key === key)
  const queue = candidates.size > 1
  const neighbor = (direction: number) => {
    let to = index + direction
    while (items[to] && queue && !candidates.has(items[to]!.key)) to += direction
    return to
  }
  function step(to: number) {
    if (!items[to]) return
    setError('')
    if (!queue) setCandidates(new Map())
    setSplit(50)
    setHiddenMask(false)
    onStep(to)
  }
  const pager = board && many && (
    <div className="flex shrink-0 items-center gap-1">
      <PanelButton
        label={t('viewer.previous', { ns: 'session' })}
        disabled={neighbor(-1) < 0 || busy}
        onClick={() => step(neighbor(-1))}
      >
        <PaneIcon icon={ArrowLeft01Icon} />
      </PanelButton>
      <span className="text-meta tabular" aria-live="polite" title={item.name ?? undefined}>
        {index + 1} / {items.length}
      </span>
      <PanelButton
        label={t('viewer.next', { ns: 'session' })}
        disabled={neighbor(1) >= items.length || busy}
        onClick={() => step(neighbor(1))}
      >
        <PaneIcon icon={ArrowRight01Icon} />
      </PanelButton>
    </div>
  )
  const hasSeveralAreas = now.regions.length > 1
  const sendArea = (text: string) => {
    const prompt = hasSeveralAreas
      ? now.regions.some((r, i) => (i === now.active ? text : r.text).trim())
        ? t('pictures.draftEdit')
        : undefined
      : text.trim() || t('pictures.replacePrompt')
    toChat(prompt, true, text)
  }
  const lightModel =
    mode === 'relight' && !many && !request.reference && !request.references?.length
      ? pricedEdit(models)
      : undefined
  const eraseModel = !many && !hasSeveralAreas ? pricedEdit(models) : undefined
  const erasePrice = eraseModel ? ' · ' + estimate(eraseModel) : ''
  const erase = () => {
    const { sessionId } = request
    if (!sessionId || !eraseModel) return toChat(t('pictures.erasePrompt'), true, '')
    requestGeneration({
      model: eraseModel,
      prompt: t('pictures.erasePrompt'),
      options: { erase: now },
      afterSubmit: leave,
    })
  }
  const undoButtons = (
    <>
      <PanelButton
        label={t('pictures.undo')}
        shortcut={formatShortcut('Mod+Z')}
        disabled={!activeHistory?.past.length || busy}
        onClick={undo}
      >
        <PaneIcon icon={Undo02Icon} />
      </PanelButton>
      <PanelButton
        label={t('pictures.redo')}
        shortcut={formatShortcut('Mod+Shift+Z')}
        disabled={!activeHistory?.future.length || busy}
        onClick={redo}
      >
        <PaneIcon icon={Redo02Icon} />
      </PanelButton>
    </>
  )
  const close = (
    <PanelButton label={t('pictures.done')} shortcut="Esc" disabled={busy} onClick={leave}>
      <PaneIcon icon={Cancel01Icon} />
    </PanelButton>
  )
  const comparing = mode === 'history' && !!frame
  const revision = candidate?.revision !== undefined
  const dimensions =
    comparing && candidate ? iconSize(new Uint8Array(candidate.png), 'image/png') : null
  function compare(value: number) {
    setInspect(false)
    setSplit(value)
  }
  const compareControls = <CompareControls split={split} change={compare} revision={revision} />
  const header = board && (!candidate || comparing) && (!selecting || many) && (
    <PictureRow className={cn('flex-nowrap', comparing ? 'picture-compare' : 'pl-1')}>
      {revision ? (
        <div className="min-w-0 flex-1">{compareControls}</div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <PaneIcon icon={modeIcons[mode]} />
          <span className="shrink-0 text-ui font-medium">{t(`pictures.${mode}`)}</span>
          <span
            className="ml-1 min-w-0 truncate text-hint text-muted-foreground"
            title={item.name ?? undefined}
          >
            {candidate
              ? queue
                ? t('pictures.pending', { count: candidates.size })
                : candidate.label
              : mode === 'relight'
                ? t('pictures.placeLightHint')
                : mode === 'crop'
                  ? t('pictures.cropHint')
                  : item.name}
          </span>
        </div>
      )}
      {comparing && !many && (dimensions || overlay) && (
        <span className="picture-resolution shrink-0 px-1 text-hint text-secondary tabular">
          {dimensions?.width ?? overlay?.clientWidth} ×{' '}
          {dimensions?.height ?? overlay?.clientHeight} px
        </span>
      )}
      {pager}
      {cropping && undoButtons}
      {close}
    </PictureRow>
  )
  return (
    <PicturePanel
      room={board ? room : undefined}
      label={t(`pictures.${mode}`)}
      focus={board ? () => board.stage.current?.focus({ preventScroll: true }) : undefined}
    >
      {confirmation}
      {header}
      {mode === 'history' && frame && (
        <History
          key={key + frame.version}
          source={frame}
          selected={candidate ? (candidate.revision ?? -1) : undefined}
          preview={preview}
          reset={dismiss}
          disabled={!enabled || candidates.size > 1}
        />
      )}
      {local && (
        <div hidden={!!candidate} className="flex w-full min-w-0 flex-col gap-2">
          {mode === 'relight' ? (
            <Lighting
              {...local}
              ask={request.sessionId ? (text) => toChat(text, false) : undefined}
              generate={
                lightModel
                  ? {
                      price: estimate(lightModel),
                      send: (prompt) =>
                        requestGeneration({
                          model: lightModel,
                          prompt,
                          options: {},
                          afterSubmit: leave,
                        }),
                    }
                  : undefined
              }
            />
          ) : mode === 'upscale' ? (
            <Upscale {...local} />
          ) : (
            <Backdrop {...local} />
          )}
        </div>
      )}
      {candidate ? (
        <>
          {(!comparing || !board) && (
            <PictureRow>
              {pager}
              <span className="min-w-0 truncate px-2 text-meta font-medium tabular">
                {queue ? t('pictures.pending', { count: candidates.size }) : candidate.label}
              </span>
              {mode === 'upscale' && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  aria-pressed={inspect}
                  onClick={() => {
                    setInspect(!inspect)
                    setSplit(inspect ? 50 : 0)
                  }}
                >
                  {t(inspect ? 'pictures.fitResult' : 'pictures.inspect')}
                </Button>
              )}
            </PictureRow>
          )}
          {(!revision || !board) && compareControls}
          {(candidate.changed || candidate.misaligned) && (
            <span role="status" className="px-2 text-meta text-secondary">
              {t(candidate.misaligned ? 'pictures.resultSize' : 'pictures.resultChanged')}
            </span>
          )}
          <PictureRow className="picture-panel__footer justify-end">
            <Button size="sm" className="mr-auto" variant="ghost" disabled={busy} onClick={dismiss}>
              {t(
                queue ? 'pictures.keep' : mode === 'history' ? 'pictures.back' : 'pictures.adjust',
              )}
            </Button>
            {board && (
              <Button
                size="sm"
                variant={canReplace ? 'secondary' : 'default'}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await board.onAppend(candidate.png, candidate.label, !queue)
                    if (queue) dismiss()
                  })
                }
              >
                {t('pictures.append')}
              </Button>
            )}
            {(canReplace || !board) && (
              <Button size="sm" disabled={busy} onClick={accept}>
                {canReplace
                  ? t(revision ? 'pictures.restoreImage' : 'pictures.accept')
                  : t('pictures.saveCopy')}
              </Button>
            )}
          </PictureRow>
        </>
      ) : local ? null : (
        <>
          {!board && (
            <PictureRow>
              {available.map((tab) => (
                <Choice
                  key={tab}
                  active={tab === mode && !pan}
                  disabled={busy}
                  onClick={() => {
                    switchMode(tab)
                    setPan(false)
                    setError('')
                  }}
                >
                  <PaneIcon icon={modeIcons[tab]} />
                  {t(tab === 'select' ? 'pictures.annotate' : `pictures.${tab}`)}
                </Choice>
              ))}
              <Divider />

              <PanelButton label={t('pictures.pan')} pressed={pan} onClick={() => setPan(!pan)}>
                <PaneIcon icon={Move01Icon} />
              </PanelButton>
              {(cropping || mode === 'draw') && undoButtons}
            </PictureRow>
          )}
          {(selecting || mode === 'draw') && (
            <PictureRow className="gap-0.5">
              <Brushes
                select={selecting}
                shape={selecting ? select : draw}
                onShape={(s) => {
                  setPan(false)
                  if (selecting) chooseShape(s)
                  else setDraw(s)
                }}
                color={color}
                onColor={setColor}
                width={selecting || draw === 'eraser' ? brushSize : width}
                onWidth={selecting || draw === 'eraser' ? setBrushSize : setWidth}
              />
              {selecting && (
                <div className="ml-auto flex items-center gap-0.5">
                  <PanelButton
                    label={t(hiddenMask ? 'pictures.maskVisible' : 'pictures.maskHidden')}
                    pressed={hiddenMask}
                    disabled={!enabled || !now.regions.some((r) => r.steps.length)}
                    onClick={() => setHiddenMask(!hiddenMask)}
                  >
                    <PaneIcon icon={hiddenMask ? ViewOffIcon : ViewIcon} />
                  </PanelButton>
                  <Divider />
                  {undoButtons}
                  {board && !many && close}
                </div>
              )}
              {!selecting && board && request.sessionId && (
                <Button
                  size="xs"
                  variant="quiet"
                  disabled={!now.ink.length || !enabled}
                  onClick={() => toChat()}
                >
                  {t('pictures.toChat')}
                </Button>
              )}
              {!selecting && (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!now.ink.length || !enabled}
                  onClick={() =>
                    preview(
                      async () => raster(await readItem(request, item), { ink: now.ink }),
                      t('pictures.ink'),
                    )
                  }
                >
                  {t('pictures.saveInk')}
                </Button>
              )}
            </PictureRow>
          )}
          {selecting && (
            <>
              {select === 'smart' && (
                <PictureRow className="gap-x-3 px-1">
                  <SegmentedControl
                    aria-label={t('studio.segment')}
                    size="small"
                    value={method}
                    segments={(['subject', 'colorArea'] as const).map((value) => ({
                      value,
                      label: t(`studio.${value}`),
                      disabled: !enabled,
                    }))}
                    onChange={setMethod}
                  />
                  <PictureRange
                    label={t('pictures.tolerance')}
                    min={0}
                    max={70}
                    value={tolerance}
                    disabled={!enabled}
                    onChange={setTolerance}
                  />
                </PictureRow>
              )}
              <PictureRow className="gap-0.5">
                <SegmentedControl
                  size="small"
                  value={op}
                  className="picture-operation"
                  aria-label={t('pictures.operation')}
                  itemClassName="px-2"
                  segments={(['new', 'add', 'subtract'] as const).map((value) => ({
                    value,
                    label: t(`pictures.operations.${value}`),
                    tooltip:
                      value === 'new' ? undefined : value === 'add' ? 'Shift' : isMac ? '⌥' : 'Alt',
                    disabled: !enabled || (!hasArea && value === 'subtract'),
                  }))}
                  onChange={(value) => {
                    setPan(false)
                    setHiddenMask(false)
                    setOperation(value)
                  }}
                />
                <div className="ml-auto flex items-center gap-0.5">
                  <PanelButton
                    label={t('pictures.invert')}
                    shortcut={formatShortcut('Mod+I')}
                    disabled={!hasArea || !enabled}
                    onClick={invert}
                  >
                    <PaneIcon icon={ArrowLeftRightIcon} />
                  </PanelButton>
                  <PanelButton
                    label={t(hasSeveralAreas ? 'pictures.removeArea' : 'pictures.clear')}
                    shortcut={formatShortcut('Mod+D')}
                    disabled={(!hasArea && !hasSeveralAreas) || !enabled}
                    onClick={clearArea}
                  >
                    <PaneIcon icon={Delete02Icon} />
                  </PanelButton>
                  {request.sessionId && (
                    <PanelButton
                      label={t('pictures.addRegion')}
                      disabled={
                        !enabled ||
                        !hasArea ||
                        now.regions.some((r) => !r.steps.length) ||
                        now.regions.length >= 8
                      }
                      onClick={() => {
                        setOperation(select === 'brush' ? 'add' : 'new')
                        commit({
                          ...now,
                          active: now.regions.length,
                          regions: [...now.regions, { steps: [], text: '' }],
                        })
                      }}
                    >
                      <PaneIcon icon={PlusSignIcon} />
                    </PanelButton>
                  )}
                  {board && (
                    <>
                      <Divider />
                      <PanelButton
                        className="picture-action"
                        label={t('pictures.cutout')}
                        disabled={!enabled || !hasArea}
                        onClick={cutout}
                      >
                        <PaneIcon icon={ScissorRectangleIcon} />
                        <span aria-hidden>{t('pictures.extractShort')}</span>
                      </PanelButton>
                      {request.sessionId && !hasSeveralAreas && (
                        <PanelButton
                          className="picture-action"
                          label={
                            t(eraseModel ? 'pictures.eraseShort' : 'pictures.erase') + erasePrice
                          }
                          disabled={!enabled || !hasArea}
                          onClick={erase}
                        >
                          <PaneIcon icon={EraserAutoIcon} />
                          <span aria-hidden>{t('pictures.eraseShort') + erasePrice}</span>
                        </PanelButton>
                      )}
                    </>
                  )}
                </div>
              </PictureRow>
              {hasSeveralAreas && (
                <div className="flex max-w-full items-center gap-0.5 overflow-x-auto">
                  {now.regions.map((area, i) => (
                    <Button
                      size="xs"
                      variant="quiet"
                      key={i}
                      ref={(el) => {
                        if (el && i === now.active)
                          el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                      }}
                      aria-pressed={i === now.active}
                      title={area.text || undefined}
                      disabled={busy}
                      onClick={() => {
                        setHiddenMask(false)
                        change({ ...history, now: { ...now, active: i } })
                      }}
                    >
                      {overlay && (
                        <AreaPreview
                          width={overlay.clientWidth}
                          height={overlay.clientHeight}
                          steps={area.steps}
                          active={i === now.active}
                        />
                      )}
                      {t('pictures.region', { number: i + 1 })}
                    </Button>
                  ))}
                </div>
              )}
              {(!hasArea || request.sessionId || board) && (
                <PictureRow className="picture-panel__footer">
                  {!hasArea ? (
                    <span className="min-w-0 flex-1 px-1 text-hint text-secondary">
                      {select === 'smart'
                        ? t(method === 'subject' ? 'studio.objectHint' : 'studio.smartHint')
                        : t(`pictures.guide.${select}`)}
                    </span>
                  ) : (
                    request.sessionId &&
                    (!board || hasSeveralAreas) && (
                      <Input
                        ref={instruction}
                        key={key + ':' + now.active + ':' + region.text}
                        className="h-control min-w-0 flex-1 text-ui"
                        disabled={!enabled}
                        defaultValue={region.text}
                        aria-label={t('pictures.instruction')}
                        placeholder={t('pictures.instruction')}
                        onBlur={(e) => {
                          const text = e.currentTarget.value
                          if (region.text !== text) setRegion({ ...region, text }, false)
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            e.preventDefault()
                            e.stopPropagation()
                            const text = e.currentTarget.value
                            if (e.key === 'Escape') e.currentTarget.value = region.text
                            e.currentTarget.blur()
                            if (e.key === 'Enter' && text.trim() && board && !hasSeveralAreas)
                              sendArea(text)
                            else board?.stage.current?.focus({ preventScroll: true })
                          }
                        }}
                      />
                    )
                  )}
                  {board && request.sessionId && (
                    <Button
                      size="sm"
                      disabled={!enabled || !hasArea}
                      onClick={() =>
                        hasSeveralAreas ? sendArea(region.text) : toChat(undefined, true)
                      }
                    >
                      <PaneIcon icon={AiMagicIcon} />
                      {t(hasSeveralAreas ? 'pictures.toChat' : 'studio.describe')}
                    </Button>
                  )}
                  {board && !request.sessionId && hasArea && (
                    <Button size="sm" className="ml-auto" disabled={!enabled} onClick={cutout}>
                      {t('pictures.cutout')}
                    </Button>
                  )}
                </PictureRow>
              )}
            </>
          )}
          {mode === 'crop' && overlay && framing && (
            <CropTools
              framing={framing}
              original={overlay}
              update={(next) => {
                setPan(false)
                setFraming(next)
              }}
              apply={applyCrop}
              disabled={!enabled || !src || !!candidates.size}
            />
          )}
        </>
      )}
      {mode === 'history' && !revision && (request.sessionId || (board && frame)) && (
        <PictureRow className={board && frame ? 'picture-panel__footer picture-chat' : undefined}>
          {request.sessionId ? (
            <PictureResults
              request={request}
              targets={targets}
              current={item}
              compact={!!board && !!frame}
              disabled={!enabled || candidates.size > 1}
              choose={(results, query) =>
                run(async () => {
                  const proposed = new Map<string, Candidate>()
                  for (const [index, result] of results.entries()) {
                    const target = results.length === 1 ? item : targets[index]!
                    const file = await readItem(request, result)
                    const requestedVersion = query?.versions.get(target.key)
                    const source = target.source
                    let changed = false
                    if (
                      source.kind === 'picture' &&
                      requestedVersion !== undefined &&
                      source.version > requestedVersion
                    ) {
                      const { id, version, frame } = source
                      const { bytes } = await host('artifacts.file', {
                        id,
                        version,
                        path: `picture-${frame}.html`,
                      })
                      const [last] = pictureHistory(new TextDecoder().decode(bytes), version + 1)
                      changed = !last || last > requestedVersion
                    }
                    const masks = query?.masks?.get(target.key)
                    const clipped =
                      masks && source.kind === 'picture' && requestedVersion !== undefined
                        ? await selectedResult(
                            await readItem(request, {
                              ...target,
                              source: { ...source, version: requestedVersion },
                            }),
                            file,
                            masks,
                          )
                        : undefined
                    proposed.set(target.key, {
                      png: clipped ?? (await raster(file)),
                      label: t(clipped ? 'pictures.selectedResult' : 'pictures.results'),
                      misaligned: clipped === null,
                      newImage: query?.output === 'new' || clipped === null,
                      changed,
                      requestedVersion,
                    })
                  }
                  setSplit(50)
                  setCandidates(proposed)
                })
              }
            />
          ) : (
            <span className="picture-hint px-1 text-hint text-secondary">
              {t('pictures.compareHint')}
            </span>
          )}
        </PictureRow>
      )}
      {!candidate && !board && request.sessionId && (
        <PictureRow className="picture-panel__footer justify-end">
          {!frame && (
            <>
              <Choice
                disabled={!enabled}
                onClick={() =>
                  run(async () => {
                    await createSet(request.sessionId!, [item])
                    closeViewer()
                  })
                }
              >
                {t('pictures.toCanvas')}
              </Choice>
              <Choice
                active={asReference}
                disabled={busy || styleOnly}
                onClick={() => setAsReference(!asReference)}
              >
                {t('pictures.useReference')}
              </Choice>
            </>
          )}
          <Button size="sm" disabled={!enabled} onClick={() => toChat()}>
            {t('pictures.toChat')}
          </Button>
        </PictureRow>
      )}
      {busy && <Skeleton className="absolute inset-x-2 bottom-0.5 h-0.5" />}
      {error && (
        <span role="alert" className="max-w-lg px-2 text-meta break-words text-danger">
          {error}
        </span>
      )}
      {overlay &&
        createPortal(
          candidate ? (
            <Comparison
              png={candidate.png}
              label={candidate.label}
              revision={candidate.revision !== undefined}
              split={split}
              change={compare}
              inspect={mode === 'upscale' && inspect}
              panning={pan || !!board?.spaceHeld}
            />
          ) : adjustment || mode === 'history' ? null : mode === 'crop' && framing ? (
            !src ? null : (
              <CropLayer
                key={key}
                original={overlay}
                src={src}
                panning={pan || !!board?.spaceHeld}
                framing={framing}
                update={setFraming}
                onStart={() => board?.stage.current?.focus({ preventScroll: true })}
              />
            )
          ) : (
            <Painting
              key={key}
              onStart={
                board ? () => board.stage.current?.focus({ preventScroll: true }) : undefined
              }
              area={
                box
                  ? {
                      box,
                      actions: {
                        describe: request.sessionId
                          ? () =>
                              board && !hasSeveralAreas
                                ? toChat(undefined, true)
                                : instruction.current?.focus()
                          : undefined,
                        cutout: board ? cutout : undefined,
                        erasePrice,
                        erase: board && request.sessionId && !hasSeveralAreas ? erase : undefined,
                        clear: clearArea,
                        adjust: () => setOperation('new'),
                        multiple: hasSeveralAreas,
                      },
                    }
                  : undefined
              }
              src={src ?? undefined}
              tolerance={tolerance}
              subject={method === 'subject'}
              drawing={now}
              hideMask={selecting && hiddenMask}
              brush={brush}
              width={overlay.clientWidth}
              height={overlay.clientHeight}
              commit={commit}
            />
          ),
          overlay,
        )}
    </PicturePanel>
  )
}
