import { useTranslation } from 'react-i18next'
import type { AgentStatus } from '@shared/agent-host'
import { Ring } from '@renderer/components/ui/ring'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { planReset } from '@renderer/features/sidebar/plan-usage'
import { tightestLimit } from '@shared/session-groups'
import { useLimitView } from '@renderer/hooks/use-limit-view'
import { limitLabel } from '@renderer/lib/format'
import { LIMIT_STROKE, LIMIT_TEXT, limitLevel, limitPercent } from '@renderer/lib/plan-limit'
import { cn } from '@renderer/lib/utils'

/** The tightest window's pie and percentage, with every window in the tooltip. */
export function UsageNote({ limits, now }: { limits: AgentStatus['limits']; now: number }) {
  const { t } = useTranslation('session')
  const view = useLimitView()
  const limit = tightestLimit(limits, now)
  if (!limit) return null
  const level = limitLevel(limit)
  const percent = limitPercent(limit, view)
  const current = limits.filter((l) => l.resetsAt === null || l.resetsAt > now)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className={cn(
              'flex shrink-0 items-center gap-1.25 pl-2 text-xs tabular',
              LIMIT_TEXT[level],
            )}
          />
        }
      >
        <Ring look="pie" value={(percent ?? 0) / 100} size={12} className={LIMIT_STROKE[level]} />
        {percent === null ? '—' : `${percent}%`}
      </TooltipTrigger>
      <TooltipContent side="right" className="flex flex-col items-start gap-0.5">
        {current.map((l) => {
          const reset = l.resetsAt && l.resetsAt > now ? planReset(l.resetsAt, now) : null
          const shown = limitPercent(l, view)
          const value =
            shown === null
              ? '—'
              : t(
                  view === 'left'
                    ? 'newSession.agentMenu.valueLeft'
                    : 'newSession.agentMenu.valueUsed',
                  { percent: shown },
                )
          return (
            <span key={l.window} className="tabular">
              {reset
                ? t('newSession.agentMenu.windowResets', { limit: limitLabel(l), value, reset })
                : t('newSession.agentMenu.window', { limit: limitLabel(l), value })}
            </span>
          )
        })}
      </TooltipContent>
    </Tooltip>
  )
}
