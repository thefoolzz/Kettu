import {
  MEDIA_PLATFORMS,
  type MediaDecision,
  type MediaDelivery,
  type MediaProposal,
  type MediaSelection,
} from '@shared/media-publishing'
import {
  mediaCall,
  mediaId,
  type MediaCall,
  type MediaControl,
  type MediaAnswer,
} from '@shared/media-requests'
import { type PublishingService, REVIEW_TTL } from './service'

const HISTORY_PAGE = 50
const ANSWER_WAIT = 40_000
type Result = Record<string, unknown>

interface Pending {
  windowId: number
  owner: symbol
  key: string
  proposal?: MediaProposal
  timer?: ReturnType<typeof setTimeout>
  deciding?: boolean
  done: PromiseWithResolvers<Result>
}

function session(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 256) throw new Error('Invalid session')
  return value
}

function receipt(row: MediaDelivery) {
  return {
    requestId: row.reviewId,
    version: row.version,
    accountId: row.accountId,
    name: row.name,
    platform: row.platform,
    action: row.action,
    createdAt: row.createdAt,
    result: row.result,
    ...(row.result === 'running' && { stage: row.stage }),
  }
}

/** One decision per local session. Nothing on the agent control channel can answer it. */
export class MediaProposals {
  private readonly answered = new Map<string, { key: string; result: Result }>()
  private readonly active = new Map<string, Pending>()

  constructor(
    private readonly service: PublishingService,
    private readonly changed: (sessionId: string, windowId: number) => void,
  ) {}

  receive(message: MediaControl, reply: (answer: MediaAnswer) => void) {
    const { sessionId } = message
    if (message.type === 'host:publishing-ended') {
      this.end(sessionId)
      return
    }
    const { callId, call } = message
    void this.run(message.windowId, sessionId, call)
      .catch(() => null)
      .then((result) => reply({ type: 'publishing-result', callId, result }))
  }

  async run(windowId: number, sessionId: string, raw: MediaCall): Promise<Result> {
    session(sessionId)
    if (!Number.isSafeInteger(windowId) || windowId <= 0) throw new Error('Invalid window')
    const call = mediaCall(raw.name, raw.input)
    switch (call.name) {
      case 'get_media_capabilities':
        return { platforms: MEDIA_PLATFORMS, requiresUserConfirmation: true }
      case 'list_media_accounts':
        return {
          accounts: (await this.service.accounts()).map(({ id, platform, name, status }) => ({
            id,
            platform,
            name,
            status,
          })),
        }
      case 'prepare_media_publish': {
        const checked = await this.service.inspect(call.input)
        if (checked.state !== 'ready') return checked
        return { state: checked.state, targets: checked.proposal.targets }
      }
      case 'request_media_publish':
        return this.request(windowId, sessionId, call.input)
      case 'list_media_publish_history': {
        const { articleId, offset = 0 } = call.input
        const rows = await this.service.history(articleId)
        const next = offset + HISTORY_PAGE
        return {
          deliveries: rows.slice(offset, next).map(receipt),
          nextOffset: next < rows.length ? next : null,
        }
      }
      case 'get_media_publish_status': {
        const { articleId, requestId } = call.input
        const pending = this.active.get(sessionId)?.proposal
        if (pending?.articleId === articleId && pending.id === requestId)
          return { state: 'pending', requestId }
        const previous = this.answered.get(sessionId)?.result
        if (
          previous?.requestId === requestId &&
          previous.articleId === articleId &&
          previous.state !== 'accepted'
        )
          return previous
        const rows = (await this.service.history(articleId)).filter((r) => r.reviewId === requestId)
        if (!rows.length) return { state: 'not_found' }
        return {
          state: rows.some((r) => r.result === 'running') ? 'running' : 'finished',
          deliveries: rows.map(receipt),
        }
      }
    }
  }

  private async request(
    windowId: number,
    sessionId: string,
    selection: MediaSelection,
  ): Promise<Result> {
    const key = JSON.stringify(selection)
    const previous = this.answered.get(sessionId)
    if (previous?.result.state === 'declined') return previous.result
    if (
      previous?.key === key &&
      (previous.result.state === 'accepted' || previous.result.state === 'expired')
    )
      return previous.result
    const current = this.active.get(sessionId)
    if (current && current.key !== key) return { state: 'busy' }
    const request: Pending = current ?? {
      windowId,
      owner: Symbol(),
      key,
      done: Promise.withResolvers<Result>(),
    }
    if (!current) {
      this.active.set(sessionId, request)
      void this.prepare(sessionId, request, selection).catch(() =>
        this.finish(sessionId, request, { state: 'unavailable' }),
      )
    }
    // A harness can time out before the user decides. Repeating the same call waits on this card.
    const { promise, resolve } = Promise.withResolvers<Result>()
    const timer = setTimeout(
      () => resolve({ state: 'pending', requestId: request.proposal?.id }),
      ANSWER_WAIT,
    )
    return Promise.race([promise, request.done.promise]).finally(() => clearTimeout(timer))
  }

  private async prepare(sessionId: string, request: Pending, selection: MediaSelection) {
    const checked = await this.service.inspect(selection, request.owner)
    if (this.active.get(sessionId) !== request) {
      this.service.discard(request.owner)
      return
    }
    if (checked.state !== 'ready') {
      this.finish(sessionId, request, checked)
      return
    }
    request.proposal = checked.proposal
    request.timer = setTimeout(
      () => this.finish(sessionId, request, { state: 'expired' }),
      REVIEW_TTL,
    )
    this.changed(sessionId, request.windowId)
  }

  pending(windowId: number, sessionId: unknown) {
    const pending = this.active.get(session(sessionId))
    return pending?.windowId === windowId ? (pending.proposal ?? null) : null
  }

  async decide(
    windowId: number,
    value: unknown,
    id: unknown,
    accept: unknown,
  ): Promise<MediaDecision> {
    const sessionId = session(value)
    const request = this.active.get(sessionId)
    const requestId = mediaId(id)
    if (
      typeof accept !== 'boolean' ||
      !request ||
      request.windowId !== windowId ||
      request.proposal?.id !== requestId
    )
      return 'changed'
    if (request.deciding) return 'busy'
    request.deciding = true
    clearTimeout(request.timer)
    try {
      const state = accept ? await this.service.confirm(request.owner, requestId) : 'declined'
      this.finish(sessionId, request, { state, requestId })
      return state
    } catch {
      this.finish(sessionId, request, { state: 'unavailable', requestId })
      throw new Error('Publishing unavailable')
    }
  }

  private finish(sessionId: string, request: Pending, result: Result) {
    if (this.active.get(sessionId) !== request) return
    this.active.delete(sessionId)
    clearTimeout(request.timer)
    this.service.discard(request.owner)
    if (request.proposal && result.state !== 'cancelled') {
      const { articleId, id } = request.proposal
      this.answered.set(sessionId, {
        key: request.key,
        result: { ...result, requestId: id, articleId },
      })
    }
    request.done.resolve(result)
    if (request.proposal) this.changed(sessionId, request.windowId)
  }

  end(sessionId: string) {
    this.answered.delete(sessionId)
    const request = this.active.get(sessionId)
    if (request) this.finish(sessionId, request, { state: 'cancelled' })
  }

  windowClosed(windowId: number) {
    for (const [id, request] of this.active) {
      if (request.windowId === windowId && !request.deciding) this.end(id)
    }
  }

  reset() {
    this.answered.clear()
    for (const id of this.active.keys()) this.end(id)
  }
}
