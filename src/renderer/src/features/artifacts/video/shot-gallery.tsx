import { useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { videoTime } from '@shared/video'
import { Button } from '@renderer/components/ui/button'
import { GlideList } from '@renderer/components/glide-list'
import { useWorkspace } from './context'
import { ShotThumbnail } from './shot-list'
import { shots } from '@shared/video/operations'

export function ShotGallery({ edit }: { edit?: () => void }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const { doc, play, select } = useWorkspace()
  const list = useMemo(() => shots(doc), [doc])
  const assets = useMemo(() => new Map(doc.assets.map((a) => [a.id, a])), [doc.assets])
  const hasLines = list.some(({ first }) => first.narration)
  const active = useStore(play.store, ({ frame }) =>
    list.findLastIndex((shot) => shot.start <= frame && frame < shot.end),
  )
  const current = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])
  if (!list.length) return null
  return (
    <section className="kv-gallery" aria-label={t('allShots')}>
      <div className="kv-heading">
        <b>{t('allShots')}</b>
        <span className="flex-1 text-secondary tabular-nums">{list.length}</span>
        {edit && (
          <Button size="xs" variant="ghost" onClick={edit}>
            {t('editStory')}
            <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={1.9} />
          </Button>
        )}
      </div>
      <div className="kv-gallery-scroll">
        <GlideList rows=".kv-scene" className="kv-scenes">
          {list.map(({ first, start, end }, index) => {
            const asset = assets.get(first.asset ?? '')
            const title =
              first.scene?.title ||
              first.prompt ||
              asset?.name ||
              first.narration ||
              t(first.scene?.kind ?? 'blank')
            return (
              <button
                key={first.id}
                type="button"
                ref={active === index ? current : undefined}
                className="kv-scene focus-ring"
                aria-current={active === index ? 'true' : undefined}
                title={title + ' · ' + videoTime(start, doc.fps) + ' – ' + videoTime(end, doc.fps)}
                onClick={() => select(first)}
              >
                <ShotThumbnail
                  scene={first.scene}
                  asset={asset}
                  index={index}
                  trim={first.trim ?? 0}
                />
                <span className="flex w-full min-w-0 items-center gap-1">
                  <b className="flex-1 truncate">{title}</b>
                  <span className="text-secondary tabular-nums">
                    {((end - start) / doc.fps).toFixed(1)}s
                  </span>
                </span>
                {hasLines && (
                  <span className="line-clamp-2 h-[2lh] w-full text-secondary">
                    {first.narration || t('silent')}
                  </span>
                )}
              </button>
            )
          })}
        </GlideList>
      </div>
    </section>
  )
}
