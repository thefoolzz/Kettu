import { useContext, useState } from 'react'
import { DiscoverModels } from './client'
import type { ChannelStatus, ModelProtocol } from '@shared/operations'
import { Button } from '@renderer/components/ui/button'
import { Empty, EmptyTitle } from '@renderer/components/ui/empty'
import { Input } from '@renderer/components/ui/input'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { GlideList } from '@renderer/components/glide-list'
import { useWords } from './words'
import { Alert, Choices } from './display'

const pageSize = 10
export function ProviderModels({
  channel,
  protocol,
  choose,
}: {
  channel: ChannelStatus
  protocol?: ModelProtocol
  choose: (id: string, protocol: ModelProtocol) => void
}) {
  const { t } = useWords()
  const discover = useContext(DiscoverModels)!
  const [kind, setKind] = useState(protocol ?? channel.protocols[0]!)
  const [models, list] = useState<string[]>()
  const [busy, load] = useState(false)
  const [error, fail] = useState('')
  const [query, search] = useState('')
  const [page, change] = useState(0)
  const matches = models?.filter((id) => id.toLowerCase().includes(query.toLowerCase().trim()))
  const offset = page * pageSize
  async function check() {
    load(true)
    fail('')
    list(undefined)
    search('')
    change(0)
    try {
      list((await discover(channel.id, kind)).models)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'providerDiscovery')
    } finally {
      load(false)
    }
  }
  return (
    <div className="grid min-w-0 gap-2 text-control">
      {!protocol && channel.protocols.length > 1 && (
        <fieldset disabled={busy}>
          <Choices
            values={channel.protocols}
            active={kind}
            onChange={(v) => {
              setKind(v as ModelProtocol)
              list(undefined)
              fail('')
            }}
          />
        </fieldset>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void check()}
        >
          {t('fetchModels')}
        </Button>
        <span role="status" className="min-w-0 text-(--text-secondary) tabular-nums">
          {models ? t('modelCount', { count: models.length }) : t('fetchModelsHint')}
        </span>
      </div>
      {busy && <Skeleton className="h-9 w-full" />}
      {error && <Alert code={error} />}
      {matches && (
        <>
          {!!models?.length && (
            <Input
              value={query}
              placeholder={t('filterModels')}
              aria-label={t('filterModels')}
              onChange={(e) => {
                search(e.target.value)
                change(0)
              }}
            />
          )}
          {!matches.length ? (
            <Empty>
              <EmptyTitle>{t('noProviderModels')}</EmptyTitle>
            </Empty>
          ) : (
            <GlideList
              rows="button"
              className="grid max-h-48 min-w-0 gap-1 overflow-auto rounded-lg border border-default p-1"
              key={page + query}
            >
              {matches.slice(offset, offset + pageSize).map((id) => (
                <button
                  type="button"
                  key={id}
                  className="focus-ring relative flex min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg p-2 text-left"
                  onClick={() => {
                    choose(id, kind)
                    list(undefined)
                  }}
                >
                  <span className="truncate" title={id}>
                    {id}
                  </span>
                  <span className="shrink-0 text-link">
                    {t(protocol ? 'selectUpstream' : 'addModel')}
                  </span>
                </button>
              ))}
            </GlideList>
          )}
          {matches.length > pageSize && (
            <div className="flex items-center justify-end gap-2 tabular-nums">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!page}
                onClick={() => change(page - 1)}
              >
                {t('previous')}
              </Button>
              {page + 1} / {Math.ceil(matches.length / pageSize)}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={offset + pageSize >= matches.length}
                onClick={() => change(page + 1)}
              >
                {t('next')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
