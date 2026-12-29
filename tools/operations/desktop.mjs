import { spawn } from 'node:child_process'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

const target = process.argv[2]
if (target !== 'local' && target !== 'test') throw new Error('Choose local or test')
const config = parseEnv(await readFile(new URL('./' + target + '.env', import.meta.url), 'utf8'))
const host = config.KETTU_OPS_HOST ?? '127.0.0.1'
const external = target === 'test' ? process.env.KETTU_OPS_SITE_ORIGIN : undefined
if (external && (new URL(external).origin !== external || !external.startsWith('https://')))
  throw new Error('Use a canonical HTTPS origin for the account server')
const account = external || new URL('http://' + host + ':' + config.KETTU_OPS_PORT).origin
const profile = join(
  homedir(),
  '.kettu-operations',
  'desktop-' + target + (external ? '-' + encodeURIComponent(new URL(external).host) : ''),
)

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

console.log('Kettu desktop', target, account, profile)
const executable =
  'dist/claude-local/mac-arm64/Kettu Claude Test.app/Contents/MacOS/Kettu Claude Test'
await access(executable).catch(() => {
  throw new Error('Build the desktop test edition with pnpm package:claude first.')
})
const child = spawn(executable, ['--user-data-dir=' + profile], {
  stdio: 'inherit',
  env: {
    ...process.env,
    KETTU_ACCOUNT_URL: account,
    KETTU_RELAY_URL: 'https://192.168.1.19:4393',
    // Keep the test credential on the platform origin even when no push gateway is available.
    KETTU_PUSH_URL: account,
  },
})
child.once('exit', (code) => {
  process.exitCode = code ?? 1
})
