import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Settings02Icon } from '@hugeicons/core-free-icons'
import type { AgentStatus } from '@shared/agent-host'
import { harnessProblem } from './harness-problem'
import { openHarnessPage } from './problem-fix'
import { openInstall } from '@renderer/features/settings/harness-install'
import { AgentMark } from '@renderer/components/agents/agent-mark'
import { Button } from '@renderer/components/ui/button'
import { Spinner } from '@renderer/components/ui/spinner'
import { Glyph } from '@renderer/features/shell/glyph'
import { signIn, useAccountStore } from '@renderer/stores/account'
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

export function ModelSignIn() {
  const { t } = useTranslation('sidebar')
  const signingIn = useAccountStore((s) => s.status?.state === 'signing-in')
  return (
    <button
      type="button"
      className="kettu-agent-picker__head-link"
      disabled={signingIn}
      onClick={() => void signIn()}
    >
      {t(signingIn ? 'account.signingInShort' : 'account.signIn')}
    </button>
  )
}

export function CatalogUnavailable({
  message,
  retry,
}: {
  message: 'catalogFailed' | 'catalogProvider' | 'catalogEmpty'
  retry: () => void
}) {
  const { t } = useTranslation('composer')
  return (
    <div className="kettu-agent-picker__state">
      <div className="kettu-agent-picker__state-title">{t(`agentPicker.${message}`)}</div>
      <Button variant="outline" size="xs" onClick={retry}>
        {t('agentPicker.retry')}
      </Button>
    </div>
  )
}

export function AgentSetup({
  status,
  missing,
  subtitle,
  hostId,
  close,
}: {
  status: AgentStatus
  missing: boolean
  subtitle?: string | null
  hostId: string | null
  close: () => void
}) {
  const { t } = useTranslation('composer')
  const { t: tAgents } = useTranslation('agents')
  const { t: tSession } = useTranslation('session')
  const problem = harnessProblem(status)
  return (
    <div className="kettu-agent-picker__state">
      <AgentMark agent={status.id} size={28} hostId={hostId} />
      <div className="kettu-agent-picker__state-title">
        {missing ? status.name : t('agentPicker.blockedTitle', { agent: status.name })}
      </div>
      <div className="kettu-agent-picker__state-desc">
        {missing ? tAgents('problem.notInstalled') : (problem?.text ?? subtitle ?? '')}
      </div>
      {hostId === null && (
        <button
          type="button"
          className="kettu-agent-picker__state-btn"
          onClick={() => {
            close()
            if (missing) void openInstall(status.harnessId)
            else openHarnessPage(status, hostId)
          }}
        >
          <span>
            {missing ? tAgents('problem.fix.install') : tSession('newSession.picker.tag.fix')}
          </span>
        </button>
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
