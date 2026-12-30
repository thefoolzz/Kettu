import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight01Icon,
  ArrowExpand01Icon,
  Download04Icon,
  AiMagicIcon,
  Eraser01Icon,
  ImageAdd01Icon,
  ImageCompositionIcon,
  AiImageIcon,
  GridViewIcon,
  Image01Icon,
  MoreHorizontalIcon,
  Pen01Icon,
  ZoomInAreaIcon,
} from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import { useBoardCommands } from '../pictures/use-board-commands'
import { appendPictures } from '../pictures/picture-writes'
import { canArrange, frameActions } from '@shared/canvas-actions'
import type { CanvasStates } from './canvas-editor'
import type { ReferenceRole } from '@shared/picture-jobs'
import { useBoardReview } from '../pictures/use-board-review'
import type { CanvasPage } from '@shared/canvas-doc'
import { lazyPart, Placeholder } from '@renderer/components/lazy-part'
import { Skeleton } from '@renderer/components/ui/skeleton'
import type { Drawing } from '../pictures/pixels'
import { modeIcons } from '../pictures/picture-modes'
import { toast } from '@renderer/components/ui/toast'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import { errorMessage } from '@renderer/lib/host'
import { setPaneSelection, useArtifactsStore } from '@renderer/stores/artifacts'
import { setViewerState, useViewerState } from '@renderer/stores/artifact-viewer'
import { useViewStore } from '@renderer/stores/view'
import { useSessionsStore } from '@renderer/stores/sessions'
import { openViewer, type PictureMode, type ViewerRequest } from '@renderer/stores/viewer'
import type { DocPageActions } from './canvas-dock'
import type { Camera } from './camera'
import { BoardPen, type Pen } from './board-pen'
import type { CanvasDocState } from './use-canvas-doc'
import { DockButton, DockMenu, type DockTool } from './viewer-dock'
import { ViewerSlot } from './viewer-shell'

const ExpansionPreview = lazyPart(() => import('../pictures/expansion'))
const PictureOutput = lazyPart(() => import('../pictures/picture-output'))
const FrameJobs = lazyPart(() => import('../pictures/frame-jobs'))
const PictureReview = lazyPart(() => import('../pictures/picture-review'))
const BoardEditor = lazyPart(() => import('../pictures/board-editor'))

export function usePictureBoard({
  pictureBoard,
  pageActions,
  states,
  beside,
  id,
  sessionId,
  version,
  canvas,
  page,
  pages,
  sums,
  selection,
  setSelection,
  readOnly,
  disabled,
  camera,
  stage,
  spaceHeld,
}: {
  pictureBoard: boolean
  pageActions: DocPageActions | null
  states?: CanvasStates | null
  beside: boolean
  id: string
  sessionId: string | null
  version: number
  canvas: CanvasDocState
  page: string
  pages: readonly CanvasPage[]
  sums: ReadonlyMap<string, string> | null
  selection: readonly string[]
  setSelection: (ids: string[]) => void
  readOnly: boolean
  disabled: boolean
  camera: RefObject<Camera>
  stage: RefObject<HTMLDivElement | null>
  spaceHeld: boolean
}) {
  const { t } = useTranslation('artifacts')
  const [input, setInput] = useState<HTMLInputElement | null>(null)
  const [busy, setBusy] = useState(false)
  const style = useViewerState(id, (s) => s.pictureReferences)
  const setStyle = (item: ViewerItem, role: ReferenceRole = 'style') => {
    const others = (style ?? []).filter((r) => r.key !== item.key)
    setViewerState(id, {
      pictureReferences:
        item.source.kind === 'picture'
          ? [...others, { key: item.key, hash: item.source.hash, role }]
          : others,
    })
  }
  const [output, setOutput] = useState<{ palette: boolean; selection: readonly string[] } | null>(
    null,
  )
  if (output && output.selection !== selection) setOutput(null)
  const [pen, setPen] = useState<Pen | null>(null)
  const [expanding, setExpanding] = useState<readonly string[] | null>(null)
  const [editing, setEditing] = useState<{
    selection: readonly string[]
    request: ViewerRequest
    mode: PictureMode | null
    index: number
    drawings?: Map<string, Drawing>
  } | null>(null)
  const maximized = useViewStore((s) => s.sidePaneMaximized)
  const pictures = useMemo(
    () =>
      pages.flatMap((p): ViewerItem[] => {
        const permissions = frameActions(p, {
          readOnly,
          writing: states?.held.has(p.id) || states?.writing?.frame === p.id,
          session: !!sessionId,
        })
        const path = permissions.export
        const hash = path && sums?.get(path)
        if (!path || !hash || !sums?.has(p.file)) return []
        return [
          {
            key: p.id,
            alt: p.name,
            name: p.name,
            source: {
              kind: 'picture',
              id,
              version,
              path,
              frame: p.id,
              hash,
              readOnly: !permissions.replace,
            },
          },
        ]
      }),
    [pages, sums, id, version, readOnly, states?.held, states?.writing?.frame, sessionId],
  )
  const references = (style ?? []).flatMap(({ key, hash, role }) => {
    const item = pictures.find(
      (p) => p.key === key && p.source.kind === 'picture' && p.source.hash === hash,
    )
    return item ? [{ ...item, role }] : []
  })
  const reference = references.find((r) => selection.includes(r.key)) ?? references[0]
  const selected = selection.flatMap((key) => pictures.find((p) => p.key === key) ?? [])
  const picked = selected.filter((p) => !references.some((r) => r.key === p.key))
  const show = (
    items: ViewerItem[],
    item: ViewerItem,
    edit?: PictureMode,
    pickedKeys = selection,
  ) => {
    const session = sessionId ? useSessionsStore.getState().byId[sessionId] : null
    const request: ViewerRequest = {
      sessionId: session?.id ?? null,
      projectPath: session?.projectPath ?? null,
      draft: null,
      item,
      items,
      multiple: !!edit && items.length > 1,
      reference,
      references,
      edit,
      surface: 'canvas',
      from: null,
    }
    if (pictureBoard && edit) {
      stage.current?.focus({ preventScroll: true })
      setEditing(
        editing
          ? { ...editing, mode: edit }
          : { selection: pickedKeys, request, mode: edit, index: 0 },
      )
    } else openViewer(request)
  }
  function open(p: CanvasPage) {
    const item = pictures.find((i) => i.key === p.id)
    if (!item) return false
    show(pictures, item)
    return true
  }
  const available = !disabled && (pictureBoard || !!pictures.length)
  const onlyPictures = selected.length > 0 && selected.length === selection.length
  const targets = picked.length ? picked : selected
  const editable =
    available &&
    onlyPictures &&
    !readOnly &&
    targets.every(({ source }) => source.kind === 'picture' && !source.readOnly)
  const canAsk = editable && !!sessionId
  if (expanding && (expanding !== selection || !available || !onlyPictures || !canAsk || readOnly))
    setExpanding(null)
  if (
    editing &&
    (editing.selection !== selection ||
      !editable ||
      editing.request.sessionId !== sessionId ||
      editing.request.reference?.key !== reference?.key ||
      (!editing.mode &&
        editing.request.items?.some(({ key, source }) => {
          const live = targets.find((target) => target.key === key)?.source
          return source.kind !== 'picture' || live?.kind !== 'picture' || source.hash !== live.hash
        })))
  )
    setEditing(null)
  const live =
    available && beside && !readOnly && !pen && !!sessionId && (!onlyPictures || editable)
  // Restoring the canvas or resizing a frame must not put a dismissed pick back in the chat.
  const last = useRef({ selection, style })
  const followPick = useEffectEvent(async (cancelled: () => boolean) => {
    if (!live || !onlyPictures) return
    const { selectPictures } = await import('../pictures/picture-actions')
    if (cancelled()) return
    const session = useSessionsStore.getState().byId[sessionId]
    if (!session) return
    await selectPictures(
      { sessionId, projectPath: session.projectPath, reference, references },
      targets,
      editing?.drawings,
      !picked.length,
      true,
    )
  })
  useEffect(() => {
    if (!beside || !sessionId) return
    const changed = selection !== last.current.selection || style !== last.current.style
    // An append can select its frame before the new page and its asset hash arrive.
    // Consume that selection only once there is an image to attach.
    if (!live || !selection.length || onlyPictures) last.current = { selection, style }
    const current = useArtifactsStore.getState().paneSelection
    const ours = current?.pictures && current.artifactId === id && current.sessionId === sessionId
    if (!changed) {
      if (!ours) return
      // The panel can mount while the full canvas is still preparing the selected regions.
      const { marks, versions } = current.pictures
      const sameFrames = [...versions].every(([key, v]) => v === version && selection.includes(key))
      if (live && (marks || sameFrames)) return
    }
    if (ours) setPaneSelection(null)
    if (!live || !onlyPictures) return
    let cancelled = false
    void followPick(() => cancelled).catch((e) => {
      if (!cancelled) toast(errorMessage(e))
    })
    return () => {
      cancelled = true
    }
  }, [beside, sessionId, id, selection, style, live, version, onlyPictures])
  const edit = (mode: PictureMode) => {
    if (editable && targets[0]) show(targets, targets[0], mode)
  }
  const asReference = reference && !picked.length
  const clearReference = () =>
    setViewerState(id, {
      pictureReferences: style?.filter((r) => r.key !== reference?.key) ?? [],
    })
  const assignReference = (role: ReferenceRole = 'style') => {
    const item = selected[0]!
    setStyle(item, role)
    if (selected.length > 1) setSelection(selected.slice(1).map((p) => p.key))
  }
  const single = onlyPictures && selected.length === 1 ? selected[0] : undefined
  const reviewable =
    !output && !!single && !pen && !editing?.mode && !expanding && available && !readOnly
  const { review, reviewing, jobs, showReview, models } = useBoardReview({
    sessionId: pictureBoard ? sessionId : null,
    id,
    pages,
    pictures,
    single,
    reviewable,
  })
  const { draftInChat, confirmation, removeBackground, upscaleItems, expand } = useBoardCommands({
    sessionId: canAsk ? sessionId : null,
    id,
    targets,
    reference,
    references,
    drawings: editing?.drawings,
    models,
  })
  const toChat =
    canAsk && (!beside || maximized) ? () => void draftInChat(undefined, { marked: true }) : null
  const editor = (
    <>
      {confirmation}
      {output && onlyPictures && (
        <Placeholder value={null}>
          <PictureOutput
            items={output.palette ? targets : selected}
            sessionId={sessionId}
            palette={output.palette}
            apply={(text) => draftInChat(text)}
            close={() => setOutput(null)}
          />
        </Placeholder>
      )}
      {sessionId && review && reviewing && single && (
        <Placeholder value={null}>
          <PictureReview
            key={review.job}
            job={review}
            sessionId={sessionId}
            page={reviewing}
            item={single}
            spaceHeld={spaceHeld}
            stage={stage}
            select={(ids) => {
              last.current = { selection: [], style }
              setSelection(ids)
            }}
            close={() => {
              showReview()
              setEditing(null)
            }}
          />
        </Placeholder>
      )}
      {sessionId && !review && !editing?.mode && !expanding && !readOnly && jobs.length > 0 && (
        <Placeholder value={null}>
          <FrameJobs
            sessionId={sessionId}
            pages={pages}
            jobs={jobs}
            open={(job) => {
              setSelection([job.target!.frame])
              showReview(job.job)
            }}
          />
        </Placeholder>
      )}
      {expanding && sessionId && (
        <Placeholder
          value={
            <ViewerSlot slot="dock">
              <Skeleton className="h-9 w-48" />
            </ViewerSlot>
          }
        >
          <ExpansionPreview
            models={models}
            targets={targets}
            pages={pages}
            sessionId={sessionId}
            stage={stage}
            close={() => setExpanding(null)}
            apply={(plan, ratio, paid) => expand(plan, ratio, paid, () => setExpanding(null))}
          />
        </Placeholder>
      )}
      {editing && editing.selection === selection && available && !readOnly && (
        <Placeholder
          value={
            <ViewerSlot slot="dock">
              <Skeleton className="h-9 w-48" />
            </ViewerSlot>
          }
        >
          <BoardEditor
            request={editing.request}
            index={editing.index}
            onStep={(index) => {
              stage.current?.focus({ preventScroll: true })
              setEditing((current) =>
                current?.request === editing.request ? { ...current, index } : current,
              )
            }}
            onAppend={async (png, name, select) => {
              const result = await appendPictures(id, page, [{ png, name }])
              if (select) setSelection(result.frames.map((f) => f.frame))
            }}
            onDrawings={(drawings) =>
              setEditing((current) =>
                current?.request === editing.request ? { ...current, drawings } : current,
              )
            }
            pages={pages}
            mode={editing.mode}
            setMode={(mode) => {
              stage.current?.focus({ preventScroll: true })
              setEditing((current) =>
                current?.request === editing.request ? { ...current, mode } : current,
              )
            }}
            beside={beside && !maximized}
            stage={stage}
            spaceHeld={spaceHeld}
          />
        </Placeholder>
      )}
    </>
  )
  function tools(tidy: () => void): DockTool[] | null {
    if (!pictureBoard || !available) return null
    if (editing?.mode || expanding || review || output) return []
    if (onlyPictures && !editable) {
      const label = t('studio.export')
      const onClick = () => setOutput({ palette: false, selection })
      return [
        {
          id: 'export',
          group: 'picture',
          node: (
            <DockButton label={label} onClick={onClick}>
              {label}
            </DockButton>
          ),
        },
      ]
    }
    if (readOnly) return []
    if (pen)
      return [
        {
          id: 'paint',
          group: 'picture',
          node: (
            <>
              {(['pen', 'arrow', 'eraser'] as const).map((k) => (
                <DockButton
                  key={k}
                  icon={{ pen: Pen01Icon, arrow: ArrowUpRight01Icon, eraser: Eraser01Icon }[k]}
                  label={t(`pictures.${k}`)}
                  pressed={pen === k}
                  onClick={() => setPen(k)}
                />
              ))}
              <DockButton label={t('pictures.done')} onClick={() => setPen(null)}>
                {t('pictures.done')}
              </DockButton>
            </>
          ),
        },
      ]
    if (!onlyPictures)
      return [
        {
          id: 'pictures',
          group: 'picture',
          node: (
            <>
              <DockButton
                label={t('pictures.addPictures')}
                icon={ImageAdd01Icon}
                disabled={busy}
                onClick={() => input?.click()}
              />
              <DockButton
                label={t('pictures.boardPen')}
                icon={Pen01Icon}
                onClick={() => {
                  stage.current?.focus({ preventScroll: true })
                  setPen('pen')
                }}
              />
            </>
          ),
        },
      ]
    const result: DockTool[] = []
    const multi = targets.length > 1
    function action(
      id: string,
      label: string,
      icon: typeof AiMagicIcon,
      onClick: () => void,
      secondary = false,
    ) {
      const props = { label, icon, onClick }
      result.push({
        id,
        group: secondary ? 'secondary' : 'picture',
        node: <DockButton {...props}>{label}</DockButton>,
        compact: secondary ? (
          <DockButton {...props} />
        ) : (
          <DockButton label={label} onClick={onClick}>
            {label}
          </DockButton>
        ),
        ...(secondary
          ? { more: [{ label, icon, onSelect: onClick }] }
          : { iconOnly: <DockButton {...props} /> }),
      })
    }
    if (asReference) {
      action(
        'export',
        t('studio.export'),
        Download04Icon,
        () => setOutput({ palette: false, selection }),
        true,
      )
      if (canAsk)
        action(
          'generate',
          t('pictures.generate'),
          AiMagicIcon,
          () => void draftInChat(t('pictures.generatePrompt')),
        )
      result.push({
        id: 'ref-role',
        group: 'picture',
        node: (
          <DockMenu
            label={t('studio.role')}
            items={(['subject', 'style', 'composition', 'palette'] as const).map((role) => ({
              label: t(`studio.${role}`),
              checked: reference.role === role,
              onSelect: () => assignReference(role),
            }))}
          >
            {t(`studio.${reference.role}`)}
          </DockMenu>
        ),
      })
      action('reference', t('pictures.clearReference'), Image01Icon, clearReference)
      return result
    }
    if (multi)
      result.push({
        id: 'count',
        group: 'picture',
        node: (
          <span className="avs-dock__count">{t('pictures.count', { count: targets.length })}</span>
        ),
        compact: <span className="avs-dock__count">{targets.length}</span>,
      })
    if (!multi || !canAsk)
      action('select', t('pictures.select'), modeIcons.select, () => edit('select'))
    if (!multi) {
      const label = t('pictures.backdrop')
      const items = [
        { label: t('pictures.keyOut'), onSelect: () => edit('keyOut') },
        ...(canAsk
          ? [
              removeBackground,
              {
                label: t('pictures.replaceInChat'),
                onSelect: () => void draftInChat(t('pictures.backgroundPrompt')),
              },
            ]
          : []),
      ]
      result.push({
        id: 'background',
        group: 'picture',
        node: (
          <DockMenu label={label} icon={AiImageIcon} items={items}>
            {label}
          </DockMenu>
        ),
        iconOnly: <DockMenu label={label} icon={AiImageIcon} items={items} />,
        compact: (
          <DockMenu label={label} items={items}>
            {label}
          </DockMenu>
        ),
      })
      action('relight', t('pictures.relight'), modeIcons.relight, () => edit('relight'))
    }
    if (canAsk) {
      if (toChat || multi)
        action(
          'change',
          t(multi ? 'pictures.changeMany' : 'pictures.toChat'),
          AiMagicIcon,
          toChat ?? (() => void draftInChat(undefined, { marked: true })),
        )
      if (multi)
        action(
          'combine',
          t('pictures.combine'),
          ImageCompositionIcon,
          () => void draftInChat(t('pictures.combinePrompt'), { combine: true }),
        )
      if (multi || reference)
        action(
          'style',
          t(reference ? 'pictures.style' : 'pictures.match'),
          Image01Icon,
          () => void draftInChat(t('studio.match'), { matchFirst: !reference }),
        )
      action('expand', t('pictures.expand'), ArrowExpand01Icon, () => {
        stage.current?.focus({ preventScroll: true })
        setExpanding(selection)
      })
    }
    if (!multi) {
      const label = t('pictures.upscale')
      const local = {
        label: t('pictures.localScale'),
        description: t('pictures.localMethod'),
        onSelect: () => edit('upscale'),
      }
      if (!upscaleItems.length) action('upscale', label, ZoomInAreaIcon, local.onSelect)
      else {
        const items = [local, ...upscaleItems]
        result.push({
          id: 'upscale',
          group: 'picture',
          node: (
            <DockMenu label={label} icon={ZoomInAreaIcon} items={items}>
              {label}
            </DockMenu>
          ),
          iconOnly: <DockMenu label={label} icon={ZoomInAreaIcon} items={items} />,
          compact: (
            <DockMenu label={label} items={items}>
              {label}
            </DockMenu>
          ),
        })
      }
    }
    if (!multi) action('crop', t('pictures.crop'), modeIcons.crop, () => edit('crop'), true)
    const more = [
      { label: t('studio.export'), onSelect: () => setOutput({ palette: false, selection }) },
      ...(canAsk
        ? [
            {
              label: t('studio.pickPalette'),
              onSelect: () => setOutput({ palette: true, selection }),
            },
          ]
        : []),
      ...(canAsk && !multi
        ? [
            {
              label: t('studio.angle'),
              description: t('studio.roleHint'),
              submenu: (
                [
                  'front',
                  'leftThreeQuarter',
                  'rightThreeQuarter',
                  'side',
                  'lowView',
                  'highView',
                  'top',
                ] as const
              ).map((view) => ({
                label: t(`studio.${view}`),
                onSelect: () =>
                  void draftInChat(t('studio.angleHint', { angle: t(`studio.${view}`) })),
              })),
            },
            { label: t('pictures.draw'), onSelect: () => edit('draw') },
          ]
        : []),
      ...(canAsk
        ? [
            {
              label: t('studio.role'),
              description: t('studio.roleHint'),
              submenu: (['subject', 'style', 'composition', 'palette'] as const).map((role) => ({
                label: t(`studio.${role}`),
                checked: references.some((r) => r.key === selected[0]?.key && r.role === role),
                onSelect: () => assignReference(role),
              })),
            },
          ]
        : []),
      ...(canAsk && multi
        ? [
            {
              label: t('pictures.replaceInChat'),
              onSelect: () => void draftInChat(t('pictures.backgroundPrompt')),
            },
            removeBackground,
          ]
        : []),
      ...(canAsk
        ? [
            {
              label: t(
                reference
                  ? 'pictures.clearReference'
                  : multi
                    ? 'pictures.firstReference'
                    : 'pictures.useReference',
              ),
              icon: Image01Icon,
              onSelect: reference ? clearReference : () => assignReference(),
            },
          ]
        : []),
      ...(multi
        ? [
            {
              label: t('pictures.select'),
              icon: modeIcons.select,
              onSelect: () => edit('select'),
            },
            ...(canArrange(pages.filter((p) => selection.includes(p.id)))
              ? [{ label: t('canvas.arrange.tidy'), icon: GridViewIcon, onSelect: tidy }]
              : []),
          ]
        : []),
    ]
    if (more.length)
      result.push({
        id: 'more-images',
        group: 'secondary',
        node: (
          <DockMenu label={t('tools.more')} icon={MoreHorizontalIcon} items={more} align="end" />
        ),
        more,
      })
    return result
  }
  async function add(files: File[]) {
    if (!available || readOnly || !files.length || busy) return
    setBusy(true)
    try {
      const { prepareSet } = await import('../pictures/picture-actions')
      const pictures = await prepareSet(files)
      const result = await appendPictures(id, page, pictures)
      setSelection(result.frames.map((f) => f.frame))
    } catch (e) {
      toast(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const layer = available && !readOnly && (
    <>
      <input
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        hidden
        ref={setInput}
        onChange={(e) => {
          void add(Array.from(e.currentTarget.files ?? []))
          e.currentTarget.value = ''
        }}
      />
      {pen && <BoardPen key={page + pen} tool={pen} canvas={canvas} page={page} camera={camera} />}
    </>
  )
  const actions: DocPageActions | null =
    pageActions && editable
      ? {
          ...pageActions,
          picture: {
            edit: () => edit('select'),
            inline: pictureBoard,
            toChat: pictureBoard ? null : toChat,
            reference:
              reference?.key === selected[0]?.key
                ? { label: t('pictures.clearReference'), onSelect: clearReference }
                : { label: t('pictures.useReference'), onSelect: assignReference },
          },
        }
      : pageActions
  const idle = available && !readOnly && !editing?.mode && !expanding && !review && !output && !pen
  const lone = pages.length === 1 && !selection.length ? pictures[0] : undefined
  const historyItems = editable
    ? targets
    : lone && lone.source.kind === 'picture' && !lone.source.readOnly
      ? [lone]
      : []
  const pictureHistory: 'single' | 'selected' | 'pick' | null =
    !idle || !pictures.length
      ? null
      : historyItems.length
        ? pages.length === 1
          ? 'single'
          : 'selected'
        : !selection.length && pages.length > 1
          ? 'pick'
          : null
  function comparePicture() {
    const first = historyItems[0]
    if (!idle || !first) return
    const keys = lone ? [first.key] : selection
    setViewerState(id, { right: null, selection: keys })
    show(historyItems, first, 'history', keys)
  }
  return {
    pictureHistory,
    comparePicture,
    open,
    tools,
    editor,
    pen,
    active: !!editing?.mode || !!expanding || !!review || !!output,
    focus:
      reviewing ||
      (editing?.mode
        ? pages.find((p) => p.id === editing.request.items?.[editing.index]?.key)
        : expanding && targets.length === 1
          ? pages.find((p) => p.id === targets[0]?.key)
          : undefined),
    finishPen: () => setPen(null),
    layer,
    available,
    reference,
    actions,
  }
}
