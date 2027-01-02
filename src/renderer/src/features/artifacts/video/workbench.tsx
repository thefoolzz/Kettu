import {
  type ComponentProps,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useDefaultLayout, usePanelRef } from 'react-resizable-panels'
import { useStore } from 'zustand'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Film02Icon,
  BlendIcon,
  MusicNote01Icon,
  MagicWand01Icon,
  TextIcon,
  FilterIcon,
  FolderOpenIcon,
  LayoutGridIcon,
  SidebarRightIcon,
  ArrowDown01Icon,
  Layers01Icon,
} from '@hugeicons/core-free-icons'
import { VIDEO_FPS, VIDEO_RATIOS, videoSize } from '@shared/video'
import { SegmentedControl } from '@renderer/components/segmented-control'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@renderer/components/ui/dropdown-menu'
import {
  ResizablePanelGroup,
  ResizableHandle,
  ResizablePanel,
} from '@renderer/components/ui/resizable'
import { layoutStorage, removeKey } from '@renderer/lib/storage'
import { ViewerSlot } from '../viewer-shell'
import { Timeline } from './timeline'
import { useShell } from '../viewer-shell-context'
import { useWorkspace } from './context'
import { Choice, Tool } from './controls'
import { shots } from '@shared/video/operations'

export type View = 'story' | 'timeline'
const libraries = {
  media: { icon: FolderOpenIcon, label: 'media' },
  audio: { icon: MusicNote01Icon, label: 'audioLibrary' },
  text: { icon: TextIcon, label: 'titlesLibrary' },
  effects: { icon: MagicWand01Icon, label: 'effectsLibrary' },
  transitions: { icon: BlendIcon, label: 'transitionLibrary' },
  filters: { icon: FilterIcon, label: 'filtersLibrary' },
  templates: { icon: LayoutGridIcon, label: 'templates' },
} as const
export type Library = keyof typeof libraries
const libraryKeys = Object.keys(libraries) as Library[]

export function VideoToolbar({
  editing,
  view,
  choose,
  children,
}: {
  editing: boolean
  view: View
  choose: (view: View) => void
  children: ReactNode
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { targets } = useShell()
  const modes = editing && (
    <SegmentedControl<View>
      size="small"
      aria-label={t('edit')}
      segments={(['timeline', 'story'] as const).map((value) => ({
        value,
        label: (
          <span className="kv-mode">
            <HugeiconsIcon
              icon={value === 'timeline' ? Film02Icon : LayoutGridIcon}
              size={15}
              strokeWidth={1.9}
            />
            {t(value)}
          </span>
        ),
      }))}
      value={view}
      onChange={choose}
    />
  )
  return (
    <>
      {targets.videoModes && <ViewerSlot slot="videoModes">{modes}</ViewerSlot>}
      {targets.videoActions && <ViewerSlot slot="videoActions">{children}</ViewerSlot>}
      {((editing && !targets.videoModes) || !targets.videoActions) && (
        <div className="kv-top">
          {!targets.videoModes && modes}
          <span className="flex-1" />
          {!targets.videoActions && children}
        </div>
      )}
    </>
  )
}

function CurrentShot() {
  const { doc, play } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const list = useMemo(() => shots(doc), [doc])
  const active = useStore(play.store, ({ frame }) =>
    list.findLastIndex((s) => s.start <= frame && frame < s.end),
  )
  if (active < 0) return null
  const shot = list[active].first
  const name = shot.scene?.title || shot.prompt || doc.assets.find((a) => a.id === shot.asset)?.name
  return (
    <span className="kv-current-shot truncate tabular-nums" title={name}>
      {t('shot', { n: active + 1 })}
      {name && <span className="kv-current-name"> · {name}</span>}
    </span>
  )
}

export function StageBar({
  tools,
  editing,
  library,
  toggle,
  inspect,
  inspecting,
}: {
  editing: boolean
  tools?: ReactNode
  library: Library | null
  toggle: (value: Library) => void
  inspect?: () => void
  inspecting: boolean
}) {
  const { doc, selected, apply } = useWorkspace()
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const size = videoSize(doc.ratio)
  return (
    <header className="kv-stage-bar">
      {editing &&
        libraryKeys.map((key) => {
          const { icon, label } = libraries[key]
          return (
            <Tool
              key={key}
              icon={icon}
              label={t(label)}
              active={library === key}
              action={() => toggle(key)}
            >
              <span className="kv-stage-word">{t(label)}</span>
            </Tool>
          )
        })}
      {editing && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button size="sm" variant="ghost" className="kv-library-menu" />}
            aria-label={t('editorTools')}
          >
            <HugeiconsIcon
              icon={library ? libraries[library].icon : Layers01Icon}
              strokeWidth={1.9}
              className="size-4"
            />
            <span className="truncate">
              {t(library ? libraries[library].label : 'editorTools')}
            </span>
            <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={1.9} className="size-3" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {libraryKeys.map((key) => (
              <DropdownMenuItem
                key={key}
                aria-current={library === key || undefined}
                onClick={() => toggle(key)}
              >
                <HugeiconsIcon icon={libraries[key].icon} strokeWidth={1.9} className="size-4" />
                {t(libraries[key].label)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!editing && <b>{t('player')}</b>}
      <CurrentShot />
      <span className="flex-1" />
      {editing ? (
        <Choice
          label={t('ratio')}
          value={doc.ratio}
          items={VIDEO_RATIOS}
          onChange={(ratio) => apply({ ...doc, ratio })}
        />
      ) : (
        <span className="tabular-nums">{doc.ratio}</span>
      )}
      {editing && !doc.clips.length ? (
        <Choice
          label={t('fps')}
          disabled={doc.assets.some((item) => item.frames !== undefined)}
          value={String(doc.fps)}
          items={VIDEO_FPS.map(String)}
          display={(v) => v + ' fps'}
          onChange={(v) => apply({ ...doc, fps: Number(v) as typeof doc.fps })}
        />
      ) : (
        (tools ?? (
          <span className="kv-resolution tabular-nums" title={size.width + ' × ' + size.height}>
            {Math.min(size.width, size.height)}p · {doc.fps} fps
          </span>
        ))
      )}
      {inspect && (
        <Tool
          icon={SidebarRightIcon}
          label={t('props')}
          active={inspecting}
          disabled={!selected}
          action={inspect}
        />
      )}
    </header>
  )
}

/** Keep the player mounted while the timeline folds away for the storyboard or chat preview. */
export function Workbench({
  children,
  timeline,
}: {
  children: ReactNode
  timeline: false | Omit<ComponentProps<typeof Timeline>, 'fitHeight'>
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const panel = usePanelRef()
  const bottom = useRef<HTMLDivElement>(null)
  const layout = useDefaultLayout({
    id: 'video-workbench',
    panelIds: timeline ? ['player', 'timeline'] : ['player'],
    storage: layoutStorage,
    onlySaveAfterUserInteractions: true,
  })
  const open = !!timeline
  const savedSize = layout.defaultLayout?.timeline
  const custom = useRef<boolean | undefined>(undefined)
  const [minimum, setMinimum] = useState<number>()
  const [maximum, setMaximum] = useState<number>()
  const fitTracks = useCallback(() => {
    const root = bottom.current
    const group = root?.parentElement
    const tools = root?.querySelector<HTMLElement>('.kv-tools')
    const strip = root?.querySelector<HTMLElement>('.kv-strip')
    const viewport = strip?.parentElement
    const ruler = strip?.querySelector<HTMLElement>('.kv-ruler')
    const main = strip?.querySelector<HTMLElement>('[data-track="main"]')
    if (!root || !group || !tools || !strip || !viewport || !ruler || !main) return
    if (!group.clientHeight || root.querySelector('[data-dropping]')) return
    // Even a saved split has to fit the toolbar, sticky ruler and a whole video lane.
    const scrollbar = viewport.offsetHeight - viewport.clientHeight
    const controls = tools.offsetHeight + scrollbar
    const space = group.clientHeight - (group.querySelector('.kv-divider')?.clientHeight ?? 0)
    const floor = Math.min(
      controls + ruler.offsetHeight + main.offsetHeight,
      Math.floor(space * 0.6),
    )
    // Stacked tools need room for the player controls, the shot strip and their own actions.
    const center = group.querySelector('.kv-center')
    const stacked = center && getComputedStyle(center).flexDirection.startsWith('column')
    const ceiling =
      stacked || center?.querySelector('.kv-template-view')
        ? Math.max(floor, space - 8 * ruler.offsetHeight)
        : undefined
    setMinimum(floor)
    setMaximum(ceiling)
    if (custom.current || group.querySelector('[data-separator="active"]')) return
    // End the viewport on a lane boundary where possible. Let taller layouts breathe.
    const content = controls + strip.offsetHeight
    const limit = Math.max(floor, Math.min(ceiling ?? space, Math.floor(space / 2)))
    let target = Math.min(content + tools.offsetHeight / 2, space * 0.42)
    if (content > limit) {
      const lanes = strip.querySelectorAll<HTMLElement>('.kv-row')
      const last = Array.from(lanes).findLast(
        (lane) => controls + lane.offsetTop + lane.offsetHeight <= limit,
      )
      target = last ? controls + last.offsetTop + last.offsetHeight : floor
    } else target = Math.max(content, target)
    target = Math.max(floor, target)
    if (Math.abs(target - root.offsetHeight) > 1) panel.current?.resize(target)
  }, [panel])
  function fitHeight() {
    custom.current = false
    removeKey('react-resizable-panels:video-workbench:player:timeline')
    fitTracks()
  }
  useLayoutEffect(() => {
    const root = bottom.current
    const strip = root?.querySelector('.kv-strip')
    const tools = root?.querySelector('.kv-tools')
    const main = strip?.querySelector('[data-track="main"]')
    if (!open || !strip?.parentElement || !main || !tools || !root?.parentElement) return
    custom.current ??= savedSize !== undefined
    let frame: number | undefined
    const observer = new ResizeObserver(() => {
      if (frame !== undefined) return
      // Resizing the panel changes the player and scroller in the same observer cycle.
      frame = requestAnimationFrame(() => {
        frame = undefined
        fitTracks()
      })
    })
    observer.observe(root.parentElement)
    const viewer = root.parentElement.querySelector('.kv-viewer')
    if (viewer) observer.observe(viewer)
    observer.observe(strip)
    observer.observe(strip.parentElement)
    observer.observe(main)
    observer.observe(tools)
    return () => {
      observer.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [open, savedSize, fitTracks])
  return (
    <ResizablePanelGroup
      className="kv-group"
      orientation="vertical"
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={(sizes, meta) => {
        if (meta.isUserInteraction) custom.current = true
        layout.onLayoutChanged(sizes, meta)
      }}
    >
      <ResizablePanel id="player" minSize="34%" className="kv-main-panel">
        <div className="kv-center">{children}</div>
      </ResizablePanel>
      {timeline && (
        <>
          <ResizableHandle
            withHandle
            disableDoubleClick
            className="kv-divider"
            aria-label={t('resizeTimeline')}
            title={t('fitHeight')}
            onDoubleClick={fitHeight}
          />
          <ResizablePanel
            id="timeline"
            minSize={minimum}
            maxSize={maximum}
            defaultSize="38%"
            elementRef={bottom}
            panelRef={panel}
            className="kv-bottom-panel"
          >
            <Timeline {...timeline} fitHeight={fitHeight} />
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  )
}
