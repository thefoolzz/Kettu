import type { MediaAction, MediaDelivery, MediaOutcome, MediaStage } from '@shared/media-publishing'
import { receiptFor } from './validation'

export const stages: Record<MediaAction, readonly MediaStage[]> = {
  save_draft: ['preparing', 'opening', 'filling', 'cover', 'submitting'],
  fill_editor: ['preparing', 'opening', 'filling'],
  publish: ['preparing', 'opening', 'filling', 'submitting'],
}

// The submitting checkpoint is durable before the click. After it a lost reply is not a failure.
export function interrupted(action: MediaAction, stage: MediaStage): MediaOutcome {
  if (action === 'fill_editor') return { result: 'editor_closed' }
  switch (stage) {
    case 'preparing':
      return { result: 'unavailable' }
    case 'opening':
      return { result: 'editor_failed' }
    case 'filling':
      return { result: 'fill_failed' }
    case 'cover':
      return { result: 'cover_failed' }
    case 'submitting':
      return { result: 'unknown' }
  }
}

export function closedEditor(action: MediaAction) {
  // Closing a manual draft or submission cannot prove that the user has not sent it.
  return action === 'fill_editor' ? 'editor_closed' : 'unknown'
}

export function canReconcile(row: MediaDelivery) {
  return (
    (row.result === 'unknown' && row.action !== 'fill_editor') ||
    (row.result === 'editor_ready' && row.action === 'save_draft')
  )
}

export function checkedOutcome(
  action: MediaAction,
  stage: MediaStage,
  outcome: MediaOutcome | null,
): MediaOutcome {
  if (!outcome) return interrupted(action, stage)
  if (stage === 'submitting') return receiptFor(action, outcome) ?? { result: 'unknown' }
  if (outcome.result === 'draft_saved' || outcome.result === 'submitted')
    return { result: 'unknown' }
  return outcome
}
