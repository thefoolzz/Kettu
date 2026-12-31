import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile, readlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { connect } from 'node:tls'
import { parseEnv } from 'node:util'

const target = process.argv[2]
if (target !== 'local' && target !== 'test') throw new Error('Choose local or test')
const local = parseEnv(await readFile(new URL('./local.env', import.meta.url), 'utf8'))
const data = resolve(process.env.KETTU_OPS_DATA || join(homedir(), '.kettu-operations'))
const test = target === 'test'
const external = test ? process.env.KETTU_OPS_SITE_ORIGIN : undefined
if (external && (new URL(external).origin !== external || !external.startsWith('https://')))
  throw new Error('Use a canonical HTTPS origin for the account server')
const port = Number(process.env.KETTU_OPS_PORT || local.KETTU_OPS_PORT)
if (!test && (!Number.isInteger(port) || port < 1 || port > 65535))
  throw new Error('Invalid local Operations port')
const account = test ? external || local.KETTU_OPS_TEST_ORIGIN : 'http://127.0.0.1:' + port
const profile = join(
  data,
  'desktop-' +
    target +
    (external
      ? '-' + encodeURIComponent(new URL(external).host)
      : !test && port !== Number(local.KETTU_OPS_PORT)
        ? '-' + port
        : ''),
)

// Electron would otherwise just focus the old bundle, even after a fresh build.
const lock = await readlink(join(profile, 'SingletonLock')).catch(() => '')
const pid = Number(lock.match(/-(\d+)$/)?.[1])
if (pid > 0) {
  try {
    process.kill(pid, 0)
    throw new Error('Quit the running Kettu for ' + target + ' before starting this workspace.')
  } catch (error) {
    if (error.code !== 'ESRCH') throw error
  }
}

// Keep each issuer's refresh tokens and paired devices in its own development profile.
await mkdir(profile, { recursive: true, mode: 0o700 })
try {
  const initial = {
    version: 1,
    cloud: { enabled: true },
    remote: { enabled: false, relay: false, officialRelay: false, communityRelay: false },
  }
  await writeFile(join(profile, 'settings.json'), JSON.stringify(initial), {
    mode: 0o600,
    flag: 'wx',
  })
} catch (error) {
  if (error.code !== 'EEXIST') throw error
}

const desktop = {
  ...process.env,
  KETTU_USER_DATA: profile,
  KETTU_ACCOUNT_URL: account,
  KETTU_RELAY_URL: local.KETTU_RELAY_URL,
  KETTU_PUSH_URL: account,
  KETTU_BUNDLED_CLAUDE: '0',
}
delete desktop.KETTU_DESKTOP_WORKS_URL
delete desktop.KETTU_DESKTOP_WORKS_PIN

// Verify the LAN certificate with its own CA before pinning this run's work requests.
async function writerPin(origin) {
  const url = new URL(origin)
  if (
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    url.hostname !== new URL(account).hostname
  )
    throw new Error('Expected the HTTPS writer on the test account host')
  const file = process.env.KETTU_WORKS_CA_FILE ?? local.KETTU_WORKS_CA_FILE
  const socket = connect({
    host: url.hostname,
    port: Number(url.port || 443),
    ca: file ? await readFile(resolve(data, file)) : undefined,
    signal: AbortSignal.timeout(5000),
  })
  try {
    await once(socket, 'secureConnect')
    const key = socket.getPeerX509Certificate().publicKey.export({ type: 'spki', format: 'der' })
    return createHash('sha256').update(key).digest('base64url')
  } finally {
    socket.destroy()
  }
}

async function ready() {
  let response
  try {
    response = await fetch(account + '/health', {
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
  } catch (error) {
    if (!test && error.cause?.code === 'ECONNREFUSED') return false
    throw error
  }
  const health = await response.json()
  if (!response.ok || !health.ok || health.environment !== target || health.works !== 'proxy')
    throw new Error(
      'Expected ' +
        target +
        ' Operations with a works proxy at ' +
        account +
        '. Restart the service from the current build.',
    )
  if (!test && (health.gateway !== 'direct' || health.modelSource !== 'database'))
    throw new Error(
      'Expected a database-backed model gateway at ' +
        account +
        '. Restart with pnpm dev:operations.',
    )
  return true
}

// The service can outlive its static files when a developer cleans out/.
async function signInPageReady() {
  const response = await fetch(account + '/signin/app/', {
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  })
  await response.body?.cancel()
  return response.ok && response.headers.get('content-type')?.startsWith('text/html')
}

async function run(script, env = process.env) {
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', script], {
    stdio: 'inherit',
    env,
  })
  const stop = () => child.kill()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    const [code] = await once(child, 'exit')
    if (code !== 0) throw new Error('pnpm ' + script + ' failed')
  } finally {
    process.off('SIGTERM', stop)
    process.off('SIGINT', stop)
  }
}

let service
try {
  if (!external && !(await ready())) {
    await run('build:operations')
    service = spawn(
      'bun',
      ['--env-file=tools/operations/local.env', 'out/operations/service.mjs'],
      {
        stdio: 'inherit',
      },
    )
    await once(service, 'spawn')
    const deadline = Date.now() + 30000
    while (!(await ready())) {
      if (service.exitCode !== null || service.signalCode)
        throw new Error('Local Operations exited during startup')
      if (Date.now() >= deadline) throw new Error('Local Operations did not start at ' + account)
      await delay(250)
    }
  }
  if (!test && !(await signInPageReady())) {
    await run('build:operations')
    if (!(await signInPageReady())) {
      throw new Error(
        'Sign-in page unavailable at ' + account + '. Check the local Operations service.',
      )
    }
  }
  if (test && !external) {
    const writer = process.env.KETTU_WORKS_UPSTREAM || local.KETTU_WORKS_UPSTREAM
    desktop.KETTU_DESKTOP_WORKS_PIN = await writerPin(writer)
    desktop.KETTU_DESKTOP_WORKS_URL = writer
  }
  console.log('Kettu desktop', target, account, profile)
  await run('dev', desktop)
} finally {
  service?.kill()
}
