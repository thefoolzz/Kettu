import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ViewerConfig, ViewerView } from '@shared/artifact-types'
import {
  articleChannels,
  articleBlockText,
  isArticleChannel,
  isArticleId,
  isPhotoChannel,
  parseArticle,
  projectArticle,
  type ArticleAsset,
  type ArticleBlock,
  type ArticleChannelName,
  type ArticleDocument,
  type ArticleItem,
} from '@shared/article'
import { postIntro, postTags } from '@shared/article-post'
import { Empty, EmptyDescription, EmptyHeader } from '@renderer/components/ui/empty'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { markReady, remembered } from '../common/boot'
import { SaveNotice } from '../common/content'
import { useContent, type Content } from '../common/use-content'
import { Block, Enlarged, Photo, type Picture } from './blocks'
import { CoverPicker, EntryControls, Glide, OriginalSettings, type Update } from './controls'
import { CoverPreview } from './covers'
import { SocialPost, WechatBar } from './platforms'
import { projectPost } from './project-post'
import { report, scrollToBlock, useDrive, useReadingPosition } from './use-drive'

const presets = {
  xiaohongshu: { label: '3:4', ratio: 3 / 4 },
  douyin: { label: '9:16', ratio: 9 / 16 },
}

function Message({ children }: { children: string }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

export function ArticleViewer({ config, view }: { config: ViewerConfig; view: ViewerView }) {
  const { t } = useTranslation('viewers')
  const content = useContent(config)
  const parsed = useMemo(
    () => (content.text === null ? null : parseArticle(content.text)),
    [content.text],
  )
  useEffect(() => {
    if (view !== 'normal' && (parsed || content.failed)) void markReady()
  }, [parsed, content.failed, view])
  if (content.failed) return <Message>{t('load.failed')}</Message>
  if (!parsed)
    return (
      <div className="mx-auto grid max-w-lg gap-5 p-8" aria-busy="true">
        <Skeleton className="h-10 w-3/4" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="aspect-video w-full" />
      </div>
    )
  if ('problems' in parsed)
    return <Message>{t('load.invalid', { reason: parsed.problems[0] })}</Message>
  if (view === 'thumbnail') {
    const card = params.get('card')
    if (card && isPhotoChannel(startChannel)) {
      const item = projectArticle(parsed.article, startChannel).find(
        ({ hidden, block }) => !hidden && block.type === 'card' && block.id === card,
      )
      if (!item) return null
      return (
        <main
          className="article article-card-shot"
          data-phone=""
          data-visual=""
          data-preview={startChannel}
          data-theme-id={parsed.article.theme.id}
        >
          <div className="post-slide" data-card={card}>
            <div className="article-row" data-type="card" data-style={item.style}>
              <div className="article-block">
                <Block item={item} assets={new Map()} picture={() => null} />
              </div>
            </div>
          </div>
        </main>
      )
    }
    return <Thumbnail article={parsed.article} />
  }
  return <Reader article={parsed.article} content={content} print={view === 'print'} />
}

function pictures(block: ArticleBlock) {
  return block.type === 'image' ? [block.assetId] : block.type === 'gallery' ? block.assetIds : []
}

function Thumbnail({ article }: { article: ArticleDocument }) {
  const { t } = useTranslation('viewers')
  const cover = article.metadata.coverAssetId ?? article.blocks.flatMap(pictures)[0]
  const asset = article.assets.find((a) => a.id === cover)
  return (
    <main className="article article-thumb" data-theme-id={article.theme.id}>
      {asset && <Photo asset={asset} cover />}
      <header>
        <h1>{article.metadata.title || t('article.untitled')}</h1>
        <p>{article.metadata.summary || article.blocks.map(articleBlockText).find(Boolean)}</p>
      </header>
    </main>
  )
}

const params = new URLSearchParams(location.search)
const embedded = params.has('embedded')
const requested = params.get('block')
const startChannel = params.get('channel')
const bookmark = 'kettu-article-position'
const blockNode = (id: string) => document.getElementById(`article-block-${id}`)

function Reader({
  article,
  content,
  print,
}: {
  article: ArticleDocument
  content: Content
  print: boolean
}) {
  const { t } = useTranslation('viewers')
  const drive = useDrive()
  const [local, setLocal] = useState<ArticleChannelName | null>(
    isArticleChannel(startChannel) ? startChannel : null,
  )
  const requestedChannel = drive ? drive.preview : local
  const preview =
    requestedChannel && article.channels[requestedChannel]?.blocks.length ? requestedChannel : null
  const current = preview ? article.channels[preview] : null
  const preset = isPhotoChannel(preview) ? presets[preview] : null
  const title = current?.title.trim() || article.metadata.title.trim()
  const summary = current?.summary ?? article.metadata.summary
  const tags = postTags(current?.tags ?? article.metadata.tags ?? [])
  const cover = current?.coverAssetId ?? article.metadata.coverAssetId
  const rows = useMemo(() => projectArticle(article, preview), [article, preview])
  const assets = useMemo(() => new Map(article.assets.map((a) => [a.id, a])), [article])
  const editing = drive?.mode === 'edit'
  const commenting = drive?.mode === 'comment'
  const covers = !!(drive?.covers && preview && !commenting && !print)
  const editingBody = editing && !covers
  const reading = embedded && !print && !editingBody
  const [zoom, setZoom] = useState<ArticleAsset | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [lost, setLost] = useState<string | null>(null)
  const [ratios, setRatios] = useState(new Map<string, number>())
  const pins = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const { id, n } of drive?.pins ?? []) {
      const list = map.get(id) ?? []
      list.push(n)
      map.set(id, list)
    }
    return map
  }, [drive?.pins])
  const changed = useMemo(() => new Set(drive?.changed), [drive?.changed])
  const sourceChanged = useMemo(() => new Set(drive?.sourceChanged), [drive?.sourceChanged])
  const target = drive?.target
  const seen = useRef<number | null>(null)
  const initialized = useRef(false)
  useEffect(() => {
    if (!drive || initialized.current) return
    initialized.current = true
    const resume = drive.resume && !drive.target ? blockNode(drive.resume) : null
    if (resume) scrollToBlock(resume)
  }, [drive])
  useReadingPosition(!!drive && !covers, rows, drive?.writing ?? null, reading)
  function goTo(id: string | null) {
    const node = id ? blockNode(id) : null
    setLost(node ? null : id)
    setFocused(node ? id : null)
    if (node) scrollToBlock(node)
    else window.scrollTo(0, 0)
  }
  useEffect(() => {
    if (!target || seen.current === target.seq) return
    seen.current = target.seq
    goTo(target.id)
    report({ t: 'landed', seq: target.seq })
  }, [target])
  useEffect(() => {
    if (print || window !== window.parent) return
    const frame = requestAnimationFrame(() => {
      if (isArticleId(requested)) goTo(requested)
      else if (!startChannel) {
        const saved = remembered.get(bookmark)
        if (saved && blockNode(saved)) goTo(saved)
      }
    })
    const keep = () => {
      const first = [...document.querySelectorAll<HTMLElement>('[data-article-block]')].find(
        (el) => el.getBoundingClientRect().bottom > 0,
      )
      remembered.set(bookmark, window.scrollY ? (first?.dataset.articleBlock ?? '') : '')
    }
    window.addEventListener('pagehide', keep)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pagehide', keep)
    }
  }, [print])
  const switchTo = (name: ArticleChannelName | null) => {
    setZoom(null)
    if (drive) report({ t: 'preview', name })
    else {
      setLocal(name)
      goTo(null)
    }
  }
  const update: Update = (apply) => {
    if (!editing || !content.head || content.status.kind === 'saving') return
    const copy = structuredClone(article)
    apply(copy)
    void content.save(JSON.stringify(copy, null, 2))
  }
  const picture: Picture = (id, alt, cover) => {
    const asset = assets.get(id)!
    return (
      <Photo
        key={asset.path}
        asset={asset}
        alt={alt}
        cover={cover}
        eager={print}
        expand={print || (commenting && !cover) ? undefined : setZoom}
        check={(asset, ratio) =>
          setRatios((was) =>
            was.get(asset.id) === ratio ? was : new Map(was).set(asset.id, ratio),
          )
        }
      />
    )
  }
  const visible = rows.filter((row) => !row.hidden)
  const headline = title || t('article.untitled')
  const intro = reading ? postIntro(visible, summary) : summary
  const wechat = reading && preview === 'wechat'
  // The push and share pictures are not part of the WeChat text. Only explicit image blocks are.
  const headerCover =
    cover &&
    preview !== 'wechat' &&
    !editingBody &&
    !visible.some(({ block }) => pictures(block).includes(cover))
      ? cover
      : undefined
  const topics = tags.length > 0 && (
    <footer>
      {tags.map((tag, i) => (
        <span key={i}>{tag}</span>
      ))}
    </footer>
  )
  const outline = visible.filter(({ block }) => block.type === 'heading')
  const issues: { text: string; id: string | null }[] = []
  const issue = (text: string, id: string | null = null) => issues.push({ text, id })
  if (preview && !title) issue(t('article.noTitle'))
  if (
    preset &&
    !cover &&
    !visible.some(({ block }) => block.type === 'card' || pictures(block).length)
  )
    issue(t('article.noPicture'))
  const check = (id: string, at: string | null, cropped: boolean) => {
    const ratio = ratios.get(id)
    if (ratio === 0) issue(t('article.missingImage', { id }), at)
    else if (ratio && preset && cropped && Math.abs(ratio / preset.ratio - 1) > 0.05)
      issue(t('article.crop', { ratio: preset.label }), at)
  }
  if (cover) check(cover, null, true)
  for (const { block } of visible) {
    if (block.type === 'gallery' && !block.assetIds.length) issue(t('article.noPicture'), block.id)
    else if (block.type !== 'divider' && !articleBlockText(block).trim())
      issue(t('article.noContent'), block.id)
    if (block.type === 'code' && preset) issue(t('article.plainCode'), block.id)
    for (const id of pictures(block)) check(id, block.id, block.type === 'image')
  }

  function row(item: ArticleItem, index: number, media?: ReactNode, anchor = true) {
    const { block, style, hidden } = item
    if (hidden && !editingBody) return null
    const id = block.id
    const name = articleBlockText(block).slice(0, 80) || id
    const marked = drive?.active === id || focused === id
    return (
      <div
        key={id}
        id={anchor ? `article-block-${id}` : undefined}
        className="article-row"
        data-article-block={anchor ? id : undefined}
        data-active={marked || undefined}
        data-type={block.type}
        data-style={style}
      >
        {!hidden && (
          <div className="article-block">
            {media ?? <Block item={item} picture={picture} assets={assets} />}
            {commenting && (
              <button
                className="article-hit"
                type="button"
                aria-label={t('article.comment', { name })}
                onClick={() => report({ t: 'comment', id })}
              />
            )}
            <div className="article-pins">
              {changed.has(id) && (
                <small>
                  {t(sourceChanged.has(id) ? 'article.sourceChanged' : 'article.changed')}
                </small>
              )}
              {drive?.writing === id && <small>{t('article.writing')}</small>}
              {pins.get(id)?.map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={t('article.pin', { number: n })}
                  onClick={() => report({ t: 'comment', id, n })}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
        {editingBody && preview && (
          <EntryControls
            item={item}
            preview={preview}
            article={article}
            index={index}
            update={update}
            busy={content.head === null || content.status.kind === 'saving'}
          />
        )}
      </div>
    )
  }
  const post = reading && preset ? projectPost(visible, cover, assets, picture, row) : null
  const social = post && post.slides.length > 0
  const first = post?.slides[0]
  const coverImage = first?.asset ?? cover

  return (
    <main
      className="article"
      data-theme-id={article.theme.id}
      data-preview={preview ?? 'base'}
      data-visual={preset ? '' : undefined}
      data-embedded={embedded ? '' : undefined}
      data-print={print ? '' : undefined}
      data-phone={social || wechat ? '' : undefined}
      data-covers={covers || undefined}
    >
      {!print && (!embedded || (editingBody && !preview)) && (
        <div className="article-toolbar">
          {!embedded && (
            <nav aria-label={t('article.preview')}>
              <Glide>
                {[null, ...articleChannels(article)].map((name) => (
                  <button
                    type="button"
                    key={name ?? 'base'}
                    aria-pressed={preview === name}
                    onClick={() => switchTo(name)}
                  >
                    {t(`article.${name ?? 'base'}`)}
                  </button>
                ))}
              </Glide>
            </nav>
          )}
          {editingBody && !preview && (
            <OriginalSettings article={article} content={content} update={update} />
          )}
        </div>
      )}
      {/* Keep the reader mounted when comparing covers so each phone retains its own slide and scroll. */}
      <div className="article-page" inert={covers}>
        {lost && (
          <div role="status" className="article-error">
            {t('article.missing', { id: lost })}
          </div>
        )}
        {social ? (
          <SocialPost
            reel={preview === 'douyin'}
            author={article.metadata.author}
            title={headline}
            summary={intro}
            topics={topics}
            slides={post.slides}
            text={post.text}
            reveal={commenting || !!drive?.active || !!focused}
          />
        ) : (
          <>
            {wechat && <WechatBar author={article.metadata.author} />}
            <header data-photo={headerCover ? '' : undefined}>
              {preset && headerCover && picture(headerCover, title, true)}
              <div className="article-heading">
                <h1>{headline}</h1>
                {article.metadata.author && (
                  <address>
                    {preview === 'douyin' && !article.metadata.author.startsWith('@') ? '@' : ''}
                    {article.metadata.author}
                  </address>
                )}
                {intro && <p>{intro}</p>}
                {preset && topics}
              </div>
              {!preset && headerCover && picture(headerCover, title, true)}
            </header>
            {!print && (!embedded || editing) && (
              <div className="article-meta">
                {!embedded && !!outline.length && (
                  <details>
                    <summary>{t('article.outline')}</summary>
                    <Glide>
                      {outline.map(({ block }) => (
                        <button
                          key={block.id}
                          type="button"
                          onClick={(event) => {
                            event.currentTarget.closest('details')!.open = false
                            goTo(block.id)
                          }}
                        >
                          {articleBlockText(block)}
                        </button>
                      ))}
                    </Glide>
                  </details>
                )}
                {!!issues.length && (
                  <details>
                    <summary>{t('article.checks', { count: issues.length })}</summary>
                    <Glide>
                      {issues.map(({ text, id }, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={(event) => {
                            event.currentTarget.closest('details')!.open = false
                            goTo(id)
                          }}
                        >
                          {id ? `${id} · ` : ''}
                          {text}
                        </button>
                      ))}
                    </Glide>
                  </details>
                )}
              </div>
            )}
            <article>
              {!visible.length && (
                <Message>{t(preview ? 'article.emptyPreview' : 'article.empty')}</Message>
              )}
              {rows.map((item, index) => row(item, index))}
            </article>
            {!preset && topics}
          </>
        )}
      </div>
      {covers && preview && (
        <CoverPreview
          channel={preview}
          title={headline}
          summary={summary}
          author={article.metadata.author}
          image={
            coverImage ? (
              picture(coverImage, undefined, true)
            ) : first?.card ? (
              <div data-type="card" data-style={first.card.style}>
                <div className="article-block">
                  <Block item={first.card} picture={picture} assets={assets} />
                </div>
              </div>
            ) : null
          }
        >
          {editing && (
            <CoverPicker article={article} preview={preview} content={content} update={update} />
          )}
        </CoverPreview>
      )}
      {zoom && <Enlarged asset={zoom} close={() => setZoom(null)} />}
      <SaveNotice status={content.status} onDismiss={content.dismiss} />
    </main>
  )
}
