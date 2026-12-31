import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ARTIFACT_KINDS, ASK_ARTIFACT_KINDS, type ArtifactKind } from '@shared/artifact-types'
import { Icon, Tabs } from '@renderer/components/affect/app-shell'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { useUiScale } from '@renderer/lib/ui-scale'
import { setArtifactsKindFilter } from '@renderer/stores/artifacts'
import { askForArtifact } from './ask'
import { KIND_ICON } from './kinds'

const ALL = 'all'

export function KindTabs({ kindFilter }: { kindFilter: ArtifactKind | null }) {
  const { t, i18n } = useTranslation('artifacts')
  const scale = useUiScale()
  const root = useRef<HTMLDivElement>(null)
  const kindTabs = [ALL, ...ARTIFACT_KINDS] as const
  const tabLabel = (kind: (typeof kindTabs)[number]) =>
    kind === ALL ? t('page.allKinds') : t(`page.kindsPlural.${kind}`)

  // Reveal the active kind without scrolling the whole library away from the restored card.
  useLayoutEffect(() => {
    const tab = root.current?.querySelector<HTMLElement>('.ui-as-tabs [aria-selected="true"]')
    const strip = tab?.parentElement
    if (!tab || !strip) return
    const reveal = () => {
      const left = tab.offsetLeft
      const right = left + tab.offsetWidth
      if (left < strip.scrollLeft) strip.scrollLeft = left
      else if (right > strip.scrollLeft + strip.clientWidth)
        strip.scrollLeft = right - strip.clientWidth
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [kindFilter, i18n.language, scale])

  return (
    <div ref={root} className="min-w-0 max-w-full">
      <Tabs
        items={kindTabs.map(tabLabel)}
        value={tabLabel(kindFilter ?? ALL)}
        onChange={(label) =>
          setArtifactsKindFilter(ARTIFACT_KINDS.find((kind) => tabLabel(kind) === label) ?? null)
        }
      />
    </div>
  )
}

/** One tile for each kind, which opens New session asking for it. */
export function MakeRow({ pending }: { pending: boolean }) {
  const { t } = useTranslation('artifacts')
  return (
    <div className="k-arts__make">
      <span className="k-arts__make-label">{t('page.askLabel')}</span>
      <div className="k-arts__make-row">
        {ASK_ARTIFACT_KINDS.map((kind) =>
          pending ? (
            <Skeleton key={kind} className="k-arts__make-tile" />
          ) : (
            <button
              key={kind}
              type="button"
              className="k-arts__make-tile"
              data-kind={kind}
              onClick={() => askForArtifact(kind)}
            >
              <span className="k-arts__make-mark">
                <Icon icon={KIND_ICON[kind]} size={15} />
              </span>
              <span className="k-arts__make-text">
                <b>{t(`page.askKinds.${kind}.name`)}</b>
                <small>{t(`page.askKinds.${kind}.line`)}</small>
              </span>
            </button>
          ),
        )}
      </div>
    </div>
  )
}
