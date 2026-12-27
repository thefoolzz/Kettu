// First run on a fresh desktop install: language and available assistants.

import './onboarding.css'
import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'
import {
  Alert02Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  RefreshIcon,
  SecurityCheckIcon,
} from '@hugeicons/core-free-icons'
import type { AgentStatus } from '@shared/agent-host'
import { Icon } from '@renderer/components/affect/app-shell'
import { AgentTile } from '@renderer/components/agents/agent-mark'
import { BrandIcon } from '@renderer/components/brand'
import { Button } from '@renderer/components/ui/button'
import { RingSpinner } from '@renderer/components/ui/spinner'
import { toast } from '@renderer/components/ui/toast'
import { AgentGuide } from '@renderer/features/session/new-session/agent-guide'
import { useGuideStatuses } from '@renderer/features/session/new-session/guide-statuses'
import { agentLine } from '@renderer/features/session/new-session/picker'
import { startAgain } from '@renderer/features/session/new-session/start-again'
import { agentNeed } from '@renderer/features/session/new-session/start-options'
import { Language } from '@renderer/features/settings/general-controls'
import { useLimitView } from '@renderer/hooks/use-limit-view'
import { errorMessage } from '@renderer/lib/host'
import { hasCaptionButtons } from '@renderer/lib/platform'
import { resolveAgentSourceStatus } from '@shared/agent-availability'
import { useHostModelProviders } from '@renderer/stores/agent-providers'
import { useAgentsStore } from '@renderer/stores/agents'
import { prefersReducedMotion, useSettingsStore } from '@renderer/stores/settings'
import {
  loadOnboardingAgents,
  resolveOnboardingAgentsStep,
  selectOnboardingAgents,
} from './agents-step'
import { AgentsStage, FoxStage, NoAgentsStage } from './stage'

// --duration-slow and --ease-out-quart, as the launch cover fades.
const SLOW = 0.3
const LEAVE_DELAY = 0.14
const EASE = [0.165, 0.84, 0.44, 1] as const
// The blur rise a session's blocks enter with.
const RISE = {
  initial: { opacity: 0, y: 4, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const },
}

function save(patch: Parameters<ReturnType<typeof useSettingsStore.getState>['update']>[0]) {
  void useSettingsStore
    .getState()
    .update(patch)
    .catch((error: unknown) => toast(errorMessage(error), undefined, { tone: 'warning' }))
}

export default function Onboarding() {
  const { t } = useTranslation('onboarding')
  const saved = useSettingsStore((s) => s.settings.onboarding.step)
  const [step, setStep] = useState<'welcome' | 'agents'>(saved === 'welcome' ? 'welcome' : 'agents')

  const go = (next: 'welcome' | 'agents') => {
    setStep(next)
    save({ onboarding: { step: next } })
  }
  const finish = () => save({ onboarding: { done: true } })
  const present = useIsPresent()

  return (
    <motion.div
      data-kettu-region="onboarding"
      className="kob app-region-drag"
      // Windows and Linux draw their window controls over the page's top band.
      data-band={hasCaptionButtons ? '' : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={t('label')}
      // Leaving, the content steps aside and the stage's picture of New session grows toward the
      // real one (onboarding.css), which grows in beneath (kettu-arrive in styles/affect.css); the
      // page itself fades once they are under way.
      data-leaving={present ? undefined : ''}
      exit={{ opacity: 0 }}
      transition={{ duration: SLOW, ease: EASE, delay: prefersReducedMotion() ? 0 : LEAVE_DELAY }}
    >
      {/* The steps cross: the next rises in while the last fades, so none waits on the other. */}
      <AnimatePresence initial={false}>
        <motion.div
          key={step}
          className="kob-step"
          data-onboarding-step={step}
          {...RISE}
          exit={{ opacity: 0, transition: { duration: 0.15 } }}
        >
          {step === 'welcome' && <Welcome onStart={() => go('agents')} />}
          {step === 'agents' && (
            <Agents at={2} count={2} onBack={() => go('welcome')} onFinish={finish} />
          )}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  )
}

/** The progress bars of the steps after Welcome, the current one in the control color. */
function Steps({ at, count }: { at: number; count: number }) {
  const { t } = useTranslation('onboarding')
  return (
    <div className="kob-steps" aria-label={t('steps', { at, count })}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} data-state={i + 1 < at ? 'done' : i + 1 === at ? 'on' : undefined} />
      ))}
      <span aria-hidden>{t('steps', { at, count })}</span>
    </div>
  )
}

/** Content on the left, what it means on the stage at the right. */
function Split({
  head,
  children,
  foot,
  stage,
}: {
  head?: ReactNode
  children: ReactNode
  foot: ReactNode
  stage: ReactNode
}) {
  return (
    <div className="kob-split">
      {/* Before the content: drag regions apply in page order, and the stage's pictures reach
          under the left column, where they would turn its buttons back into the drag region. */}
      <aside className="kob-stage" aria-hidden>
        {stage}
      </aside>
      <section className="kob-left">
        <div className="kob-head">{head}</div>
        <div className="kob-body">
          <div className="kob-body__in">{children}</div>
        </div>
        <footer className="kob-foot">{foot}</footer>
      </section>
    </div>
  )
}

function BackButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation('onboarding')
  return (
    <Button variant="ghost" onClick={onClick}>
      <Icon icon={ArrowLeft01Icon} size={14} />
      {t('back')}
    </Button>
  )
}

// ---- Welcome

function Welcome({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation('onboarding')
  return (
    <Split
      stage={<FoxStage />}
      foot={
        <div className="kob-lang" aria-label={t('welcome.language')}>
          <Language />
        </div>
      }
    >
      <BrandIcon size={48} className="kob-mark" />
      <h1 className="kob-title">{t('welcome.title')}</h1>
      <p className="kob-lead">{t('welcome.lead')}</p>
      <div className="kob-cta">
        <Button size="lg" autoFocus onClick={onStart} data-testid="onboarding-start">
          {t('welcome.start')}
          <Icon icon={ArrowRight01Icon} size={14} />
        </Button>
      </div>
      <p className="kob-fine">
        <Icon icon={SecurityCheckIcon} size={13} />
        {t('welcome.fine')}
      </p>
    </Split>
  )
}

// ---- Agents

function Agents({
  at,
  count,
  onBack,
  onFinish,
}: {
  at: number
  count: number
  onBack: () => void
  onFinish: () => void
}) {
  const { t } = useTranslation('onboarding')
  const present = useIsPresent()
  const { loaded, loadStatus, loadError } = useAgentsStore(
    useShallow((s) => ({
      loaded: s.loaded,
      loadStatus: s.loadStatus,
      loadError: s.loadError,
    })),
  )
  const visibleAgents = useAgentsStore(useShallow(selectOnboardingAgents))
  const { phase, agents, started, error, canSkip, canStart } = resolveOnboardingAgentsStep(
    loaded,
    loadStatus,
    loadError,
    visibleAgents,
  )
  const guide = useGuideStatuses()

  useEffect(() => {
    if (!present) return
    void loadOnboardingAgents(useAgentsStore)
  }, [present])

  const retry = () => {
    void loadOnboardingAgents(useAgentsStore)
  }

  const failed = agents.filter((agent) => agent.state === 'failed')
  const only = agents.length === 1 ? agents[0] : null
  const title =
    phase === 'empty'
      ? t('agents.noneTitle')
      : phase === 'failed'
        ? t('agents.failedTitle')
        : phase === 'unstarted'
          ? t(only ? 'agents.unstartedTitle' : 'agents.unstartedTitleAll', { agent: only?.name })
          : t(started ? 'agents.title' : 'agents.foundTitle')
  const lead =
    phase === 'empty'
      ? t('agents.noneLead')
      : phase === 'failed'
        ? t('agents.failedLead')
        : phase === 'unstarted'
          ? t(only ? 'agents.unstartedLead' : 'agents.unstartedLeadAll')
          : t('agents.lead')

  return (
    <Split
      head={<Steps at={at} count={count} />}
      stage={phase === 'empty' ? <NoAgentsStage /> : <AgentsStage agents={agents} />}
      foot={
        <>
          <BackButton onClick={onBack} />
          <span className="grow" />
          {canSkip && (
            <Button variant="outline" size="lg" onClick={onFinish} data-testid="onboarding-skip">
              {t('agents.skip')}
            </Button>
          )}
          <Button size="lg" disabled={!canStart} onClick={onFinish} data-testid="onboarding-finish">
            {t('agents.start')}
            <Icon icon={ArrowRight01Icon} size={14} />
          </Button>
        </>
      }
    >
      <h1 className="kob-title">{title}</h1>
      <p className="kob-lead">{lead}</p>
      {phase === 'loading' ? (
        <p className="kob-fine" role="status">
          <RingSpinner />
          {t('agents.loading')}
        </p>
      ) : phase === 'failed' ? (
        <>
          <div className="kob-notice" role="alert">
            <Icon icon={Alert02Icon} size={16} />
            <span>
              <b>{t('agents.failed')}</b>
              <p>{error ?? t('agents.failedHint')}</p>
            </span>
          </div>
          <div className="kob-cta">
            <Button size="lg" onClick={retry}>
              <Icon icon={RefreshIcon} size={14} />
              {t('agents.retry')}
            </Button>
          </div>
        </>
      ) : phase === 'empty' ? (
        <div className="kob-guide">{guide && <AgentGuide statuses={guide} bare />}</div>
      ) : (
        <>
          <ul className="kob-panel kob-agents">
            {agents.map((status) => (
              <AgentRow key={status.id} status={status} />
            ))}
          </ul>
          {phase === 'unstarted' ? (
            <>
              <div className="kob-notice" role="alert">
                <Icon icon={Alert02Icon} size={16} />
                <span>
                  {failed.map((status) => (
                    <p key={status.id} className="line-clamp-4" title={status.detail ?? undefined}>
                      {!only && <b>{status.name}</b>}
                      {status.detail ?? t('agents.unstartedHint')}
                    </p>
                  ))}
                </span>
              </div>
              <div className="kob-cta">
                <Button
                  size="lg"
                  onClick={() =>
                    void startAgain(
                      null,
                      failed.map((agent) => agent.id),
                    )
                  }
                >
                  <Icon icon={RefreshIcon} size={14} />
                  {t('agents.retry')}
                </Button>
              </div>
            </>
          ) : (
            <p className="kob-fine">
              <Icon icon={CheckmarkCircle02Icon} size={13} />
              {t('agents.note')}
            </p>
          )}
        </>
      )}
    </Split>
  )
}

function AgentRow({ status }: { status: AgentStatus }) {
  const { t } = useTranslation('onboarding')
  const localProviders = useHostModelProviders(null)
  const need = agentNeed(status)
  const ready =
    (need === null || need === 'sign-in') &&
    resolveAgentSourceStatus(status, localProviders) === 'ready'
  const view = useLimitView()
  const line = agentLine(status, undefined, undefined, view, localProviders)
  return (
    <li className="kob-agent">
      <span className="kob-agent__tile">
        <AgentTile agent={status.id} size={20} />
      </span>
      <span className="kob-agent__name">
        <b>{status.name}</b>
        {line && <small>{line.text}</small>}
      </span>
      {ready && (
        <span className="kob-agent__ready">
          <Icon icon={CheckmarkCircle02Icon} size={14} />
          {t('agents.ready')}
        </span>
      )}
    </li>
  )
}
