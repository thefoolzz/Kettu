import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useDefaultLayout, usePanelRef } from 'react-resizable-panels'
import { useStore } from 'zustand'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Film02Icon,
  BlendIcon,
  MusicNote01Icon,
  FolderOpenIcon,
  LayoutGridIcon,
  SidebarRightIcon,
} from '@hugeicons/core-free-icons'
import { VIDEO_RATIOS, videoSize } from '@shared/video'
import { SegmentedControl } from '@renderer/components/segmented-control'
import {
  ResizablePanelGroup,
  ResizableHandle,
  ResizablePanel,
} from '@renderer/components/ui/resizable'
import { layoutStorage } from '@renderer/lib/storage'
import { ViewerSlot } from '../viewer-shell'
import { useShell } from '../viewer-shell-context'
import { useWorkspace } from './context'
import { Choice, Tool } from './controls'
import { shots } from '@shared/video/operations'

export type View = 'story' | 'timeline'
const libraries = {
  media: { icon: FolderOpenIcon, label: 'media' },
  audio: { icon: MusicNote01Icon, label: 'audioLibrary' },
  templates: { icon: LayoutGridIcon, label: 'templates' },
  transitions: { icon: BlendIcon, label: 'transitionLibrary' },
} as const
export type Library = keyof typeof libraries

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
  editing,
  library,
  toggle,
  inspect,
  inspecting,
}: {
  editing: boolean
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
        (Object.keys(libraries) as Library[]).map((key) => {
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
          items={['24', '25', '30', '60']}
          display={(v) => v + ' fps'}
          onChange={(v) => apply({ ...doc, fps: Number(v) as typeof doc.fps })}
        />
      ) : (
        <span className="kv-resolution tabular-nums" title={size.width + ' × ' + size.height}>
          {Math.min(size.width, size.height)}p · {doc.fps} fps
        </span>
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
export function Workbench({ children, timeline }: { children: ReactNode; timeline: ReactNode }) {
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
  const fitTracks = useCallback(() => {
    const root = bottom.current
    const group = root?.parentElement
    const tools = root?.querySelector<HTMLElement>('.kv-tools')
    const strip = root?.querySelector<HTMLElement>('.kv-strip')
    if (!root || !group || !tools || !strip || root.querySelector('[data-dropping]')) return
    const content = tools.offsetHeight + strip.offsetHeight + tools.offsetHeight / 2
    const target = Math.min(content, group.clientHeight * 0.42)
    if (Math.abs(target - root.offsetHeight) > 1) panel.current?.resize(target)
  }, [panel])
  useLayoutEffect(() => {
    const root = bottom.current
    const strip = root?.querySelector('.kv-strip')
    const tools = root?.querySelector('.kv-tools')
    if (!open || !strip || !tools || !root?.parentElement) return
    custom.current ??= savedSize !== undefined
    let frame: number | undefined
    const observer = new ResizeObserver(() => {
      if (frame !== undefined || custom.current) return
      // Resizing the panel changes the player and scroller in the same observer cycle.
      frame = requestAnimationFrame(() => {
        frame = undefined
        if (!custom.current) fitTracks()
      })
    })
    observer.observe(root.parentElement)
    observer.observe(strip)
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
            className="kv-divider"
            aria-label={t('resizeTimeline')}
            onDoubleClick={() => {
              custom.current = false
              fitTracks()
            }}
          />
          <ResizablePanel
            id="timeline"
            minSize="16%"
            defaultSize="38%"
            elementRef={bottom}
            panelRef={panel}
            className="kv-bottom-panel"
          >
            {timeline}
          </ResizablePanel>
        </>
      )}
    </ResizablePanelGroup>
  )
}
