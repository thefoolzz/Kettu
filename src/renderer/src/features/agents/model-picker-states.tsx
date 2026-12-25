import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Settings02Icon } from '@hugeicons/core-free-icons'
import type { AgentStatus } from '@shared/agent-host'
import { BUNDLED_CLAUDE } from '@shared/bundled-claude'
import { AgentMark } from '@renderer/components/agents/agent-mark'
import { Button } from '@renderer/components/ui/button'
import { Skeleton } from '@renderer/components/ui/skeleton'
import { Spinner } from '@renderer/components/ui/spinner'
import { Glyph } from '@renderer/features/shell/glyph'
import { hostAt } from '@renderer/lib/host'
import { loadHostModelProviders } from '@renderer/stores/agent-providers'
import { openAgentSettings } from '@renderer/stores/view'

/** Loading placeholder shown while initial agents/options are still being discovered. */
export function ModelMenuLoading() {
  const { t } = useTranslation('composer')
  return (
    <span
      role="status"
      className="inline-flex h-7 animate-in items-center gap-1.5 px-1.5 text-[calc(13px*var(--ui-scale))] font-medium text-muted-foreground fade-in fill-mode-backwards delay-200 animation-duration-(--duration-base)"
    >
      <Spinner aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate shimmer">{t('controls.readingModels')}</span>
    </span>
  )
}

/** The host refreshes a managed catalog even if the previous read returned no models. */
function BundledModels() {
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    void hostAt(null, 'providers.refreshModels', {})
      .then(async () => {
        if (active) await loadHostModelProviders(null, { force: true })
        if (active) setState('ready')
      })
      .catch(() => {
        if (active) setState('error')
      })
    return () => {
      active = false
    }
  }, [attempt])
  const { t } = useTranslation('composer')
  return (
    <div className="kettu-agent-picker__state">
      {state === 'loading' ? (
        <Skeleton className="h-5 w-32" aria-label={t('controls.readingModels')} />
      ) : (
        <>
          <div className="kettu-agent-picker__state-title">
            {state === 'error' ? t('agentPicker.catalogFailed') : t('agentPicker.catalogEmpty')}
          </div>
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setState('loading')
              setAttempt((value) => value + 1)
            }}
          >
            {t('agentPicker.retry')}
          </Button>
        </>
      )}
    </div>
  )
}

export function EmptyModelSources({
  status,
  hostId,
  cleared,
  chooseModels,
  close,
}: {
  status: AgentStatus
  hostId: string | null
  cleared: boolean
  chooseModels: ReactNode
  close: () => void
}) {
  const { t } = useTranslation('composer')
  if (BUNDLED_CLAUDE && hostId === null) return <BundledModels />
  return (
    <div className="kettu-agent-picker__state">
      <AgentMark agent={status.id} size={28} hostId={hostId} />
      <div className="kettu-agent-picker__state-title">
        {t('agentPicker.noModelSourcesTitle', { agent: status.name })}
      </div>
      <div className="kettu-agent-picker__state-desc">
        {t(cleared ? 'agentPicker.noModelsTickedDesc' : 'agentPicker.noModelSourcesDesc')}
      </div>
      {chooseModels}
      {hostId === null && (
        <button
          type="button"
          className="kettu-agent-picker__state-btn"
          onClick={() => {
            close()
            openAgentSettings(status.id)
          }}
        >
          <Glyph icon={Settings02Icon} size={14} />
          <span>{t('agentPicker.openAgentSettings')}</span>
        </button>
      )}
    </div>
  )
}
