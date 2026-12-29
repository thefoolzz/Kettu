import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { HugeiconsIcon } from '@hugeicons/react'
import { FavouriteIcon, Image01Icon } from '@hugeicons/core-free-icons'
import type { ArticleChannelName } from '@shared/article'
import { Avatar } from './platforms'
import './covers.css'

export function CoverPreview({
  channel,
  title,
  summary,
  author,
  image,
  children,
}: {
  channel: ArticleChannelName
  title: string
  summary: string
  author?: string
  image: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation('viewers')
  const media = image ?? (
    <span className="cover-empty">
      <HugeiconsIcon icon={Image01Icon} size={24} strokeWidth={1.9} />
      {t('article.noCover')}
    </span>
  )
  const byline = author && (
    <div className="cover-author">
      <Avatar author={author} />
      <span className="post-name">{author}</span>
    </div>
  )
  const label = (name: string, ratio: string) => (
    <div className="cover-label">
      <strong>{name}</strong>
      <span>{ratio}</span>
    </div>
  )
  return (
    <div className="article-covers" aria-label={t('article.cover')}>
      <div className="cover-stage">
        {channel === 'wechat' ? (
          <div className="cover-wechat">
            {label(t('article.push'), '2.35:1')}
            <section className="cover-push">
              {byline}
              <div className="cover-media">{media}</div>
              <h2>{title}</h2>
            </section>
            {label(t('article.shareCard'), '1:1')}
            <section className="cover-share">
              <h2>{title}</h2>
              <div className="cover-share-summary">
                <p>{summary}</p>
                <div className="cover-media">{media}</div>
              </div>
              {byline}
            </section>
          </div>
        ) : channel === 'xiaohongshu' ? (
          <div className="cover-note">
            {label(t('article.feed'), '3:4')}
            <section>
              <div className="cover-media">{media}</div>
              <h2>{title}</h2>
              <div className="cover-note-foot">
                {byline}
                <HugeiconsIcon icon={FavouriteIcon} size={19} strokeWidth={1.9} aria-hidden />
              </div>
            </section>
          </div>
        ) : channel === 'douyin' ? (
          <div className="cover-reel">
            {label(t('article.vertical'), '9:16')}
            <section>
              <div className="cover-media">{media}</div>
              <div className="cover-caption">
                {author && <strong>@{author.replace(/^@/, '')}</strong>}
                <h2>{title}</h2>
              </div>
            </section>
          </div>
        ) : (
          <div className="cover-note">
            <strong>{t(`article.${channel}`)}</strong>
            <section>
              <div className="cover-media">{media}</div>
              <h2>{title}</h2>
              {byline}
            </section>
          </div>
        )}
      </div>
      {children}
    </div>
  )
}
