import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { once } from 'node:events'
import { homedir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { migrateWallet, restore, snapshot } from './reconcile'
import { Database, int, str } from './database'
import { worksEndpoint } from './sharing/api'
import { configuredStore, trustedOrigin } from './sharing/storage'
import { readerServer } from './sharing/reader'
import { Works } from './sharing/works'
import { operationsServer } from './server'
import { managedRoutes } from './managed'
import { channelsFromEnvironment } from './gateway'

process.umask(0o077)
const data = resolve(process.env.KETTU_OPS_DATA || join(homedir(), '.kettu-operations'))
await mkdir(data, { recursive: true, mode: 0o700 })
const env = process.env
const passwordFile = env.KETTU_OPS_PASSWORD_FILE || join(data, 'pgpassword')
const db = new Database({
  hostname: str(env.PGHOST),
  port: int(Number(env.PGPORT), 1, 65535),
  database: str(env.PGDATABASE),
  username: str(env.PGUSER),
  password: (await readFile(passwordFile, 'utf8')).trim(),
})
const command = process.argv[2]
if (command === 'backup' || command === 'restore' || command === 'migrate-wallet') {
  try {
    const result =
      command === 'migrate-wallet'
        ? await migrateWallet(db)
        : command === 'backup'
          ? await snapshot(db, join(data, 'backups'), await configuredStore(env))
          : await restore(db, str(process.argv[3], 4096), await configuredStore(env))
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = result.report.differences ? 1 : 0
  } finally {
    await db.close()
  }
} else if (command === 'reader') {
  const works = await worksEndpoint(db, env)
  if (!(works instanceof Works)) throw new Error('Configure a private store and reader origin')
  const reader = readerServer(works)
  const port = int(Number(env.KETTU_WORKS_PORT ?? 4394), 1, 65535)
  reader.listen(port, env.KETTU_WORKS_BIND || '127.0.0.1')
  await once(reader, 'listening')
  console.log('Work reader ready on port ' + port)
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => reader.close(() => db.close()))
} else {
  await db.initialize()
  await start()
}
async function start() {
  const host = env.KETTU_OPS_HOST || '127.0.0.1'
  const site = fileURLToPath(new URL('./site/', import.meta.url))
  const port = int(Number(env.KETTU_OPS_PORT ?? 4391), 1, 65535)
  const channels = channelsFromEnvironment(env)
  const publishRoutes = env.KETTU_OPS_ENV !== 'local'
  if (publishRoutes && (env.KETTU_OPS_ENV === 'test' || env.KETTU_OPS_LIVE_USERS !== undefined)) {
    await db.transaction(async () => {
      await db.run("DELETE FROM config WHERE name LIKE 'live:%'")
      for (const user of env.KETTU_OPS_LIVE_USERS?.split(',') ?? []) {
        if (/^U-[a-f0-9]{20}$/.test(user.trim())) await db.set('live:' + user.trim(), 'yes')
      }
    })
  }
  const providerKeyFile = env.KETTU_OPS_PROVIDER_KEY_FILE || join(data, 'provider-key')
  const providerKey = await readFile(providerKeyFile).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT' || env.KETTU_OPS_PROVIDER_KEY_FILE) throw error
    return undefined
  })
  const { server } = await operationsServer(db, site, {
    channels,
    works: await worksEndpoint(db, env),
    siteOrigin: env.KETTU_OPS_SITE_ORIGIN
      ? trustedOrigin(env.KETTU_OPS_SITE_ORIGIN).origin
      : undefined,
    providerKey,
    managed: await managedRoutes(env),
    gatewayOrigin:
      env.KETTU_OPS_ENV === 'local' && env.KETTU_OPS_GATEWAY_ORIGIN
        ? new URL(env.KETTU_OPS_GATEWAY_ORIGIN).origin
        : undefined,
    publicHost: host,
    publishRoutes,
    async saveInitialPassword(value) {
      const file = join(data, 'admin-initial-password')
      const temporary = file + '.' + crypto.randomUUID()
      await writeFile(temporary, value + '\n', { mode: 0o600, flag: 'wx' })
      await rename(temporary, file)
      console.log('Initial password for admin saved to ' + file)
    },
  })
  server.listen(port, host === '127.0.0.1' ? host : '0.0.0.0')
  await once(server, 'listening')
  const origin = 'http://' + host + ':' + port
  console.log('Kettu operations (test payments only) ' + origin + '/admin')
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => server.close(() => db.close()))
  }
}
