import { dialog, shell, type BrowserWindow } from 'electron'
import type { IpcInvokeChannel, IpcInvokeResult } from '@shared/ipc'
import type {
  SshAuditQuery,
  SshBatchImportOptions,
  SshBulkUpdatePatch,
  SshCredentialUpsertInput,
  SshImportCandidate,
  SshServerUpsertInput,
  SshTrustHostKeyEntry,
} from '@shared/ssh-vault'
import { t } from './i18n'
import { openLocalFile } from './open-file'
import type { AgentHostDeps } from './agent-host'
import type { SshAuditLog } from './ssh-audit'
import { inspectLocalSshKeyFile, resolveSshKeyDialogDefaultPath } from './ssh-key-file'
import type { SshSecretsStore } from './ssh-secrets'
import type { SshVault } from './ssh-vault'

export interface ManagedSsh {
  sshVault: SshVault
  sshAudit: SshAuditLog
}

/** Only an active vault can pass its configuration and credentials to the agent host. */
export function sshAgentDeps(
  managed: ManagedSsh | undefined,
  secrets: SshSecretsStore,
): Pick<AgentHostDeps, 'sshVault' | 'sshSecrets' | 'onSshAudit' | 'onSshProbeResults'> {
  if (!managed) return {}
  const { sshVault, sshAudit } = managed
  return {
    sshVault: () => sshVault.snapshot(),
    sshSecrets: () => secrets.pushPayload(),
    onSshAudit: (record) => void sshAudit.append(record),
    onSshProbeResults: (results) => void sshVault.applyProbeResults(results),
  }
}

type Register = <C extends Extract<IpcInvokeChannel, `ssh-vault:${string}`>>(
  channel: C,
  arity: number,
  handler: (
    caller: { window: BrowserWindow | null },
    ...args: unknown[]
  ) => IpcInvokeResult<C> | Promise<IpcInvokeResult<C>>,
) => void

/**
 * Opens a managed server's verified SSH config file via `openLocalFile()`.
 * Falls back to revealing the already-verified file only if the OS has no default app
 * bound to extensionless config files; security rejections never trigger `showItemInFolder`.
 */
export async function openSshConfigFile(
  sshVault: Pick<SshVault, 'configFileFor'>,
  serverId?: string,
  deps?: {
    openFile?: typeof openLocalFile
    openPath?: (file: string) => Promise<string>
    showItemInFolder?: (file: string) => void
  },
): Promise<void> {
  const target = await sshVault.configFileFor(serverId)
  const openFile = deps?.openFile ?? openLocalFile
  const openPath = deps?.openPath ?? ((file: string) => shell.openPath(file))
  const showItemInFolder =
    deps?.showItemInFolder ?? ((file: string) => shell.showItemInFolder(file))
  await openFile(target, {
    openPath: async (resolved) => {
      const failure = await openPath(resolved)
      if (failure) showItemInFolder(resolved)
      return ''
    },
  })
}

export function registerSshVaultIpc(handle: Register, managed?: ManagedSsh): void {
  if (!managed) {
    // Existing sessions and Bots can still ask for the host's capabilities.
    handle('ssh-vault:get', 0, () => ({
      enabled: false,
      servers: [],
      credentials: [],
      plainTextSecrets: false,
    }))
    return
  }
  const { sshVault, sshAudit } = managed
  handle('ssh-vault:get', 0, () => sshVault.snapshot())
  handle('ssh-vault:set-enabled', 1, (_, enabled) => {
    if (typeof enabled !== 'boolean') throw new TypeError('enabled must be a boolean')
    return sshVault.setEnabled(enabled)
  })
  handle('ssh-vault:upsert-server', 1, (_, input) => {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      throw new TypeError('input must be an object')
    }
    const raw = input as SshServerUpsertInput
    return sshVault.upsertServer(raw.configFile === null ? raw : { ...raw, configFile: undefined })
  })
  handle('ssh-vault:bulk-update-servers', 2, (_, ids, patch) => {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new TypeError('ids must be a list of strings')
    }
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
      throw new TypeError('patch must be an object')
    }
    return sshVault.bulkUpdateServers(ids, patch as SshBulkUpdatePatch)
  })
  handle('ssh-vault:delete-servers', 1, (_, ids) => {
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
      throw new TypeError('ids must be a list of strings')
    }
    return sshVault.deleteServers(ids)
  })
  handle('ssh-vault:trust-host-keys', 1, (_, entries) => {
    if (!Array.isArray(entries)) throw new TypeError('entries must be an array')
    return sshVault.trustHostKeys(entries as SshTrustHostKeyEntry[])
  })
  handle('ssh-vault:upsert-credential', 1, (_, input) => {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      throw new TypeError('input must be an object')
    }
    return sshVault.upsertCredential(input as SshCredentialUpsertInput)
  })
  handle('ssh-vault:delete-credential', 1, (_, id) => {
    if (typeof id !== 'string' || !id) throw new TypeError('id must be a string')
    return sshVault.deleteCredential(id)
  })
  handle('ssh-vault:discover-config', 0, () => sshVault.discoverFromSshConfig())
  handle('ssh-vault:import-servers', 2, (_, candidates, options) => {
    if (!Array.isArray(candidates)) throw new TypeError('candidates must be an array')
    return sshVault.importServers(
      candidates as SshImportCandidate[],
      options as SshBatchImportOptions | undefined,
    )
  })
  handle('ssh-vault:query-audit', 1, (_, query) =>
    sshAudit.query(query as SshAuditQuery | undefined),
  )
  handle('ssh-vault:export-audit', 0, () => sshAudit.exportJsonl())
  handle('ssh-vault:open-config', 1, async (_, serverId) => {
    if (serverId !== undefined && typeof serverId !== 'string') {
      throw new TypeError('serverId must be a string')
    }
    await openSshConfigFile(sshVault, serverId)
  })
  handle('ssh-vault:choose-key-file', 1, async ({ window }, currentPath) => {
    if (currentPath !== undefined && typeof currentPath !== 'string') {
      throw new TypeError('defaultPath must be a string')
    }
    const defaultPath = await resolveSshKeyDialogDefaultPath(currentPath)
    const options: Electron.OpenDialogOptions = {
      title: t('dialogs.chooseSshKey'),
      defaultPath,
      properties: ['openFile', 'showHiddenFiles', 'dontAddToRecent'],
    }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
  handle('ssh-vault:inspect-key-file', 1, (_, filePath) => {
    if (typeof filePath !== 'string') {
      throw new TypeError('filePath must be a string')
    }
    return inspectLocalSshKeyFile(filePath)
  })
}
