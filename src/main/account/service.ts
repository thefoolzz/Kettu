// The account service's interface as main and the daemon use it: the shared client, with what
// takes Node.js, the random values a sign-in needs and the service's address from the environment.

import { createHash, randomBytes } from 'node:crypto'
import { EMBEDDED_CLAUDE_CLI } from '@shared/bundled-claude'
import { ACCOUNT_URL, type Me } from '@shared/account-api'
import { PUSH_URL, PUSH_URL_ENV, pushUrlFrom } from '@shared/remote/push'
import { RELAY_URL, RELAY_URL_ENV, relayUrlFrom } from '@shared/remote/relay'
import type { Logger } from '../log'

export * from '@shared/account-api'

/** Points a development run at another copy of the service and its pages. */
export const ACCOUNT_URL_ENV = 'KETTU_ACCOUNT_URL'

/** The website and its API, as `KETTU_ACCOUNT_URL` or the project's own. */
export function accountBaseUrl(env: NodeJS.ProcessEnv): string {
  const raw = env[ACCOUNT_URL_ENV]?.trim()
  if (!raw) return EMBEDDED_CLAUDE_CLI ? 'http://192.168.1.19:4391' : ACCOUNT_URL
  const url = URL.parse(raw)
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.search || url.hash) {
    throw new Error(`${ACCOUNT_URL_ENV} must be an http or https URL without a query`)
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '')
}

export function serviceUrls(env: NodeJS.ProcessEnv, log: Pick<Logger, 'error'>) {
  let accountBase = accountBaseUrl({})
  let relayUrl = EMBEDDED_CLAUDE_CLI ? 'https://192.168.1.19:4393' : RELAY_URL
  try {
    accountBase = accountBaseUrl(env)
  } catch (error) {
    log.error(`Signing in to ${accountBase} instead`, error)
  }
  try {
    relayUrl = relayUrlFrom(env[RELAY_URL_ENV]?.trim() || relayUrl)
  } catch (error) {
    log.error(`Using the relay at ${relayUrl} instead`, error)
  }
  let pushUrl = EMBEDDED_CLAUDE_CLI ? new URL(accountBase).origin : PUSH_URL
  try {
    pushUrl = pushUrlFrom(env[PUSH_URL_ENV]?.trim() || pushUrl)
  } catch (error) {
    log.error(`Using the push gateway at ${pushUrl} instead`, error)
  }
  return { accountBase, relayUrl, pushUrl }
}

export function accountLimits({ workOrigin, plan, usage, points, wallet }: Me) {
  return {
    ...(workOrigin !== undefined && { workOrigin }),
    plan,
    usage,
    points,
    ...(wallet && { wallet }),
  }
}

export interface Pkce {
  verifier: string
  challenge: string
}

/** A code verifier of 43 characters and its S256 challenge (RFC 7636). */
export function newPkce(): Pkce {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

export function newState(): string {
  return randomBytes(24).toString('base64url')
}
