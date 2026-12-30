import { useTranslation } from 'react-i18next'
import { exitCompareMode } from '@shared/artifact-compare'
import { Button } from '@renderer/components/affect/button'
import { toast } from '@renderer/components/ui/toast'
import { errorMessage } from '@renderer/lib/host'
import { setViewerState } from '@renderer/stores/artifact-viewer'
import { handOffRepair } from '../page-error-handoff'
import { PreviewOnly } from '../preview-only'
import { reportMissing, type ViewerError } from '../use-artifact'
import { StageNote } from '../viewer-states'
import type { ViewerSource } from './source'
import type { ViewerAgents } from './agents'

export function ViewerFailure({
  source,
  agents,
  error,
}: {
  source: ViewerSource
  agents: Pick<ViewerAgents, 'targetSession' | 'targetName'>
  error: ViewerError
}) {
  const { t } = useTranslation(['artifacts', 'common'])
  const {
    id,
    kind,
    artifact,
    title,
    state: { version: picked },
  } = source
  const { summary, head } = artifact
  const { targetSession, targetName } = agents
  if (error === 'previewOnly')
    return <PreviewOnly id={id} canvas={kind === 'canvas'} summary={summary ?? null} />
  // The shell stays: the kind's sketch, why, Retry or what else may open, and the agent's repair.
  const missing = error === 'missing'
  const shownNumber = picked ?? head
  const previous = shownNumber !== null && shownNumber > 1 ? shownNumber - 1 : null
  const reason = t(`viewer.error.${error}`)
  return (
    <StageNote
      kind={kind}
      danger
      title={kind ? t(`viewer.failed.${kind}`) : t('viewer.errorTitle')}
      text={missing ? t('viewer.error.missing') : reason}
      quiet={
        summary && targetSession && error !== 'notFound' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              void handOffRepair({
                artifact: {
                  id,
                  title,
                  version: shownNumber ?? summary.version,
                  project: summary.project,
                },
                file: null,
                reason,
                session: targetSession,
              })
                .then((sent) => {
                  if (sent) toast(t('viewer.repairSent', { agent: targetName }))
                })
                .catch((error: unknown) =>
                  toast(errorMessage(error), undefined, { tone: 'warning' }),
                )
            }
          >
            {t('viewer.repair', { agent: targetName })}
          </Button>
        ) : null
      }
    >
      {missing ? (
        <>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setViewerState(id, { right: 'history', ...exitCompareMode() })}
          >
            {t('menu.versionHistory')}
          </Button>
          <Button variant="secondary" size="sm" onClick={() => reportMissing(id, picked)}>
            {t('viewer.reportProblem')}
          </Button>
        </>
      ) : (
        error !== 'notFound' && (
          <Button size="sm" onClick={artifact.retry}>
            {t('viewer.retry')}
          </Button>
        )
      )}
      {previous !== null && error !== 'notFound' && (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            artifact.retry()
            setViewerState(id, { version: previous, ...exitCompareMode() })
          }}
        >
          {t('viewer.openVersion', { version: previous })}
        </Button>
      )}
    </StageNote>
  )
}
