import { describe, expect, it, vi } from 'vitest'
import type { MediaControl } from '@shared/media-requests'
import { MediaTools } from './tools'

const caller = { sessionId: 'owner', project: '/project' }
const articleId = 'art_00000000000000000000000000'
const history = 'list_media_publish_history'

function setup() {
  const turn = {}
  const get = vi.fn(async () => ({ type: { name: 'article' }, version: { version: 2 } }))
  const host = {
    sessions: {
      runningTurn: () => turn,
      canPublishMedia: () => true,
      localTurnPort: () => 'local' as string | null,
    },
    hub: { windowForPort: (port: string) => (port === 'local' ? 7 : null) },
    artifacts: { get },
  }
  const sent: MediaControl[] = []
  const tools = new MediaTools(
    host as unknown as ConstructorParameters<typeof MediaTools>[0],
    (message) => {
      sent.push(message)
      if (message.type === 'host:publishing-call')
        tools.answer({
          type: 'publishing-result',
          callId: message.callId,
          result: { deliveries: [] },
        })
    },
  )
  return { tools, get, host, sent }
}

describe('media tool access', () => {
  it('keeps local access while the platform editor is in front and scopes history to the caller project', async () => {
    const { get, tools, sent } = setup()
    const result = await tools.call(caller, history, { articleId })
    expect(result.structuredContent).toEqual({ deliveries: [] })
    expect(get).toHaveBeenCalledWith(articleId, { project: caller.project })
    expect(sent).toMatchObject([{ type: 'host:publishing-call', sessionId: 'owner', windowId: 7 }])
  })

  it('refuses background, remote and delegated turns, injected fields and stale versions before contacting main', async () => {
    const { host, get, tools, sent } = setup()
    const args = {
      articleId,
      version: 1,
      targets: [
        {
          platform: 'wechat',
          action: 'save_draft',
          accountId: '00000000-0000-4000-8000-000000000001',
        },
      ],
    }
    expect((await tools.call(caller, 'request_media_publish', args)).isError).toBe(true)
    expect((await tools.call(caller, history, { articleId, project: '/other' })).isError).toBe(true)
    expect((await tools.call({ ...caller, subagent: true }, history, { articleId })).isError).toBe(
      true,
    )
    get.mockRejectedValueOnce(new Error('outside project'))
    expect((await tools.call(caller, history, { articleId })).isError).toBe(true)
    host.sessions.canPublishMedia = () => false
    expect((await tools.call(caller, 'list_media_accounts', {})).isError).toBe(true)
    host.sessions.canPublishMedia = () => true
    host.sessions.localTurnPort = () => null
    expect((await tools.call(caller, 'list_media_accounts', {})).isError).toBe(true)
    host.sessions.localTurnPort = () => 'remote'
    expect((await tools.call(caller, 'list_media_accounts', {})).isError).toBe(true)
    expect(sent).toEqual([])
  })
})
