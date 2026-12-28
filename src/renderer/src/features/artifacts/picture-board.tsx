import { useEffect, useEffectEvent, useMemo, useRef, useState, type RefObject } from 'react'
import {
  ArrowUpRight01Icon,
  ArrowExpand01Icon,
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
import { pictureAsset } from '@shared/artifact-pictures'
import type { CanvasPage } from '@shared/canvas-doc'
import { lazyPart, Placeholder } from '@renderer/components/lazy-part'
import { Skeleton } from '@renderer/components/ui/skeleton'
import type { Drawing } from '../pictures/pixels'
import type { Expansion } from '../pictures/picture-geometry'
import { modeIcons } from '../pictures/picture-modes'
import { toast } from '@renderer/components/ui/toast'
import type { ViewerItem } from '@renderer/features/session/media/viewer-items'
import { errorMessage, host } from '@renderer/lib/host'
import { setPaneSelection, useArtifactsStore } from '@renderer/stores/artifacts'
import { setViewerState, useViewerState } from '@renderer/stores/artifact-viewer'
import { useViewStore } from '@renderer/stores/view'
import { useSessionsStore } from '@renderer/stores/sessions'
import { openViewer, type PictureMode, type ViewerRequest } from '@renderer/stores/viewer'
import type { DocPageActions } from './canvas-dock'
import type { Camera } from './camera'
import { BoardPen, type Pen } from './board-pen'
import type { ShownVersion } from './use-artifact'
import type { CanvasDocState } from './use-canvas-doc'
import { DockButton, DockMenu, type DockTool } from './viewer-dock'
import { ViewerSlot } from './viewer-shell'

const ExpansionPreview = lazyPart(() => import('../pictures/expansion'))
const BoardEditor = lazyPart(() => import('../pictures/board-editor'))

/** Only canvases made entirely of picture frames get direct manipulation and the short dock. */
export function isPictureBoard(shown: ShownVersion | null | undefined): boolean {
  if (!shown?.doc || !shown.sums) return false
  const { pages } = shown.doc
  const sums = shown.sums
  // Removing the last picture leaves its files in the version for undo.
  if (!pages.length) return [...sums.keys()].some((path) => /^picture-p[a-z0-9]+\.png$/.test(path))
  return pages.every((page) => {
    const asset = pictureAsset(page)
    return asset !== null && sums.has(asset) && sums.has(page.file)
  })
}

export function usePictureBoard({
  pictureBoard,
  pageActions,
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
  const style = useViewerState(id, (s) => s.pictureReference)
  const setStyle = (item: ViewerItem | null) =>
    setViewerState(id, {
      pictureReference:
        item?.source.kind === 'picture' ? { key: item.key, hash: item.source.hash } : null,
    })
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
        const path = pictureAsset(p)
        const hash = path && sums?.get(path)
        if (!path || !hash) return []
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
              readOnly: readOnly || p.locked,
            },
          },
        ]
      }),
    [pages, sums, id, version, readOnly],
  )
  const reference = pictures.find(
    (p) => p.key === style?.key && p.source.kind === 'picture' && p.source.hash === style.hash,
  )
  const selected = selection.flatMap((key) => pictures.find((p) => p.key === key) ?? [])
  const picked = selected.filter((p) => p.key !== reference?.key)
  const show = (items: ViewerItem[], item: ViewerItem, edit?: PictureMode) => {
    const session = sessionId ? useSessionsStore.getState().byId[sessionId] : null
    const request: ViewerRequest = {
      sessionId: session?.id ?? null,
      projectPath: session?.projectPath ?? null,
      draft: null,
      item,
      items,
      multiple: !!edit && items.length > 1,
      reference,
      edit,
      surface: 'canvas',
      from: null,
    }
    if (pictureBoard && edit) {
      stage.current?.focus({ preventScroll: true })
      setEditing(
        editing ? { ...editing, mode: edit } : { selection, request, mode: edit, index: 0 },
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
  const canAsk = !!sessionId && targets.length > 0
  if (expanding && (expanding !== selection || !available || !onlyPictures || !canAsk || readOnly))
    setExpanding(null)
  if (
    editing &&
    (editing.selection !== selection ||
      !available ||
      !onlyPictures ||
      readOnly ||
      editing.request.sessionId !== sessionId ||
      editing.request.reference?.key !== reference?.key ||
      (!editing.mode &&
        editing.request.items?.some(({ key, source }) => {
          const live = targets.find((target) => target.key === key)?.source
          return source.kind !== 'picture' || live?.kind !== 'picture' || source.hash !== live.hash
        })))
  )
    setEditing(null)
  const live = available && beside && !readOnly && !pen && !!sessionId
  // Restoring the canvas or resizing a frame must not put a dismissed pick back in the chat.
  const last = useRef({ selection, style })
  const followPick = useEffectEvent(async (cancelled: () => boolean) => {
    if (!live || !onlyPictures) return
    const { selectPictures } = await import('../pictures/picture-actions')
    if (cancelled()) return
    const session = useSessionsStore.getState().byId[sessionId]
    if (!session) return
    await selectPictures(
      { sessionId, projectPath: session.projectPath, reference },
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
    if (!changed && (!ours || (current.pictures.marks && live))) return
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
    const items = picked.length ? picked : selected
    if (items[0]) show(items, items[0], mode)
  }
  const asReference = reference && !picked.length
  const clearReference = () => setStyle(null)
  const useReference = () => {
    const item = selected[0]!
    setStyle(item)
    if (selected.length > 1) setSelection(selected.slice(1).map((p) => p.key))
  }
  const askAgent = async (
    prompt?: string,
    options: { expand?: Expansion; marked?: boolean; combine?: boolean } = {},
  ) => {
    if (!sessionId || !targets.length) return false
    try {
      const { focusPictureChat } = await import('../pictures/picture-actions')
      return !!(await focusPictureChat(
        sessionId,
        id,
        targets,
        reference,
        options.marked ? editing?.drawings : undefined,
        prompt,
        options.expand,
        options.combine,
      ))
    } catch (error) {
      toast(errorMessage(error))
      return false
    }
  }
  const toChat =
    sessionId && (!beside || maximized) ? () => void askAgent(undefined, { marked: true }) : null
  const upscaleItems = (['2×', '4×'] as const).flatMap((scale) =>
    (['faithful', 'creative'] as const).map((style) => ({
      label: t('pictures.upscaleChoice', {
        scale,
        style: t(`pictures.upscaleStyle.${style}`),
      }),
      onSelect: () =>
        void askAgent(
          t('pictures.upscalePrompt', {
            scale,
            style: t(`pictures.upscaleStyle.${style}`),
            instruction: t(`pictures.upscaleInstruction.${style}`),
          }),
        ),
    })),
  )
  const editor = (
    <>
      {expanding && sessionId && (
        <Placeholder
          value={
            <ViewerSlot slot="dock">
              <Skeleton className="h-9 w-48" />
            </ViewerSlot>
          }
        >
          <ExpansionPreview
            targets={targets}
            pages={pages}
            sessionId={sessionId}
            stage={stage}
            close={() => setExpanding(null)}
            apply={(plan, ratio) =>
              askAgent(
                t(targets.length === 1 ? 'pictures.expandPrompt' : 'pictures.expandManyPrompt', {
                  ratio,
                }),
                { expand: plan },
              )
            }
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
              const result = await host('artifacts.writePictures', {
                op: 'append',
                id,
                canvas: page,
                pictures: [{ png, name }],
              })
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
    if (readOnly || editing?.mode || expanding) return []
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
      if (canAsk)
        action(
          'generate',
          t('pictures.generate'),
          AiMagicIcon,
          () => void askAgent(t('pictures.generatePrompt')),
        )
      action('reference', t('pictures.clearReference'), Image01Icon, clearReference)
      action('history', t('pictures.history'), modeIcons.history, () => edit('history'), true)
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
              {
                label: t('pictures.removeInChat'),
                onSelect: () => void askAgent(t('pictures.removeBackgroundPrompt')),
              },
              {
                label: t('pictures.replaceInChat'),
                onSelect: () => void askAgent(t('pictures.backgroundPrompt')),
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
      if (toChat)
        action('change', t(multi ? 'pictures.changeMany' : 'pictures.change'), AiMagicIcon, toChat)
      if (multi)
        action(
          'combine',
          t('pictures.combine'),
          ImageCompositionIcon,
          () => void askAgent(t('pictures.combinePrompt'), { combine: true }),
        )
      if (multi || reference)
        action(
          'style',
          t(reference ? 'pictures.style' : 'pictures.match'),
          Image01Icon,
          () => void askAgent(t(reference ? 'pictures.referencePrompt' : 'pictures.matchPrompt')),
        )
      action('expand', t('pictures.expand'), ArrowExpand01Icon, () => {
        stage.current?.focus({ preventScroll: true })
        setExpanding(selection)
      })
      const label = t('pictures.upscale')
      result.push({
        id: 'upscale',
        group: 'picture',
        node: (
          <DockMenu label={label} icon={ZoomInAreaIcon} items={upscaleItems}>
            {label}
          </DockMenu>
        ),
        iconOnly: <DockMenu label={label} icon={ZoomInAreaIcon} items={upscaleItems} />,
        compact: (
          <DockMenu label={label} items={upscaleItems}>
            {label}
          </DockMenu>
        ),
      })
    }
    action('history', t('pictures.history'), modeIcons.history, () => edit('history'))
    if (!multi) action('crop', t('pictures.crop'), modeIcons.crop, () => edit('crop'), true)
    const more = [
      ...(canAsk && multi
        ? [
            {
              label: t('pictures.replaceInChat'),
              onSelect: () => void askAgent(t('pictures.backgroundPrompt')),
            },
            {
              label: t('pictures.removeInChat'),
              onSelect: () => void askAgent(t('pictures.removeBackgroundPrompt')),
            },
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
              onSelect: reference ? clearReference : useReference,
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
            { label: t('canvas.arrange.tidy'), icon: GridViewIcon, onSelect: tidy },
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
    if (!files.length || busy) return
    setBusy(true)
    try {
      const { prepareSet } = await import('../pictures/picture-actions')
      const pictures = await prepareSet(files)
      const result = await host('artifacts.writePictures', {
        op: 'append',
        id,
        canvas: page,
        pictures,
      })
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
    pageActions && available && onlyPictures && !readOnly
      ? {
          ...pageActions,
          picture: {
            edit: () => edit('select'),
            inline: pictureBoard,
            toChat: pictureBoard ? null : toChat,
            reference:
              reference?.key === selected[0]?.key
                ? { label: t('pictures.clearReference'), onSelect: clearReference }
                : { label: t('pictures.useReference'), onSelect: useReference },
          },
        }
      : pageActions
  return {
    open,
    tools,
    editor,
    pen,
    active: !!editing?.mode || !!expanding,
    focus: editing?.mode
      ? pages.find((p) => p.id === editing.request.items?.[editing.index]?.key)
      : expanding && targets.length === 1
        ? pages.find((p) => p.id === targets[0]?.key)
        : undefined,
    finishPen: () => setPen(null),
    layer,
    available,
    reference,
    actions,
  }
}
