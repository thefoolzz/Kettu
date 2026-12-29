import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown01Icon, ArrowShrink01Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import {
  articleBlocks,
  articleBlockText,
  isArticleChannel,
  projectArticle,
  type ArticleChannelName,
} from '@shared/article'
import type { CommentAnchor } from '@shared/artifact-comments'
import type { ArtifactPlace } from '@shared/artifact-links'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { RUNTIME_VERSION, snippet } from '@shared/artifact-runtime/page-messages'
import type { ArticleReport, ArticleState } from '@shared/artifact-runtime/article-sheet'
import { useDark } from '@renderer/hooks/use-dark'
import { setViewerState, useViewerState, type ViewerMode } from '@renderer/stores/artifact-viewer'
import { ArticleCanvas, PHONE_WIDTH } from './article-canvas'
import { articlePreview } from './article-actions'
import type { CanvasControls } from './canvas-controls'
import type { PlaceAsk, SheetWalk } from './change-walk'
import { useFollowScroll, type AgentFollow } from './agent-follow-model'
import { matchingOpenThread, threadNumbers } from './comment-threads'
import type { DocOutline } from './document-sheet'
import { FrameLink } from './frame-link'
import { useModeKeys } from './mode-keys'
import { OutlineCard } from './outline-card'
import { PageFrame } from './page-frame'
import { framePageUrl, type ShownVersion } from './use-artifact'
import type { ArticleContent } from './use-article'
import { DockButton, DockMenu, ViewerDock, type DockAsk, type DockTool } from './viewer-dock'
import { useShell } from './viewer-shell-context'
import type { BookComments } from './workbook-sheet'

type Preview = ArticleChannelName | null

const noChannels: ArticleChannelName[] = []

export function ArticleSheet({
  id,
  content,
  panel,
  controls,
  url,
  shown,
  title,
  reloads,
  since,
  mode,
  walk,
  asked,
  onAsked,
  focusThread,
  comments,
  onOutline,
  onHere,
  ask,
  onEditCover,
  follow,
}: {
  id: string
  content: ArticleContent | null
  panel: string
  controls: CanvasControls
  url: string
  shown: ShownVersion
  title: string
  reloads: number
  since: number
  mode: ViewerMode
  walk: SheetWalk | null
  asked: PlaceAsk | null
  onAsked: (seq: number) => void
  focusThread: { thread: string; seq: number } | null
  comments: BookComments
  onOutline: (outline: DocOutline | null) => void
  onHere: (place: ArtifactPlace | null) => void
  ask: DockAsk | null
  onEditCover: (() => void) | null
  follow: AgentFollow | null
}) {
  const { t } = useTranslation('artifacts')
  const dark = useDark()
  const { insets, leftCard, tier } = useShell()
  const article = content?.article
  const channels = content?.channels ?? noChannels
  const opened = useViewerState(id, (s) => s.opened)
  const selected = useViewerState(id, (s) => s.selection[0])
  const mobile = tier === 'narrow'
  const preview = articlePreview(channels, opened, selected)
  const canvas = !mobile && preview !== null
  const overview = canvas && !opened
  const covers = useViewerState(id, (s) => s.articleCovers) && preview !== null
  const links = useMemo(
    () =>
      new Map(
        [null, ...channels].map((channel) => [channel, new FrameLink(url.slice(0, -1), () => {})]),
      ),
    [url, channels],
  )
  const link = links.get(preview)!
  useModeKeys(link)
  const setPreview = useCallback(
    (name: Preview) => {
      setViewerState(id, name ? { opened: name, selection: [name] } : { opened: 'base' })
    },
    [id],
  )
  useEffect(() => {
    if (!article) return
    if (isArticleChannel(opened) && !channels.includes(opened)) {
      setViewerState(id, { opened: null, selection: [], articleCovers: false })
    } else if (mode !== 'view' && !mobile && !opened && preview) setPreview(preview)
  }, [id, article, channels, mode, mobile, opened, preview, setPreview])
  const [here, setHere] = useState<string | null>(null)
  const [target, setTarget] = useState<ArticleState['target']>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [draft, setDraft] = useState<CommentAnchor | null>(null)
  const seq = useRef(0)
  const close = useCallback(() => {
    setDraft(null)
    setOpen(null)
  }, [])
  const [previous, setPrevious] = useState(opened)
  if (previous !== opened) {
    setPrevious(opened)
    if (draft) setDraft(null)
    if (!opened && open) setOpen(null)
  }
  const blocks = useMemo(
    () => new Map(article ? articleBlocks(article).map((b) => [b.id, b]) : []),
    [article],
  )
  const rows = useMemo(
    () => (article ? projectArticle(article, preview).filter((row) => !row.hidden) : []),
    [article, preview],
  )
  const go = useCallback(
    (key: string | null, channel?: Preview) => {
      setViewerState(id, { articleCovers: false })
      const name =
        channel !== undefined && (channel === null || channels.includes(channel))
          ? channel
          : rows.some((row) => row.block.id === key)
            ? preview
            : (article &&
                channels.find((c) =>
                  article.channels[c]?.blocks.some(
                    (entry) => 'block' in entry && entry.block.id === key,
                  ),
                )) ||
              null
      setPreview(name)
      setTarget({ seq: ++seq.current, id: key })
    },
    [article, channels, rows, preview, setPreview, id],
  )
  const lastAsk = useRef<number | null>(null)
  useEffect(() => {
    if (!article || !asked || asked.seq === lastAsk.current) return
    const frame = requestAnimationFrame(() => {
      lastAsk.current = asked.seq
      close()
      if (asked.start) {
        setViewerState(id, { opened: null, selection: [] })
        setTarget(null)
        controls.commands?.fitAll()
      } else if (!asked.flash && !asked.open && overview && asked.block) {
        // A block shared by several channels does not identify a phone to open or scroll.
        const projected = channels.some((name) =>
          article.channels[name]?.blocks.some(
            (entry) =>
              !entry.hidden && ('block' in entry ? entry.block.id : entry.blockId) === asked.block,
          ),
        )
        if (!projected) go(asked.block, null)
      } else go(asked.block?.startsWith(':') ? null : (asked.block ?? null), asked.channel)
      onAsked(asked.seq)
    })
    return () => cancelAnimationFrame(frame)
  }, [article, channels, asked, go, close, onAsked, controls, id, overview])
  const threads = comments.threads
  const pins = useMemo(() => {
    const all = threads ?? []
    const numbers = threadNumbers(all)
    return all.flatMap((thread) =>
      thread.anchor.blockId && thread.resolvedAt === null && !thread.anchor.missing
        ? [{ n: numbers.get(thread.id)!, id: thread.anchor.blockId, thread }]
        : [],
    )
  }, [threads])
  const focusSeen = useRef(0)
  useEffect(() => {
    if (!article || !focusThread || focusThread.seq === focusSeen.current) return
    const pin = pins.find((p) => p.thread.id === focusThread.thread)
    if (!pin) return
    const frame = requestAnimationFrame(() => {
      focusSeen.current = focusThread.seq
      setDraft(null)
      setOpen(pin.thread.id)
      go(pin.id)
    })
    return () => cancelAnimationFrame(frame)
  }, [article, focusThread, go, pins])
  const pin = pins.find((p) => p.thread.id === open)
  const active = draft?.blockId ?? pin?.id ?? null
  const writing = follow?.writing.place?.kind === 'block' ? follow.writing.place.id : null
  const reveal = follow?.reveal
  const { revealed, moved } = useFollowScroll(follow)
  const onSight = follow?.onSight
  const followed = useRef('')
  useEffect(() => {
    if (!article || !writing || !reveal || reveal === followed.current) return
    followed.current = reveal
    revealed()
    go(writing)
  }, [article, writing, reveal, go, revealed])
  const { changed, sourceChanged } = useMemo(() => {
    const changes = walk?.changes
    const blocks =
      changes?.kind === 'blocks'
        ? changes.blocks.filter((b) => !b.channel || b.channel === preview)
        : []
    return {
      changed: new Set(blocks.map((b) => b.id)),
      sourceChanged: blocks.filter((b) => b.sourceChanged).map((b) => b.id),
    }
  }, [walk?.changes, preview])
  const headings = useMemo(
    () =>
      rows.flatMap(({ block }, at) =>
        block.type === 'heading'
          ? [
              {
                slug: block.id,
                text: snippet(block.text) || block.id,
                level: block.level,
                at,
                y: 0,
              },
            ]
          : [],
      ),
    [rows],
  )
  const sectionOf = useMemo(() => {
    const sections = new Map<string, string>()
    let section = ''
    for (const { block } of rows) {
      if (block.type === 'heading') section = block.id
      sections.set(block.id, section)
    }
    return sections
  }, [rows])
  const current = sectionOf.get(here ?? '') ?? null
  const writerMarks = useMemo(() => {
    const section = writing && sectionOf.get(writing)
    return section && follow ? new Map([[section, follow.mark]]) : null
  }, [sectionOf, writing, follow])
  const pick = useCallback(
    (index: number) => {
      close()
      go(headings[index]?.slug ?? null, preview)
    },
    [close, go, headings, preview],
  )
  useEffect(() => {
    onOutline(
      !covers && headings.length
        ? {
            sections: headings,
            current: Math.max(
              0,
              headings.findIndex((h) => h.slug === current),
            ),
            go: pick,
          }
        : null,
    )
  }, [onOutline, headings, current, pick, covers])
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const pin of pins) {
      const slug = sectionOf.get(pin.id)
      if (slug) result.set(slug, (result.get(slug) ?? 0) + 1)
    }
    return result
  }, [sectionOf, pins])

  if (draft && mode !== 'comment') setDraft(null)
  if (open && !comments.shown) setOpen(null)
  const src = `${framePageUrl(url, shown)}?theme=${dark ? 'dark' : 'light'}&embedded=1`
  // Carry the last visible block into the new frame without driving a jump on each scroll.
  const [frame, setFrame] = useState<{ src: string; reloads: number; resume: string | null }>({
    src,
    reloads,
    resume: null,
  })
  if (frame.src !== src || frame.reloads !== reloads) setFrame({ src, reloads, resume: here })
  useEffect(() => {
    link.articles((report: ArticleReport) => {
      switch (report.t) {
        case 'preview':
          close()
          setPreview(report.name)
          setTarget({ seq: ++seq.current, id: null })
          return
        case 'sight': {
          const block = blocks.get(report.id)
          if (block && writing === report.id)
            onSight?.(report.sight, snippet(articleBlockText(block)) || block.id)
          return
        }
        case 'here':
          if (report.id && !blocks.has(report.id)) return
          if (report.id !== here && report.id) moved()
          setHere(report.id)
          onHere(report.id ? { kind: 'block', id: report.id } : null)
          return
        case 'landed':
          setTarget((was) => (was?.seq === report.seq ? null : was))
          return
        case 'comment': {
          const block = blocks.get(report.id)
          if (!block || !comments.shown) return
          if (report.n !== undefined) {
            const found = pins.find((p) => p.id === report.id && p.n === report.n)
            if (found) {
              setDraft(null)
              setOpen(found.thread.id)
            }
            return
          }
          if (mode !== 'comment') return
          const anchor: CommentAnchor = {
            version: shown.version,
            path: CONTENT_ENTRIES.article,
            offset: null,
            tag: block.type,
            text: snippet(articleBlockText(block)),
            blockId: block.id,
            page: null,
            missing: false,
          }
          const match = matchingOpenThread(threads ?? [], anchor)
          setOpen(match?.id ?? null)
          setDraft(match ? null : anchor)
        }
      }
    })
    return () => link.articles(null)
  }, [
    link,
    close,
    setPreview,
    blocks,
    onHere,
    mode,
    shown.version,
    threads,
    comments.shown,
    pins,
    here,
    moved,
    writing,
    onSight,
  ])
  useEffect(() => {
    if (!canvas || !opened) return
    link.keys((key) => {
      if (key === 'Escape') setViewerState(id, { opened: null })
      else if (key === 'ArrowLeft' || key === 'ArrowRight') {
        const next = channels[channels.indexOf(preview) + (key === 'ArrowLeft' ? -1 : 1)]
        if (next) setPreview(next)
      }
    })
    return () => link.keys(null)
  }, [link, canvas, channels, opened, id, preview, setPreview])
  useEffect(() => {
    for (const [name, channelLink] of links) {
      const current = name === preview && !overview
      channelLink.post({
        v: RUNTIME_VERSION,
        kind: 'select-article',
        channel: channelLink.channel,
        state: {
          mode: current ? mode : 'view',
          preview: name,
          covers,
          resume: name === preview ? frame.resume : null,
          target: name === preview ? target : null,
          active: current ? active : null,
          writing,
          changed: name === preview && walk?.marking ? [...changed] : [],
          sourceChanged: name === preview && walk?.marking ? sourceChanged : [],
          pins: comments.shown ? pins.map(({ id, n }) => ({ id, n })) : [],
        },
      })
    }
  }, [
    links,
    overview,
    mode,
    covers,
    preview,
    frame.resume,
    target,
    active,
    writing,
    walk?.marking,
    changed,
    sourceChanged,
    comments.shown,
    pins,
  ])
  const render = (name: Preview) => (
    <PageFrame
      key={name ?? 'base'}
      link={links.get(name)}
      url={url}
      src={name ? `${src}&channel=${name}` : src}
      title={name ? `${title} · ${t(`article.${name}`)}` : title}
      reloads={reloads}
      since={since}
      cover={id}
    />
  )
  const show = (name: Preview) => {
    close()
    setTarget(null)
    setPreview(name)
  }
  const back = () => {
    close()
    setTarget(null)
    setViewerState(id, { opened: null })
  }
  const tools: DockTool[] = []
  if (mobile && channels.length) {
    const all = [null, ...channels]
    const name = t(`article.${preview ?? 'base'}`)
    tools.push({
      id: 'channel',
      group: 'pager',
      node: (
        <DockMenu
          label={name}
          icon={ArrowDown01Icon}
          items={all.map((channel) => ({
            label: t(`article.${channel ?? 'base'}`),
            checked: channel === preview,
            onSelect: () => show(channel),
          }))}
        >
          {name}
        </DockMenu>
      ),
    })
  } else if (preview === null && channels.length) {
    tools.push({
      id: 'back',
      group: 'back',
      node: (
        <DockButton label={t('canvas.backToCanvas')} icon={ArrowShrink01Icon} onClick={back}>
          {t('canvas.backToCanvas')}
        </DockButton>
      ),
    })
  }
  return (
    <>
      {canvas ? (
        <ArticleCanvas
          id={id}
          channels={channels}
          panel={panel}
          controls={controls}
          url={url}
          shown={shown}
          title={title}
          reloads={reloads}
          mode={mode}
          ask={covers ? null : ask}
          links={links}
          covers={covers}
          onEditCover={
            covers && overview && onEditCover
              ? (channel) => {
                  show(channel)
                  onEditCover()
                }
              : null
          }
          render={render}
        />
      ) : (
        <>
          <div
            className="k-article-single"
            data-mobile={mobile || undefined}
            style={{ ...insets, maxWidth: mobile ? undefined : PHONE_WIDTH }}
          >
            {render(preview)}
          </div>
          <ViewerDock ask={covers ? null : ask} tools={tools} />
        </>
      )}
      {active && comments.shown && !overview && (
        <div
          className="absolute bottom-16 z-10 mx-auto max-h-[60%] max-w-md overflow-auto rounded-xl bg-popover shadow-menu"
          style={insets}
        >
          {draft
            ? comments.draft(draft, close)
            : pin &&
              comments.thread(pin.thread, pin.n, close, () => {
                setOpen(null)
                setDraft(pin.thread.anchor)
              })}
        </div>
      )}
      {!covers && leftCard?.shown && (
        <OutlineCard
          artifactId={id}
          headings={headings}
          current={current}
          changed={new Set([...changed].map((key) => sectionOf.get(key) ?? key))}
          marking={!!walk?.marking}
          version={shown.version}
          comments={counts}
          writing={writerMarks}
          onPick={(heading) => {
            close()
            go(heading.slug, preview)
            if (leftCard.popped) leftCard.setShown(false)
          }}
        />
      )}
    </>
  )
}
