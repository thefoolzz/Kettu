import { useMemo, type ReactNode } from 'react'
import {
  ArrowExpand01Icon,
  BookOpen01Icon,
  ImageAdd02Icon,
  TiktokIcon,
  WechatIcon,
} from '@hugeicons/core-free-icons'
import { Icon } from '@renderer/components/affect/app-shell'
import { useTranslation } from 'react-i18next'
import { ARTICLE_CHANNELS, isArticleChannel, type ArticleChannelName } from '@shared/article'
import { CANVAS_FORMAT, PAGE_GAP } from '@shared/canvas-doc'
import { CONTENT_ENTRIES } from '@shared/artifact-types'
import { RUNTIME_VERSION } from '@shared/artifact-runtime/page-messages'
import type { ViewerMode } from '@renderer/stores/artifact-viewer'
import type { CanvasControls } from './canvas-controls'
import { CanvasEditor } from './canvas-editor'
import type { FrameLink } from './frame-link'
import type { ShownVersion } from './use-artifact'
import { staticCanvas } from './use-canvas-doc'
import type { DockAsk } from './viewer-dock'
import './article-canvas.css'

// One logical phone viewport per projection. The canvas camera sizes the group, not its text.
export const PHONE_WIDTH = 390
// Leave room for the platform's navigation and reply strip around a 9:16 photo.
const PHONE_HEIGHT = 800
const icons = { wechat: WechatIcon, xiaohongshu: BookOpen01Icon, douyin: TiktokIcon }

export function ArticleCanvas({
  id,
  panel,
  controls,
  url,
  shown,
  title,
  reloads,
  mode,
  ask,
  links,
  covers,
  onEditCover,
  render,
}: {
  id: string
  panel: string
  controls: CanvasControls
  url: string
  shown: ShownVersion
  title: string
  reloads: number
  mode: ViewerMode
  ask: DockAsk | null
  links: ReadonlyMap<ArticleChannelName | null, FrameLink>
  covers: boolean
  onEditCover: ((name: ArticleChannelName) => void) | null
  render: (name: ArticleChannelName) => ReactNode
}) {
  const { t } = useTranslation('artifacts')
  const canvas = useMemo(
    () =>
      staticCanvas({
        format: CANVAS_FORMAT,
        canvases: [{ id: 'article', name: title }],
        notes: [],
        pages: ARTICLE_CHANNELS.map((name, i) => ({
          id: name,
          name: t(`article.${name}`),
          canvas: 'article',
          file: CONTENT_ENTRIES.article,
          x: (PHONE_WIDTH + PAGE_GAP) * i,
          y: 0,
          width: PHONE_WIDTH,
          height: PHONE_HEIGHT,
          locked: true,
        })),
      }),
    [t, title],
  )
  return (
    <CanvasEditor
      artifactId={id}
      panel={panel}
      controls={controls}
      url={url}
      version={shown.version}
      loadFrom={shown.loadFrom}
      title={title}
      reloads={reloads}
      canvas={canvas}
      files={shown.paths}
      readOnly
      mode={mode}
      actions={null}
      agents={[]}
      following={null}
      sessionName={() => ''}
      changed={new Set()}
      marking={false}
      comments={new Map()}
      ask={ask}
      projection={{
        frame: (page) => isArticleChannel(page.id) && render(page.id),
        scroll: ({ id }, dx, dy) => {
          if (!covers && isArticleChannel(id))
            links.get(id)?.post({ v: RUNTIME_VERSION, kind: 'select-scroll', dx, dy })
        },
        label: ({ id, name }, open) =>
          isArticleChannel(id) && (
            <>
              <button
                type="button"
                className="k-article-label"
                data-channel={id}
                title={t('frame.open')}
                onClick={open}
              >
                <Icon icon={icons[id]} size={16} stroke={1.9} />
                <span className="k-ce-label__name">{name}</span>
                {!covers && (
                  <span className="k-ce-label__size">
                    {id === 'wechat'
                      ? t('article.longForm')
                      : id === 'xiaohongshu'
                        ? '3:4'
                        : '9:16'}
                  </span>
                )}
                {!onEditCover && <Icon icon={ArrowExpand01Icon} size={15} stroke={1.9} />}
              </button>
              {onEditCover && (
                <button
                  type="button"
                  className="k-article-label k-article-change"
                  aria-label={t('article.editCover', { channel: name })}
                  title={t('article.editCover', { channel: name })}
                  onClick={() => onEditCover(id)}
                >
                  <Icon icon={ImageAdd02Icon} size={15} stroke={1.9} />
                  <span>{t(id === 'wechat' ? 'article.changeCover' : 'article.changeFirst')}</span>
                </button>
              )}
            </>
          ),
      }}
    />
  )
}
