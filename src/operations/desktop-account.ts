import { createHash, hkdfSync } from 'node:crypto'
import {
  DESKTOP_CLIENT,
  normalizeClientField,
  normalizeClientName,
  normalizeDeviceId,
  type ClientInfo,
} from '@shared/account-api'
import { Access, hash, secret, type Principal } from './access'
import { check, Fault, object, str } from './database'
import type { Ledger } from './ledger'

const ACCESS_MS = 15 * 60_000
const RETRY_MS = 120_000
const CODE_MS = 120_000

type Fields = Record<string, unknown>
interface DesktopSession {
  id: string
  user: string
  refresh: string
  salt: string | null
  refreshed: number
  access_until: number
  expires: number
}

function metadata(fields: Fields, current?: ClientInfo): ClientInfo {
  const field = (name: string) => normalizeClientField(str(fields[name], 256))
  return {
    kind: 'desktop',
    name:
      fields.name === undefined
        ? (current?.name ?? '')
        : (normalizeClientName(str(fields.name)) ?? ''),
    os: fields.os === undefined ? (current?.os ?? '') : (field('os') ?? ''),
    arch: fields.arch === undefined ? (current?.arch ?? '') : (field('arch') ?? ''),
    version: fields.version == null ? (current?.version ?? null) : field('version'),
    device_id: normalizeDeviceId(fields.deviceId ?? fields.device_id) ?? current?.device_id,
  }
}

function parseInfo(raw: unknown) {
  let fields: Fields
  try {
    fields = object(JSON.parse(str(raw, 4096)))
  } catch {
    throw new Fault('invalid_request')
  }
  check(fields.kind === 'desktop', 'invalid_request')
  return metadata(fields)
}

function tokenResponse(access: string, refresh: string, ttl: number) {
  return {
    token_type: 'Bearer',
    access_token: access,
    refresh_token: refresh,
    expires_in: Math.floor(ttl / 1000),
  }
}

// The OAuth session is also the member session that owns gateway grants and appears in the console.
export class DesktopAccount {
  private readonly access: Access
  private readonly ledger: Ledger

  constructor(access: Access, ledger: Ledger) {
    this.access = access
    this.ledger = ledger
  }

  async authorize(body: Fields) {
    const request = object(body.request)
    const redirect = str(request.redirect_uri, 128)
    const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/callback$/.exec(redirect)?.[1]
    const challenge = str(request.code_challenge)
    const state = str(request.state, 256)
    check(
      request.client_id === DESKTOP_CLIENT &&
        port &&
        Number(port) <= 65535 &&
        request.code_challenge_method === 'S256' &&
        /^[A-Za-z0-9_-]{43}$/.test(challenge) &&
        /^[A-Za-z0-9_-]{16,256}$/.test(state),
      'invalid_request',
    )
    const info = parseInfo(request.client_info)
    const user = await this.access.authenticateMember(str(body.kind), body.email, body.password)
    const code = secret()
    const db = this.access.db
    await db.run(
      'INSERT INTO desktop_codes(hash,"user",redirect,challenge,info,expires) VALUES(?,?,?,?,?,?)',
      hash(code),
      user,
      redirect,
      challenge,
      JSON.stringify(info),
      db.now() + CODE_MS,
    )
    const callback = new URL(redirect)
    callback.search = new URLSearchParams({ code, state }).toString()
    return { redirect: callback.href }
  }

  async token(form: URLSearchParams) {
    check(form.get('client_id') === DESKTOP_CLIENT, 'invalid_client')
    const grant = form.get('grant_type')
    if (grant === 'refresh_token') return this.refresh(str(form.get('refresh_token')))
    check(grant === 'authorization_code', 'unsupported_grant_type')
    const verifier = str(form.get('code_verifier'))
    check(/^[A-Za-z0-9._~-]{43,128}$/.test(verifier), 'invalid_grant')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const db = this.access.db
    return db.transaction(async () => {
      const digest = hash(str(form.get('code')))
      const code = await db.one<{ user: string; info: string }>(
        'SELECT "user",info FROM desktop_codes WHERE hash=? AND redirect=? AND challenge=? AND expires>? FOR UPDATE',
        digest,
        form.get('redirect_uri'),
        challenge,
        db.now(),
      )
      check(code, 'invalid_grant')
      await db.run('DELETE FROM desktop_codes WHERE hash=?', digest)
      const access = await this.access.openMember(code.user, 'desktop')
      const actor = await this.access.actor(access, 'member')
      const refresh = secret()
      const now = db.now()
      await db.run(
        'INSERT INTO desktop_clients(id,info,refresh,refreshed,access_until) VALUES(?,?,?,?,?)',
        actor.id,
        code.info,
        hash(refresh),
        now,
        now + ACCESS_MS,
      )
      return tokenResponse(access, refresh, ACCESS_MS)
    })
  }

  private findSession(digest: string) {
    const db = this.access.db
    return db.one<DesktopSession>(
      `SELECT c.id,s."user",c.refresh,c.salt,c.refreshed,c.access_until,s.expires
       FROM desktop_clients c JOIN sessions s ON s.id=c.id
       WHERE s.expires>? AND (c.refresh=? OR (c.previous=? AND c.refreshed>?)) FOR UPDATE`,
      db.now(),
      digest,
      digest,
      db.now() - RETRY_MS,
    )
  }

  private refresh(token: string) {
    const db = this.access.db
    return db.transaction(async () => {
      const digest = hash(token)
      const session = await this.findSession(digest)
      check(session, 'invalid_grant')
      const retry = session.refresh !== digest
      const salt = retry ? session.salt : secret()
      check(salt, 'invalid_grant')
      // A lost response can be retried on either instance without storing bearer tokens in PostgreSQL.
      const pair = Buffer.from(hkdfSync('sha256', token, salt, 'kettu-desktop-refresh-v1', 64))
      const access = pair.subarray(0, 32).toString('base64url')
      const refresh = pair.subarray(32).toString('base64url')
      const now = db.now()
      const until = retry ? session.access_until : Math.min(now + ACCESS_MS, session.expires)
      if (!retry) {
        await db.run('UPDATE sessions SET hash=? WHERE id=?', hash(access), session.id)
        await db.run(
          'UPDATE desktop_clients SET previous=refresh,refresh=?,salt=?,refreshed=?,access_until=? WHERE id=?',
          hash(refresh),
          salt,
          now,
          until,
          session.id,
        )
      }
      return tokenResponse(access, refresh, until - now)
    })
  }

  async revoke(form: URLSearchParams) {
    check(form.get('client_id') === DESKTOP_CLIENT, 'invalid_client')
    await this.access.db.transaction(async () => {
      const session = await this.findSession(hash(str(form.get('token'))))
      if (session) await this.access.revoke(session.id, session.user)
    })
  }

  async profile(user: string) {
    const db = this.access.db
    const read = () => {
      const now = db.now()
      return db.get<{
        email: string
        active: boolean
        devices: number
        available: number
        held: number
        due: boolean
      }>(
        `SELECT m.email,p.active,b.available,b.held,p.pending OR b.expired AS due,
          (SELECT COUNT(*) FROM desktop_clients JOIN sessions USING(id)
           WHERE "user"=m.id AND expires>?) devices
        FROM members m CROSS JOIN LATERAL (
          SELECT COALESCE(BOOL_OR(ends>?),false) active,
            COALESCE(BOOL_OR(starts<=? AND issued=0),false) pending
          FROM periods WHERE "user"=m.id
        ) p CROSS JOIN LATERAL (
          SELECT COALESCE(SUM(remaining-held),0) available,COALESCE(SUM(held),0) held,
            COALESCE(BOOL_OR(expires<=? AND remaining>held),false) expired
          FROM batches WHERE "user"=m.id
        ) b WHERE m.id=?`,
        now,
        now,
        now,
        now,
        user,
      )
    }
    // One consistent snapshot suffices unless a period or balance needs a write.
    let row = await read()
    if (row.due) {
      row = await db.transaction(async () => {
        await this.ledger.advance(user)
        return read()
      })
    }
    return {
      account: { id: user, email: row.email, name: null, avatarUrl: null },
      subscription: { status: row.active ? 'active' : 'none' },
      plan: row.active
        ? { id: 'monthly', name: 'Monthly', maxDevices: null, storageBytes: 0 }
        : null,
      usage: { devices: row.devices, storageBytes: 0 },
      wallet: { availableMicroCny: row.available, heldMicroCny: row.held },
    }
  }

  async clients(actor: Principal) {
    const db = this.access.db
    const rows = await db.all<{ id: string; info: string; refreshed: number }>(
      `SELECT id,info,refreshed FROM desktop_clients JOIN sessions USING(id)
       WHERE "user"=? AND expires>? ORDER BY refreshed DESC LIMIT 200`,
      actor.user,
      db.now(),
    )
    return rows.map((row) => {
      const { name, os, kind, version } = JSON.parse(row.info) as ClientInfo
      return {
        id: row.id,
        name,
        os,
        kind,
        version,
        current: row.id === actor.id,
        lastUsedAt: new Date(row.refreshed).toISOString(),
      }
    })
  }

  async updateClient(actor: Principal, fields: Fields) {
    const db = this.access.db
    await db.transaction(async () => {
      const row = await db.get<{ info: string }>(
        'SELECT info FROM desktop_clients WHERE id=?',
        actor.id,
      )
      const next = metadata(fields, JSON.parse(row.info) as ClientInfo)
      await db.run('UPDATE desktop_clients SET info=? WHERE id=?', JSON.stringify(next), actor.id)
    })
  }
}
