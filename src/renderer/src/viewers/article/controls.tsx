import { useEffect, useRef, type ReactNode } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, RotateLeft01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import {
  ARTICLE_BLOCK_VARIANTS,
  ARTICLE_THEMES,
  articleBlockText,
  isPhotoChannel,
  type ArticleItem,
  type ArticleChannelName,
  type ArticleDocument,
} from '@shared/article'
import { attachGlideFill } from '@renderer/lib/glide-fill'
import type { Content } from '../common/use-content'
import { Photo } from './blocks'

export function Glide({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      attachGlideFill(list.current!, {
        resolve: (target) => target.closest('button'),
        ownsFill: (button) => button.getAttribute('aria-pressed') === 'true',
        followFocus: true,
      }),
    [],
  )
  return (
    <div ref={list} className="article-choices">
      {children}
    </div>
  )
}

export type Update = (apply: (copy: ArticleDocument) => void) => void

interface EditProps {
  article: ArticleDocument
  content: Content
  update: Update
}

export function CoverPicker({
  article,
  preview,
  content,
  update,
}: EditProps & { preview: ArticleChannelName | null }) {
  const { t } = useTranslation('viewers')
  const selected = (preview ? article.channels[preview] : article.metadata)?.coverAssetId
  const fallback = article.metadata.coverAssetId
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const el = current.current
    if (el)
      el.parentElement!.scrollLeft =
        el.offsetLeft - (el.parentElement!.clientWidth - el.offsetWidth) / 2
  }, [selected, fallback])
  if (content.head === null) return <p>{t('article.readonly')}</p>
  if (!article.assets.length) return <p className="cover-no-images">{t('article.noImages')}</p>
  const label = preview ? t(`article.coverFor.${preview}`) : t('article.defaultCover')
  const reset = !preview
    ? t('article.noCover')
    : fallback
      ? t('article.inherit')
      : !isPhotoChannel(preview)
        ? t('article.noCover')
        : t('article.albumOrder')
  const select = (id?: string) => {
    if (id === selected) return
    update((copy) => {
      const next = preview ? copy.channels[preview] : copy.metadata
      if (!next) return
      if (id) next.coverAssetId = id
      else delete next.coverAssetId
    })
  }
  const busy = content.status.kind === 'saving'
  return (
    <fieldset className="cover-picker" aria-label={label} disabled={busy}>
      <div className="cover-picker-head">
        <strong>{label}</strong>
        {busy ? (
          <span role="status">{t('article.saving')}</span>
        ) : selected ? (
          <button type="button" onClick={() => select()}>
            <HugeiconsIcon
              icon={preview ? RotateLeft01Icon : Cancel01Icon}
              size={15}
              strokeWidth={1.9}
            />
            {reset}
          </button>
        ) : (
          <span>{preview && fallback ? t('article.linked') : reset}</span>
        )}
      </div>
      <div className="cover-pictures">
        {article.assets.map((asset) => {
          const chosen = (selected ?? fallback) === asset.id
          const name = asset.alt || asset.id
          return (
            <button
              key={asset.id}
              ref={chosen ? current : undefined}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={chosen}
              onClick={() => select(asset.id)}
            >
              <Photo asset={asset} />
              {chosen && <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={1.9} />}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function OriginalSettings(props: EditProps) {
  const { t } = useTranslation('viewers')
  const { article, content, update } = props
  if (content.head === null) return <p>{t('article.readonly')}</p>
  return (
    <>
      <CoverPicker {...props} preview={null} />
      <fieldset className="article-settings" disabled={content.status.kind === 'saving'}>
        <strong>{t('article.theme')}</strong>
        <Glide>
          {ARTICLE_THEMES.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={article.theme.id === id}
              onClick={() => {
                if (id !== article.theme.id)
                  update((copy) => {
                    copy.theme.id = id
                  })
              }}
            >
              {t(`article.${id}`)}
            </button>
          ))}
        </Glide>
      </fieldset>
    </>
  )
}

export function EntryControls({
  item,
  preview,
  article,
  index,
  update,
  busy,
}: {
  item: ArticleItem
  preview: ArticleChannelName
  article: ArticleDocument
  index: number
  update: Update
  busy: boolean
}) {
  const { t } = useTranslation('viewers')
  const order = article.channels[preview]!.blocks
  const entry = order[index]!
  const move = (to: number) =>
    update((copy) => {
      const blocks = copy.channels[preview]!.blocks
      blocks.splice(to, 0, blocks.splice(index, 1)[0]!)
    })
  const name = articleBlockText(item.block).slice(0, 40) || item.block.id
  return (
    <fieldset className="article-entry-tools" disabled={busy} aria-label={name}>
      {item.hidden && <b>{name}</b>}
      {item.sourceBlockId && <small>{t('article.source', { id: item.sourceBlockId })}</small>}
      <button
        type="button"
        onClick={() =>
          update((copy) => {
            copy.channels[preview]!.blocks[index]!.hidden = !entry.hidden
          })
        }
      >
        {t(item.hidden ? 'article.show' : 'article.hide')}
      </button>
      <button type="button" disabled={!index} onClick={() => move(index - 1)}>
        {t('article.moveUp')}
      </button>
      <button type="button" disabled={index === order.length - 1} onClick={() => move(index + 1)}>
        {t('article.moveDown')}
      </button>
      <select
        aria-label={t('article.appearance')}
        value={entry.style ?? ''}
        onChange={(event) =>
          update((copy) => {
            const next = copy.channels[preview]!.blocks[index]!
            if (event.target.value) next.style = event.target.value
            else delete next.style
          })
        }
      >
        <option value="">{t('article.inherited')}</option>
        {ARTICLE_BLOCK_VARIANTS[item.block.type].map((style) => (
          <option key={style} value={style}>
            {t(`article.styles.${style}`)}
          </option>
        ))}
      </select>
    </fieldset>
  )
}
