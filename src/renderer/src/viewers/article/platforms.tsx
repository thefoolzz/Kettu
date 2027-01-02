import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Add01Icon,
  ArrowLeft01Icon,
  AtIcon,
  BubbleChatIcon,
  Cancel01Icon,
  FavouriteIcon,
  Image01Icon,
  MoreHorizontalIcon,
  PencilEdit01Icon,
  Search01Icon,
  SentIcon,
  SmileIcon,
  StarIcon,
  ThumbsUpIcon,
  UserIcon,
} from '@hugeicons/core-free-icons'
import { RUNTIME_VERSION } from '@shared/artifact-capabilities'
import type { Slide } from './project-post'

function Glyph({ icon, size = 23 }: { icon: typeof StarIcon; size?: number }) {
  return <HugeiconsIcon icon={icon} size={size} strokeWidth={1.9} />
}

export function Avatar({ author }: { author?: string }) {
  const initial = [...(author?.replace(/^@/, '').trim() ?? '')][0]
  return <span className="post-avatar">{initial || <Glyph icon={UserIcon} size={18} />}</span>
}

// These are part of the local reading mockup, not controls for a signed-in account.
export function WechatBar({ author }: { author?: string }) {
  return (
    <>
      <div className="post-nav" aria-hidden="true">
        <Glyph icon={Cancel01Icon} size={21} />
        <Glyph icon={MoreHorizontalIcon} />
      </div>
      <div className="post-bottom" aria-hidden="true">
        <Avatar author={author} />
        <span className="post-name">{author}</span>
        <Glyph icon={ThumbsUpIcon} />
        <Glyph icon={SentIcon} />
        <Glyph icon={FavouriteIcon} />
      </div>
    </>
  )
}

function NoteBar({ author }: { author?: string }) {
  const { t } = useTranslation('viewers')
  return (
    <div className="post-nav">
      <Glyph icon={ArrowLeft01Icon} size={26} />
      <Avatar author={author} />
      <address className="post-name">{author}</address>
      {author && (
        <span aria-hidden="true" className="post-follow">
          {t('article.follow')}
        </span>
      )}
      <Glyph icon={SentIcon} />
    </div>
  )
}

function ReelRail({ author }: { author?: string }) {
  return (
    <div className="post-rail" aria-hidden="true">
      <div className="post-profile">
        <Avatar author={author} />
        {author && (
          <span className="post-profile-add">
            <Glyph icon={Add01Icon} size={15} />
          </span>
        )}
      </div>
      <Glyph icon={FavouriteIcon} size={31} />
      <Glyph icon={BubbleChatIcon} size={31} />
      <Glyph icon={StarIcon} size={31} />
      <Glyph icon={SentIcon} size={30} />
    </div>
  )
}

function ReplyBar({ reel }: { reel: boolean }) {
  const { t } = useTranslation('viewers')
  return (
    <div className="post-bottom" aria-hidden="true">
      <div className="post-reply">
        {!reel && <Glyph icon={PencilEdit01Icon} size={16} />}
        <span>{t('article.replyPlaceholder')}</span>
        {reel && (
          <>
            <Glyph icon={Image01Icon} />
            <Glyph icon={AtIcon} />
            <Glyph icon={SmileIcon} />
          </>
        )}
      </div>
      {!reel && (
        <>
          <Glyph icon={FavouriteIcon} size={25} />
          <Glyph icon={StarIcon} size={25} />
          <Glyph icon={BubbleChatIcon} size={25} />
        </>
      )}
    </div>
  )
}

function Album({ slides, reel }: { slides: Slide[]; reel: boolean }) {
  const { t } = useTranslation('viewers')
  const strip = useRef<HTMLDivElement>(null)
  const [index, setIndex] = useState(0)
  const total = slides.length
  const current = Math.min(index, total - 1)
  // The canvas intercepts trackpad gestures outside of a focused phone. Advance once per swipe.
  useEffect(() => {
    if (total < 2 || window.parent === window) return
    let last = 0
    let delta = 0
    const move = (event: MessageEvent) => {
      const msg = event.data
      if (
        event.source !== window.parent ||
        msg?.v !== RUNTIME_VERSION ||
        msg.kind !== 'select-scroll'
      )
        return
      if (!Number.isFinite(msg.dx) || Math.abs(msg.dx) <= Math.abs(msg.dy)) return
      const node = strip.current
      if (!node || node.getBoundingClientRect().bottom <= 0) return
      if (event.timeStamp - last > 150) delta = 0
      last = event.timeStamp
      if (Math.abs(delta) >= 32) return
      delta += msg.dx
      if (Math.abs(delta) >= 32) node.scrollBy({ left: Math.sign(delta) * node.clientWidth })
    }
    window.addEventListener('message', move)
    return () => window.removeEventListener('message', move)
  }, [total])
  const first = Math.max(0, Math.min(current - 3, total - 7))
  return (
    <div className="post-album">
      <div
        className="post-strip"
        ref={strip}
        onScroll={({ currentTarget: el }) => setIndex(Math.round(el.scrollLeft / el.clientWidth))}
      >
        {slides.map(({ content, card }, i) => (
          <div className="post-slide" key={i} data-theme={card ? 'light' : undefined}>
            {content}
          </div>
        ))}
      </div>
      {total > 1 && (
        <>
          <span className="post-count" aria-live="polite">
            {current + 1}/{total}
          </span>
          <div className="post-pagination">
            {slides.slice(first, first + 7).map((_, i) => {
              const at = first + i
              const label = t('article.photoPosition', { index: at + 1, total })
              return (
                <button
                  key={at}
                  type="button"
                  aria-label={label}
                  title={label}
                  aria-current={current === at || undefined}
                  onClick={() => {
                    const node = strip.current!
                    node.scrollTo({ left: at * node.clientWidth })
                  }}
                />
              )
            })}
          </div>
        </>
      )}
      {!reel && slides[current]?.caption && <figcaption>{slides[current].caption}</figcaption>}
      {reel && slides[current]?.caption && (
        <div className="post-image-caption">{slides[current].caption}</div>
      )}
    </div>
  )
}

function ReelCopy({ children, reveal }: { children: ReactNode; reveal: boolean }) {
  const { t } = useTranslation('viewers')
  const text = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    const el = text.current!
    const resize = new ResizeObserver(() => {
      const line = parseFloat(getComputedStyle(el).lineHeight)
      setLong(el.scrollHeight > Math.ceil(line * 3))
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  const open = reveal || expanded
  return (
    <div className="post-copy" data-expanded={open || undefined}>
      <div className="post-text" ref={text}>
        {children}
      </div>
      {long && !reveal && (
        <button type="button" aria-expanded={open} onClick={() => setExpanded(!open)}>
          {t(open ? 'article.collapseCaption' : 'article.expandCaption')}
        </button>
      )}
    </div>
  )
}

export function SocialPost({
  reel,
  author,
  title,
  summary,
  slides,
  text,
  topics,
  reveal,
}: {
  reel: boolean
  author?: string
  title: string
  summary: string
  slides: Slide[]
  text: ReactNode[]
  topics: ReactNode
  reveal: boolean
}) {
  const copy = (
    <>
      <h1>{title}</h1>
      {summary && <p>{summary}</p>}
      {!!text.length && <article>{text}</article>}
    </>
  )
  if (!reel)
    return (
      <>
        <NoteBar author={author} />
        <Album slides={slides} reel={false} />
        <div className="post-copy">
          {copy}
          {topics}
        </div>
        <ReplyBar reel={false} />
      </>
    )
  return (
    <>
      <div className="post-nav" aria-hidden="true">
        <Glyph icon={ArrowLeft01Icon} size={26} />
        <Glyph icon={Search01Icon} />
      </div>
      <div className="post-stage">
        <Album slides={slides} reel />
        <ReelRail author={author} />
        <div className="post-caption">
          {author && <address>@{author.replace(/^@/, '')}</address>}
          <ReelCopy reveal={reveal}>{copy}</ReelCopy>
          {topics}
        </div>
      </div>
      <ReplyBar reel />
    </>
  )
}
