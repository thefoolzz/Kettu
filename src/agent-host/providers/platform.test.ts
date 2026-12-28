import { it, expect } from 'vitest'
import type { AgentProvidersConfig } from '@shared/agent-providers'
import type { PlatformCatalog } from '@shared/host-control'
import type { AgentId } from '@shared/thread'
import { SealedConfigBackups, configBackupsLedgerFile } from '../config-backup'
import { AgentProviderManager } from './manager'

it('launches account models through native protocols without copying grants into saved providers', async () => {
  const saved: Partial<Record<AgentId, AgentProvidersConfig>> = {}
  const manager = new AgentProviderManager({
    agents: {
      harnessOf: (id) => (id === 'codex' ? 'codex' : 'claude-code'),
      listAgentIds: () => ['claude-code', 'codex'],
      nameOf: (id) => id,
      configDirOf: () => null,
      envOf: () => ({}),
    },
    persistence: {
      read: (id) => saved[id] ?? { bindings: [] },
      write: async (id, config) => {
        saved[id] = config
      },
      readAll: () => ({ ...saved }),
    },
    platform: 'darwin',
    port: {
      listProviders: async () => [],
      getProvider: async () => null,
      listPresets: async () => [],
      readProviderKey: async () => null,
      importProvider: async () => {
        throw new Error('Unexpected import')
      },
    },
    backups: new SealedConfigBackups({
      folder: 'unused',
      ledger: configBackupsLedgerFile('unused', () => {}),
      log: () => {},
      key: () => null,
    }),
  })
  const catalog: PlatformCatalog = {
    scope: 'ab'.repeat(12),
    origin: 'http://127.0.0.1:51234',
    keys: { test: 'loopback-test', live: 'loopback-live' },
    models: [
      {
        id: 'standard',
        name: 'Standard',
        protocol: 'messages',
        simulated: true,
        maxOutput: 4096,
        version: 1,
      },
      {
        id: 'coder',
        name: 'Coder',
        protocol: 'responses',
        simulated: true,
        maxOutput: 4096,
        version: 2,
      },
    ],
  }
  manager.platformModels.update(catalog)
  const list = manager.catalogProviders({ list: () => [] })
  expect(JSON.stringify(list)).not.toContain(catalog.keys.test)
  const configs = manager.configs()
  const codex = configs.codex!.bindings[0]!
  expect(codex.mainModel).toBe('coder')
  expect(configs.codex!.bindings).toHaveLength(1)
  const providerId = codex.providerId
  const params = { agentId: 'codex' as const, providerId, model: 'coder' }
  const { launch } = await manager.prepareSessionLaunch(params)
  const thread = launch.codexThreadConfig!
  expect(thread.config).toMatchObject({
    model_providers: {
      [thread.modelProvider]: {
        base_url: catalog.origin + '/v1',
        wire_api: 'responses',
        experimental_bearer_token: catalog.keys.test,
      },
    },
  })
  const claude = await manager.prepareSessionLaunch({
    agentId: 'claude-code',
    providerId: configs['claude-code']!.bindings[0]!.providerId,
    model: 'standard',
  })
  expect(claude.launch.claudeFlagEnv).toMatchObject({
    ANTHROPIC_AUTH_TOKEN: catalog.keys.test,
    ANTHROPIC_BASE_URL: catalog.origin,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  })
  await manager.setDefaultSelection('codex', { kind: 'provider', providerId, model: 'coder' })
  expect(saved.codex?.bindings).toEqual([])
  expect(JSON.stringify(saved)).not.toContain(catalog.keys.test)
  await expect(manager.prepareSessionLaunch({ ...params, model: 'other' })).rejects.toThrow()
  manager.platformModels.update(null)
  expect(manager.catalogProviders({ list: () => [] })).toEqual([])
  expect(manager.getConfig('codex').defaultSelection).toBeUndefined()
  await expect(manager.prepareSessionLaunch(params)).rejects.toThrow()
})
