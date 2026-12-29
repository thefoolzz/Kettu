import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { passwordLimits, type StaffRole } from '@shared/operations'
import { check, Database, int, key, object, str, uid } from './database'

export type Principal = { id: string; user: string; role: StaffRole | 'member' | 'gateway' }
export type Staff = { id: string; user: string; role: StaffRole }
export const secret = () => randomBytes(32).toString('base64url')
export const hash = (token: string) => createHash('sha256').update(token).digest('hex')
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 }, (err, value) =>
      err ? reject(err) : resolve(value),
    )
  })
function staffName(value: unknown) {
  const username = str(value, 48)
  check(/^[a-zA-Z][a-zA-Z0-9_.:-]*$/.test(username) && !/^u-/i.test(username), 'invalidStaffName')
  return username
}
function password(value: unknown) {
  check(
    typeof value === 'string' &&
      value.trim().length >= passwordLimits.staffMin &&
      value.length <= passwordLimits.max,
    'passwordLength',
  )
  return value
}
async function passwordDigest(value: unknown) {
  const salt = secret()
  const proof = await derive(password(value), salt)
  return salt + '.' + proof.toString('hex')
}
type Credential = { id: string; digest: string; temporary: number }
const roles: StaffRole[] = ['owner', 'support', 'finance', 'operator', 'auditor']
const rights: Record<StaffRole, string[]> = {
  owner: ['*'],
  support: ['extend', 'grant', 'refund', 'reverse', 'retry', 'revoke'],
  finance: [
    'dailyReport',
    'approve:extend',
    'approve:grant',
    'approve:refund',
    'approve:reverse',
    'approve:release',
    'approve:price',
    'approve:changeChannel',
    'approve:publishModel',
    'approve:product',
    'retry',
  ],
  operator: [
    'addChannel',
    'stopChannel',
    'changeChannel',
    'publishModel',
    'release',
    'product',
    'price',
    'pause',
    'notice',
    'lock',
    'payments',
    'retry',
  ],
  auditor: [],
}
export function permit(staff: Staff, action: string) {
  check(staff.role === 'owner' || rights[staff.role]?.includes(action), 'forbidden', 403)
}
export class Access {
  readonly db: Database
  constructor(db: Database) {
    this.db = db
  }
  async initialize(saveInitialPassword: (value: string) => Promise<void>) {
    const db = this.db
    await db.transaction(async () => {
      if (await db.one("SELECT 1 FROM staff WHERE role='owner'")) return
      const initial = secret()
      const digest = await passwordDigest(initial)
      await db.run(
        "INSERT INTO staff(id,role,digest,temporary) VALUES('admin','owner',?,1)",
        digest,
      )
      await db.audit('system', 'createOwner', 'admin')
      // Keep the shared startup lock until the first sign-in password is safely delivered.
      await saveInitialPassword(initial)
    })
  }
  private async issue(
    user: string,
    scope: 'staff' | 'member' | 'gateway',
    device: string,
    ttl: number,
    parent?: string,
  ) {
    const token = secret()
    const db = this.db
    const id = uid('S')
    await db.run(
      'INSERT INTO sessions VALUES(?,?,?,?,?,?,?)',
      id,
      user,
      device,
      hash(token),
      scope,
      db.now(),
      db.now() + ttl,
    )
    if (parent) await db.set('parent:' + id, parent)
    return token
  }
  private async startSession(id: string) {
    await this.db.audit(id, 'login', id)
    return { token: await this.issue(id, 'staff', 'admin', 8 * 3_600_000) }
  }
  private async verify(id: string, raw: unknown) {
    check(typeof raw === 'string' && raw.length <= passwordLimits.max, 'staffCredentials', 401)
    const account = await this.db.one<Credential>(
      'SELECT id,digest,temporary FROM staff WHERE lower(id)=lower(?) AND enabled=1',
      id,
    )
    const [salt, saved] = account?.digest.split('.') ?? []
    const proof = await derive(raw, salt ?? secret())
    check(
      account && saved && timingSafeEqual(Buffer.from(saved, 'hex'), proof),
      'staffCredentials',
      401,
    )
    return account
  }
  private async replacePassword(account: Credential, digest: string) {
    const db = this.db
    check(
      (
        await db.run(
          'UPDATE staff SET digest=?,temporary=0 WHERE id=? AND digest=? AND enabled=1',
          digest,
          account.id,
          account.digest,
        )
      ).changes,
      'staffCredentials',
      401,
    )
    await db.run(`DELETE FROM sessions WHERE scope='staff' AND "user"=?`, account.id)
    await db.audit(account.id, 'changePassword', account.id)
  }
  async signInStaff(body: Record<string, unknown>) {
    const db = this.db
    const account = await this.verify(staffName(body.username), body.password)
    let replacement: string | undefined
    if (account.temporary && body.newPassword !== undefined) {
      check(body.password !== body.newPassword, 'passwordUnchanged')
      replacement = await passwordDigest(body.newPassword)
    }
    return db.transaction(async () => {
      // Reset or disable may have completed while scrypt was running.
      check(
        await db.one(
          'SELECT 1 FROM staff WHERE id=? AND digest=? AND enabled=1',
          account.id,
          account.digest,
        ),
        'staffCredentials',
        401,
      )
      if (account.temporary) {
        if (!replacement) return { mustChange: true }
        await this.replacePassword(account, replacement)
      }
      return this.startSession(account.id)
    })
  }
  async changePassword(token: string, body: Record<string, unknown>) {
    const account = await this.verify((await this.staff(token)).user, body.password)
    check(body.password !== body.newPassword, 'passwordUnchanged')
    const digest = await passwordDigest(body.newPassword)
    await this.db.transaction(async () => {
      await this.staff(token)
      await this.replacePassword(account, digest)
    })
  }
  async manageStaff(token: string, body: Record<string, unknown>) {
    const action = key(body.action)
    check(action === 'newStaff' || action === 'resetPassword' || action === 'staff')
    permit(await this.staff(token), action)
    const id = staffName(body.target)
    const reason = str(body.reason, 300)
    const values = object(body.values)
    const digest = action === 'staff' ? undefined : await passwordDigest(values.password)
    const db = this.db
    await db.transaction(async () => {
      const actor = await this.staff(token)
      permit(actor, action)
      const current = await db.one<{ id: string; role: StaffRole }>(
        'SELECT id,role FROM staff WHERE lower(id)=lower(?)',
        id,
      )
      check(current?.role !== 'owner', 'forbidden', 403)
      if (action === 'newStaff') check(!current, 'staffExists', 409)
      else check(current, 'missing', 404)
      const target = current?.id ?? id
      if (action === 'resetPassword') {
        await db.run('UPDATE staff SET digest=?,temporary=1 WHERE id=?', digest!, target)
        await db.audit(actor.user, action, target, reason)
      } else {
        const role = key(values.role)
        check(roles.includes(role as StaffRole) && role !== 'owner', 'forbidden', 403)
        const enabled = int(values.enabled, 0, 1)
        if (action === 'newStaff') {
          await db.run(
            'INSERT INTO staff(id,role,enabled,digest,temporary) VALUES(?,?,?,?,1)',
            target,
            role,
            enabled,
            digest!,
          )
        } else {
          await db.run('UPDATE staff SET role=?,enabled=? WHERE id=?', role, enabled, target)
        }
        await db.audit(actor.user, action, target, JSON.stringify({ reason, role, enabled }))
      }
      await db.run(`DELETE FROM sessions WHERE scope='staff' AND "user"=?`, target)
    })
  }
  async authenticateMember(action: string, email: unknown, raw: unknown) {
    const username = str(email, 180).toLowerCase()
    check(
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(username) &&
        typeof raw === 'string' &&
        raw.length >= passwordLimits.memberMin &&
        raw.length <= passwordLimits.max,
      'credentials',
    )
    const db = this.db
    const member = await db.one<{ id: string; digest: string }>(
      'SELECT id,digest FROM members WHERE email=?',
      username,
    )
    const salt = member?.digest.split('.')[0] ?? secret()
    const proof = await derive(raw, salt)
    if (action === 'signUp') {
      return db.transaction(async () => {
        check(
          !member && !(await db.one('SELECT 1 FROM members WHERE email=?', username)),
          'registered',
          409,
        )
        const user = uid('U')
        await db.run(
          'INSERT INTO members VALUES(?,?,?,0,?)',
          user,
          username,
          salt + '.' + proof.toString('hex'),
          db.now(),
        )
        return user
      })
    }
    check(
      action === 'signIn' &&
        member &&
        timingSafeEqual(Buffer.from(member.digest.split('.')[1]!, 'hex'), proof),
      'credentials',
      401,
    )
    return member.id
  }
  async signIn(action: string, email: unknown, raw: unknown, device: string) {
    return this.openMember(await this.authenticateMember(action, email, raw), device)
  }
  openMember(user: string, device: string) {
    return this.issue(user, 'member', device, 12 * 3_600_000)
  }
  async actor(
    token: string,
    scope: 'member' | 'staff' | 'gateway',
    refusal: 'unauthorized' | 'invalid_token' = 'unauthorized',
  ): Promise<Principal> {
    const db = this.db
    const row = await db.one<{ id: string; user: string }>(
      `SELECT s.id,s."user" FROM sessions s WHERE s.hash=? AND s.expires>? AND s.scope=?
       AND NOT EXISTS (SELECT 1 FROM desktop_clients WHERE id=s.id AND access_until<=?)
       AND (s.scope<>'gateway' OR EXISTS (
         SELECT 1 FROM config c JOIN sessions parent ON parent.id=c.value
         WHERE c.name='parent:'||s.id AND parent."user"=s."user"
           AND parent.scope='member' AND parent.expires>?
       ))`,
      hash(token),
      db.now(),
      scope,
      db.now(),
      db.now(),
    )
    check(row, refusal, 401)
    if (scope === 'staff') {
      const staff = await db.one<{ role: StaffRole }>(
        'SELECT role FROM staff WHERE id=? AND enabled=1',
        row.user,
      )
      check(staff, 'unauthorized', 401)
      return { ...row, role: staff.role }
    }
    return { ...row, role: scope }
  }
  async staff(token: string): Promise<Staff> {
    const actor = await this.actor(token, 'staff')
    check(actor.role !== 'member' && actor.role !== 'gateway', 'forbidden', 403)
    return { ...actor, role: actor.role }
  }
  async gateway(actor: Principal) {
    check(actor.role === 'member', 'forbidden', 403)
    return this.issue(actor.user, 'gateway', 'gateway', 30 * 60_000, actor.id)
  }
  // A local member action only needs a gateway credential for this one call.
  async withGateway<T>(actor: Principal, send: (token: string) => Promise<T>) {
    const token = await this.gateway(actor)
    try {
      return await send(token)
    } finally {
      await this.db.run(
        `WITH revoked AS (DELETE FROM sessions WHERE scope='gateway' AND hash=? RETURNING id)
         DELETE FROM config WHERE name IN (SELECT 'parent:'||id FROM revoked)`,
        hash(token),
      )
    }
  }
  async revoke(id: string, user: string, scope: 'member' | 'staff' = 'member') {
    const result = await this.db.run(
      'DELETE FROM sessions WHERE id=? AND "user"=? AND scope=?',
      key(id),
      user,
      scope,
    )
    check(result.changes, 'missing', 404)
    if (scope === 'member') {
      await this.db.run(
        `DELETE FROM sessions WHERE scope='gateway' AND "user"=? AND 'parent:'||id IN (SELECT name FROM config WHERE value=?)`,
        user,
        id,
      )
      await this.db.run("DELETE FROM config WHERE name LIKE 'parent:%' AND value=?", id)
    }
  }
}
