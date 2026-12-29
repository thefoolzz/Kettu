import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { EMBEDDED_CLAUDE_CLI } from '@shared/bundled-claude'
import type { Env } from '../find-command'
import { hostFetch } from '../network'

// This macOS edition runs the library inside Electron. Fetch the pinned, self-contained SDK
// directly on first use so neither npm nor an additional copy of Claude Code is required.
const version = '0.3.346'
const integrity =
  'WLrQu0V0WxareDXVlzk352Cv7Vmuri4GGyUIf1doTs9PfdIuk4zhbN6XzVbrNMJ0KIVIx6te/Fk0QcmPkCx0AQ=='
export function directSdk(name: string, wanted: string) {
  return (
    EMBEDDED_CLAUDE_CLI &&
    process.platform === 'darwin' &&
    name === '@anthropic-ai/claude-agent-sdk' &&
    wanted === version
  )
}
export async function installManagedSdk(
  dir: string,
  env: Env,
  timeoutMs: number,
  cancel?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = cancel ? AbortSignal.any([timeout, cancel]) : timeout
  const response = await hostFetch(
    'https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/-/claude-agent-sdk-' +
      version +
      '.tgz',
    { signal, redirect: 'error' },
  )
  if (!response.ok)
    throw new Error('Claude Agent SDK download failed (HTTP ' + response.status + ')')
  const archive = Buffer.from(await response.arrayBuffer())
  if (createHash('sha512').update(archive).digest('base64') !== integrity)
    throw new Error('Claude Agent SDK integrity check failed')
  const file = path.join(dir, 'sdk.tgz')
  const destination = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-agent-sdk')
  await mkdir(destination, { recursive: true })
  await writeFile(file, archive, { flag: 'wx', signal })
  await new Promise<void>((resolve, reject) => {
    execFile(
      '/usr/bin/tar',
      ['-xzf', file, '--strip-components', '1', '-C', destination],
      { env, signal },
      (error) => (error ? reject(error) : resolve()),
    )
  })
  await unlink(file)
}
