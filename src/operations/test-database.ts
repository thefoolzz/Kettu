import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { Database } from './database'

// These integration suites use a disposable PostgreSQL server on the test runner's loopback.
export const postgresTests = !!process.versions.bun && !!process.env.KETTU_OPS_TEST_PASSWORD_FILE

export async function testDatabase(now = Date.now, initialize = true) {
  const options = {
    hostname: '127.0.0.1',
    port: Number(process.env.KETTU_OPS_TEST_PORT ?? 5432),
    username: 'postgres',
    database: 'kettu_ops_unit',
    password: (await readFile(process.env.KETTU_OPS_TEST_PASSWORD_FILE!, 'utf8')).trim(),
  }
  const manager = new Database(options)
  const database = 'test_' + randomUUID().replaceAll('-', '')
  await manager.run('CREATE DATABASE ' + database)
  const db = new Database({ ...options, database }, now)
  const close = db.close.bind(db)
  db.close = async () => {
    await close()
    await manager.run('DROP DATABASE ' + database)
    await manager.close()
  }
  if (initialize) await db.initialize()
  return db
}
