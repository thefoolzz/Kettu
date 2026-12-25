import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ArticleAsset, ArticleItem } from '@shared/article'

export type Picture = (id: string, alt?: string, cover?: boolean) => ReactNode

export function Photo({
  asset,
  alt,
  cover,
  expand,
  check,
  eager,
}: {
  asset: ArticleAsset
  alt?: string
  cover?: boolean
  expand?: (asset: ArticleAsset) => void
  check?: (asset: ArticleAsset, ratio: number) => void
  eager?: boolean
}) {
  const { t } = useTranslation('viewers')
  const [failed, setFailed] = useState(false)
  const label = alt || asset.alt || asset.caption || asset.id
  if (failed)
    return <span className="article-error">{t('article.missingImage', { id: asset.id })}</span>
  // The serving page and its pictures share a version directory, including inside the web VFS.
  const path = asset.path.split('/').map(encodeURIComponent).join('/')
  const photo = (
    <img
      src={path}
      alt={alt ?? asset.alt}
      loading={cover || eager ? 'eager' : 'lazy'}
      onError={() => {
        setFailed(true)
        check?.(asset, 0)
      }}
      onLoad={(event) => {
        const image = event.currentTarget
        check?.(asset, image.naturalWidth / image.naturalHeight)
      }}
    />
  )
  return expand ? (
    <button
      type="button"
      className="article-photo"
      aria-label={t('article.openImage', { name: label })}
      onClick={() => expand(asset)}
    >
      {photo}
    </button>
  ) : (
    photo
  )
}

export function Enlarged({ asset, close }: { asset: ArticleAsset; close: () => void }) {
  const { t } = useTranslation('viewers')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      className="article-enlarged"
      data-kettu-keys=""
      ref={dialog}
      onClose={close}
      onClick={close}
      aria-label={asset.alt || asset.id}
    >
      <Photo asset={asset} eager />
      <button type="button" onClick={close}>
        {t('article.close')}
      </button>
    </dialog>
  )
}

export function Block({
  item,
  picture,
  assets,
}: {
  item: ArticleItem
  picture: Picture
  assets: ReadonlyMap<string, ArticleAsset>
}) {
  const { block, style } = item
  const Tag = style === 'ordered' || style === 'steps' ? 'ol' : 'ul'
  switch (block.type) {
    case 'paragraph':
      return <p>{block.text}</p>
    case 'heading': {
      const Heading = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6'
      return <Heading>{block.text}</Heading>
    }
    case 'image': {
      const caption = block.caption ?? assets.get(block.assetId)?.caption
      return (
        <figure>
          {picture(block.assetId, block.alt)}
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      )
    }
    case 'gallery':
      return (
        <figure>
          <div className="article-gallery">
            {block.assetIds.map((id, i) => (
              <div key={i}>{picture(id)}</div>
            ))}
          </div>
          {block.caption && <figcaption>{block.caption}</figcaption>}
        </figure>
      )
    case 'quote':
      return (
        <blockquote>
          <p>{block.text}</p>
          {block.attribution && <cite>{block.attribution}</cite>}
        </blockquote>
      )
    case 'list':
      return (
        <Tag>
          {block.items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </Tag>
      )
    case 'callout':
      return (
        <aside>
          {block.title && <strong>{block.title}</strong>}
          <p>{block.text}</p>
        </aside>
      )
    case 'divider':
      return <hr />
    case 'code':
      return (
        <figure>
          <pre>
            <code>{block.code}</code>
          </pre>
          {(block.caption || block.language) && (
            <figcaption>{block.caption ?? block.language}</figcaption>
          )}
        </figure>
      )
    case 'card':
      return (
        <section>
          {block.title && <strong>{block.title}</strong>}
          {block.text && <p>{block.text}</p>}
          {!!block.items?.length && (
            <Tag>
              {block.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </Tag>
          )}
        </section>
      )
  }
}
