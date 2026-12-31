import { useTranslation } from 'react-i18next'
import { Cancel01Icon, StarIcon } from '@hugeicons/core-free-icons'
import { Input } from '@renderer/components/ui/input'
import { Tool, Choice } from './controls'
import type { ResourceFilter } from './state/resources'

export function Favorite({ saved, toggle }: { saved: boolean; toggle: () => void }) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  return (
    <Tool
      icon={StarIcon}
      label={t(saved ? 'resourceUnsave' : 'resourceSave')}
      active={saved}
      action={toggle}
    />
  )
}

export function ResourceHeader({
  title,
  close,
  query,
  search,
  filter,
  pick,
  showFilter = true,
}: {
  title: string
  close: () => void
  query: string
  search: (s: string) => void
  filter: ResourceFilter
  pick: (value: ResourceFilter) => void
  showFilter?: boolean
}) {
  const { t } = useTranslation('artifacts', { keyPrefix: 'video' })
  const names = {
    all: t('resourceAll'),
    recent: t('resourceRecent'),
    favorites: t('resourceSaved'),
  }
  return (
    <>
      <div className="kv-heading">
        <b className="flex-1 truncate">{title}</b>
        {showFilter && (
          <Choice
            label={title}
            value={filter}
            items={['all', 'favorites', 'recent']}
            display={(v) => names[v]}
            onChange={pick}
          />
        )}
        <Tool icon={Cancel01Icon} label={t('close')} action={close} />
      </div>
      <Input
        className="mt-2 shrink-0"
        type="search"
        maxLength={80}
        placeholder={t('resourceSearch')}
        aria-label={t('resourceSearch')}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
    </>
  )
}
