import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { schema, initialCatalog } from './schema'

export class Fault extends Error {
  readonly status: number
  constructor(code: string, status = 400) {
    super(code)
    this.status = status
  }
}
export function check(value: unknown, code = 'invalid', status = 400): asserts value {
  if (!value) throw new Fault(code, status)
}
export function str(value: unknown, max = 128): string {
  check(typeof value === 'string' && value.trim() && value.length <= max)
  return value.trim()
}
export function key(value: unknown) {
  const id = str(value)
  check(/^[a-zA-Z0-9_.:-]+$/.test(id))
  return id
}
export function int(value: unknown, min = 0, max = 1_000_000) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max)
  return value
}
export function object(value: unknown): Record<string, unknown> {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}
export const uid = (prefix: string) => prefix + '-' + randomUUID().replaceAll('-', '').slice(0, 20)
export const DAY = 86_400_000

type Value = string | number | Buffer | null
interface Connection {
  unsafe<T = unknown>(query: string, params?: Value[]): Promise<T[] & { count: number }>
}
interface Pool extends Connection {
  begin<T>(apply: (sql: Connection) => Promise<T>): Promise<T>
  close(): Promise<void>
}
export interface PostgresOptions {
  hostname: string
  port: number
  database: string
  username: string
  password: string
}

function parameters(sql: string) {
  let i = 0
  return sql.replace(/[?]/g, () => '$' + ++i)
}

export class Database {
  private readonly pool: Pool
  private readonly active = new AsyncLocalStorage<Connection>()
  readonly now: () => number
  constructor(options: PostgresOptions, now = Date.now) {
    const { SQL } = (
      globalThis as typeof globalThis & {
        Bun: {
          SQL: new (
            options: PostgresOptions & {
              adapter: 'postgres'
              max: number
              connectionTimeout: number
            },
          ) => Pool
        }
      }
    ).Bun
    this.pool = new SQL({ ...options, adapter: 'postgres', max: 8, connectionTimeout: 8 })
    this.now = now
  }
  async initialize(seed = true) {
    await this.transaction(async () => {
      await this.connection.unsafe(schema)
      if (!seed) return
      const unit = await this.config('walletUnit')
      if (!unit && !(await this.one('SELECT 1 FROM rates UNION ALL SELECT 1 FROM members LIMIT 1')))
        await this.set('walletUnit', 'microCny')
      else check(unit === 'microCny', 'walletMigrationRequired')
      await this.connection.unsafe(initialCatalog)
    })
  }
  private get connection() {
    return this.active.getStore() ?? this.pool
  }
  async run(sql: string, ...values: Value[]) {
    const result = await this.connection.unsafe(parameters(sql), values)
    return { changes: result.count }
  }
  async bytes(sql: string, ...values: Value[]) {
    // Read bytea directly. The JSON row adapter would hex-encode the entire file.
    const [row] = await this.connection.unsafe<{ data: Buffer }>(parameters(sql), values)
    return row?.data
  }
  async all<T>(sql: string, ...values: Value[]): Promise<T[]> {
    // JSON preserves numeric fields for int8 amounts, timestamps and aggregate results.
    const rows = await this.connection.unsafe<{ item: T }>(
      "SELECT to_jsonb(record) - 'rowid' AS item FROM (" + parameters(sql) + ') AS record',
      values,
    )
    return rows.map((row) => row.item)
  }
  async one<T>(sql: string, ...values: Value[]): Promise<T | undefined> {
    return (await this.all<T>(sql, ...values))[0]
  }
  async get<T>(sql: string, ...values: Value[]): Promise<T> {
    const found = await this.one<T>(sql, ...values)
    check(found, 'missing', 404)
    return found
  }
  async number(sql: string, ...values: Value[]) {
    const row = await this.get<Record<string, number>>(sql, ...values)
    return Number(Object.values(row)[0] ?? 0)
  }
  async transaction<T>(apply: () => Promise<T>): Promise<T> {
    if (this.active.getStore()) return apply()
    return this.pool.begin(async (sql) => {
      // Both service instances must serialize balance, capacity and approval checks with writes.
      await sql.unsafe('SELECT pg_advisory_xact_lock(hashtextextended(current_schema(), 0))')
      return this.active.run(sql, apply)
    })
  }
  // Serialize changes for a single library without holding the wallet's global write lock.
  async library<T>(owner: string, apply: () => Promise<T>): Promise<T> {
    check(!this.active.getStore())
    return this.pool.begin(async (sql) => {
      await sql.unsafe('SELECT pg_advisory_xact_lock(hashtextextended($1, 1))', [owner])
      return this.active.run(sql, apply)
    })
  }
  async audit(actor: string, action: string, target: string, detail = '') {
    await this.run(
      'INSERT INTO audit VALUES (?,?,?,?,?,?)',
      uid('A'),
      actor,
      action,
      target,
      detail,
      this.now(),
    )
  }
  async config(name: string) {
    return (
      (await this.one<{ value: string }>('SELECT value FROM config WHERE name=?', name))?.value ??
      ''
    )
  }
  async set(name: string, value: string) {
    await this.run(
      'INSERT INTO config VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',
      name,
      value,
    )
  }
  async close() {
    await this.pool.close()
  }
}
