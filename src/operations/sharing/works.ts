import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { parseAccessCode } from '@shared/sharing'
import {
  type CloudLink,
  type CloudManifest,
  type CloudWork,
  type WorkLibrary,
  CLOUD_LINK,
} from '@shared/cloud-works'
import { check, DAY, Fault, int, str, type Database } from '../database'
import { hash, secret } from '../access'
import {
  identifier,
  fingerprint,
  trustedOrigin,
  verified,
  type ObjectStore,
  type StoredFile,
} from './storage'
import { id, manifestOf, verifyFile } from './validation'

export interface WorksOptions {
  store: ObjectStore
  origin: string
  limit: number
  sharing: boolean
  codeOnly?: boolean
  uploadsPaused?: boolean
  members?: ReadonlySet<string>
}
const UPLOAD_TTL = 30 * 60_000
const MAX_WORKS = 100
const derive = promisify(scrypt)
interface Upload {
  id: string
  fingerprint: string
  manifest: string | null
  title: string | null
  result: string | null
  expires: number
}
interface Revision {
  id: string
  revision: string
}
type LibraryRow = Omit<CloudWork, 'link'> & { link: Omit<CloudLink, 'url'> | null }
const columns = `SELECT w.id,w.source,w.revision,w.updated,v.title,v.kind AS type,v.version,v.bytes,
 CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object(
 'id',l.id,'title',p.title,'revision',l.revision,'generation',l.generation,'version',p.version,
 'access',l.access,'publishId',l.request,'createdAt',l.created,'bytes',p.bytes) END AS link
 FROM cloud_works w JOIN cloud_versions v ON v.id=w.revision AND v.work=w.id
 LEFT JOIN cloud_links l ON l.work=w.id LEFT JOIN cloud_versions p ON p.id=l.revision AND p.work=w.id`
function requestId(value: unknown) {
  const key = str(value, 36)
  check(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(key))
  return key
}
function slug() {
  return Array.from(randomBytes(10), (byte) => 'abcdefghijklmnopqrstuvwxyz234567'[byte % 32]).join(
    '',
  )
}
export function pageOrigin(origin: string, host: string) {
  check(CLOUD_LINK.test(host) || /^w-[a-f0-9]{32}$/.test(host))
  const url = trustedOrigin(origin)
  url.hostname = host + '.' + url.hostname
  return url.origin
}
async function accessOf(data: Record<string, unknown>) {
  if (data.access === 'public') {
    check(data.code === undefined)
    return { access: 'public', proof: null }
  }
  const code = parseAccessCode(data.code)
  check(data.access === 'code' && code, 'invalid_code')
  const salt = secret()
  const proof = (await derive(code, salt, 32)) as Buffer
  return { access: 'code', proof: salt + '.' + proof.toString('hex') }
}
export async function matchesCode(value: unknown, proof: string) {
  const code = parseAccessCode(value)
  if (!code) return false
  const [salt, hex] = proof.split('.')
  const key = (await derive(code, salt!, 32)) as Buffer
  return timingSafeEqual(key, Buffer.from(hex!, 'hex'))
}

export class Works {
  constructor(
    readonly db: Database,
    readonly options: WorksOptions,
  ) {
    const site = trustedOrigin(options.origin)
    check(
      site.hostname === 'localhost' ||
        (site.protocol === 'https:' && /^[a-z][a-z0-9.-]*\.[a-z]+$/.test(site.hostname)),
      'invalid_origin',
    )
    int(options.limit, 1, Number.MAX_SAFE_INTEGER)
  }
  enabled(user: string) {
    return !this.options.members || this.options.members.has(user)
  }
  get policy() {
    const { sharing, origin, codeOnly = false, uploadsPaused = false } = this.options
    return { sharing, origin, codeOnly, uploadsPaused }
  }
  allows(access: unknown) {
    return this.options.sharing && !(this.options.codeOnly && access === 'public')
  }
  async usage(user: string) {
    const bytes = await this.db.number(
      `SELECT COALESCE(sum(v.bytes),0) FROM cloud_versions v JOIN cloud_works w ON v.work=w.id WHERE w.owner=?`,
      user,
    )
    return { bytes, limit: this.options.limit }
  }
  private present(row: LibraryRow): CloudWork {
    return {
      ...row,
      link: row.link
        ? { ...row.link, url: pageOrigin(this.options.origin, row.link.id) + '/' }
        : null,
    }
  }
  async list(user: string): Promise<WorkLibrary> {
    const rows = await this.db.all<LibraryRow>(
      columns + ' WHERE w.owner=? ORDER BY w.updated DESC,w.id',
      user,
    )
    return {
      works: rows.map((row) => this.present(row)),
      usage: await this.usage(user),
      ...this.policy,
    }
  }
  private async current(user: string, work: string) {
    return this.present(
      await this.db.get<LibraryRow>(columns + ' WHERE w.owner=? AND w.id=?', user, id(work)),
    )
  }
  private async lock<T>(user: string, fn: () => Promise<T>) {
    return this.db.library(user, async () => {
      check(
        this.enabled(user) &&
          (await this.db.one('SELECT 1 FROM members WHERE id=? AND locked=0', user)),
        'forbidden',
        403,
      )
      return fn()
    })
  }
  private async reservation(user: string, manifest: CloudManifest, except: string) {
    const { db } = this
    let bytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0)
    if (manifest.work) {
      const old = await this.current(user, manifest.work)
      check(old.source === manifest.source && old.revision === manifest.expected, 'conflict', 409)
      if (old.link?.revision !== old.revision) bytes = Math.max(0, bytes - old.bytes)
    } else {
      check(
        !(await db.one(
          'SELECT 1 FROM cloud_works WHERE owner=? AND source=?',
          user,
          manifest.source,
        )),
        'conflict',
        409,
      )
      check(
        (await db.number('SELECT count(*) FROM cloud_works WHERE owner=?', user)) < MAX_WORKS,
        'storage_full',
        413,
      )
    }
    const reserved = await db.number(
      'SELECT COALESCE(sum(reserved),0) FROM cloud_uploads WHERE owner=? AND expires>? AND id<>?',
      user,
      db.now(),
      except,
    )
    const usage = await this.usage(user)
    check(!bytes || usage.bytes + reserved + bytes <= usage.limit, 'storage_full', 413)
    return bytes
  }
  async begin(user: string, key: unknown, body: Record<string, unknown>) {
    const manifest = manifestOf(body)
    const request = requestId(key)
    const serialized = JSON.stringify(manifest)
    const digest = fingerprint(serialized)
    const { db } = this
    return this.lock(user, async () => {
      const previous = await db.one<Upload>(
        'SELECT * FROM cloud_uploads WHERE owner=? AND request=?',
        user,
        request,
      )
      if (previous) {
        check(previous.fingerprint === digest && previous.expires > db.now(), 'conflict', 409)
        return this.progress(user, previous.id)
      }
      const job = identifier()
      const reserved = await this.reservation(user, manifest, job)
      check(
        (await db.number(
          'SELECT count(*) FROM cloud_uploads WHERE owner=? AND result IS NULL AND expires>?',
          user,
          db.now(),
        )) < 4,
        'rate_limited',
        429,
      )
      await db.run(
        'INSERT INTO cloud_uploads(id,owner,request,fingerprint,manifest,reserved,expires) VALUES(?,?,?,?,?,?,?)',
        job,
        user,
        request,
        digest,
        serialized,
        reserved,
        db.now() + UPLOAD_TTL,
      )
      await db.run(
        `INSERT INTO cloud_objects(id,revision,position,path,bytes,digest)
 SELECT file.id,?,file.position,file.path,file.bytes,file.digest FROM jsonb_to_recordset(?::text::jsonb)
 AS file(id text,position bigint,path text,bytes bigint,digest text)`,
        job,
        JSON.stringify(
          manifest.files.map((file, position) => ({ ...file, id: identifier(), position })),
        ),
      )
      return this.progress(user, job)
    })
  }
  private async upload(user: string, job: string) {
    return this.db.get<Upload>(
      'SELECT * FROM cloud_uploads WHERE id=? AND owner=? AND expires>?',
      id(job),
      user,
      this.db.now(),
    )
  }
  async progress(user: string, job: string) {
    const upload = await this.upload(user, job)
    const missing = await this.db.all<{ position: number }>(
      'SELECT position FROM cloud_objects WHERE revision=? AND ready=0 ORDER BY position',
      job,
    )
    return {
      id: upload.id,
      missing: missing.map((f) => f.position),
      result: upload.result ? (JSON.parse(upload.result) as Revision) : null,
    }
  }
  async put(user: string, job: string, position: number, data: Buffer) {
    const { db } = this
    const upload = await this.upload(user, job)
    check(upload.manifest, 'conflict', 409)
    const manifest = JSON.parse(upload.manifest) as CloudManifest
    const file = await db.get<{ id: string; ready: number }>(
      'SELECT id,ready FROM cloud_objects WHERE revision=? AND position=? AND garbage IS NULL',
      job,
      int(position),
    )
    const title = verifyFile(data, manifest, position)
    if (file.ready) return
    try {
      await this.options.store.put(file.id, data)
    } catch {
      throw new Fault('unavailable', 503)
    }
    await this.lock(user, async () => {
      check((await this.upload(user, job)).manifest, 'conflict', 409)
      await db.run('UPDATE cloud_objects SET ready=1 WHERE id=?', file.id)
      await db.run(
        'UPDATE cloud_uploads SET title=COALESCE(?,title),expires=? WHERE id=?',
        title,
        db.now() + UPLOAD_TTL,
        job,
      )
    })
  }
  async cancel(user: string, job: string) {
    return this.lock(user, async () => {
      const upload = await this.upload(user, job)
      check(!upload.result, 'conflict', 409)
      await this.discard(job)
    })
  }
  private async discard(job: string) {
    await this.db.run(
      'UPDATE cloud_objects SET garbage=? WHERE revision=?',
      this.db.now() + UPLOAD_TTL,
      job,
    )
    await this.db.run('DELETE FROM cloud_uploads WHERE id=?', job)
  }
  private async verifyUpload(user: string, job: string, work: string | null) {
    const upload = await this.upload(user, job)
    if (upload.result) return
    const manifest = JSON.parse(upload.manifest!) as CloudManifest
    check((manifest.work ?? null) === work, 'conflict', 409)
    const files = await this.db.all<StoredFile>(
      'SELECT id,path,bytes,digest FROM cloud_objects WHERE revision=? AND ready=1 AND garbage IS NULL',
      job,
    )
    check(files.length === manifest.files.length, 'incomplete', 409)
    // An acknowledged write can disappear before a resumed upload commits. Keep object
    // reads outside the account lock and recheck the ready count inside it.
    const parallelReads = 4
    for (let i = 0; i < files.length; i += parallelReads) {
      const batch = files.slice(i, i + parallelReads)
      const reads = await Promise.allSettled(
        batch.map((file) => verified(this.options.store, file)),
      )
      const missing = batch.filter((_, index) => reads[index]?.status === 'rejected')
      if (!missing.length) continue
      await this.lock(user, async () => {
        if ((await this.upload(user, job)).result) return
        for (const file of missing)
          await this.db.run('UPDATE cloud_objects SET ready=0 WHERE id=?', file.id)
      })
      throw new Fault('unavailable', 503)
    }
  }
  async commit(user: string, job: string, work: string | null): Promise<Revision> {
    const { db } = this
    await this.verifyUpload(user, job, work)
    return this.lock(user, async () => {
      const upload = await this.upload(user, job)
      if (upload.result) {
        const result = JSON.parse(upload.result) as Revision
        check(!work || result.id === work, 'conflict', 409)
        return result
      }
      const manifest = JSON.parse(upload.manifest!) as CloudManifest
      check((manifest.work ?? null) === work, 'conflict', 409)
      check(
        upload.title &&
          (await db.number(
            'SELECT count(*) FROM cloud_objects WHERE revision=? AND ready=1 AND garbage IS NULL',
            job,
          )) === manifest.files.length,
        'incomplete',
        409,
      )
      await this.reservation(user, manifest, job)
      const workId = work ?? identifier()
      if (work)
        await db.run(
          'UPDATE cloud_works SET revision=?,updated=? WHERE id=? AND owner=?',
          job,
          db.now(),
          work,
          user,
        )
      else
        await db.run(
          'INSERT INTO cloud_works VALUES(?,?,?,?,?)',
          workId,
          user,
          manifest.source,
          job,
          db.now(),
        )
      const bytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0)
      await db.run(
        'INSERT INTO cloud_versions VALUES(?,?,?,?,?,?,?)',
        job,
        workId,
        upload.title,
        manifest.type,
        manifest.version,
        bytes,
        manifest.viewer,
      )
      const result = { id: workId, revision: job }
      await db.run(
        'UPDATE cloud_uploads SET result=?,manifest=NULL,title=NULL,reserved=0,expires=? WHERE id=?',
        JSON.stringify(result),
        db.now() + DAY,
        job,
      )
      await this.prune(workId)
      await db.audit(user, work ? 'works.update' : 'works.create', workId, String(bytes))
      return result
    })
  }
  private async prune(work: string, all = false) {
    const { db } = this
    const old = await db.all<{ id: string }>(
      `SELECT id FROM cloud_versions WHERE work=? AND (?=1 OR
 (id<>(SELECT revision FROM cloud_works WHERE id=?) AND NOT EXISTS (SELECT 1 FROM cloud_links WHERE revision=cloud_versions.id)))`,
      work,
      all ? 1 : 0,
      work,
    )
    for (const { id } of old) {
      await db.run('UPDATE cloud_objects SET garbage=? WHERE revision=?', db.now() + UPLOAD_TTL, id)
      await db.run('DELETE FROM cloud_grants WHERE revision=?', id)
      await db.run('DELETE FROM cloud_versions WHERE id=?', id)
    }
  }
  async remove(user: string, work: string, expected: string) {
    return this.lock(user, async () => {
      const current = await this.current(user, work)
      check(current.revision === id(expected), 'conflict', 409)
      await this.db.run('DELETE FROM cloud_links WHERE work=?', work)
      await this.prune(work, true)
      await this.db.run('DELETE FROM cloud_works WHERE id=? AND owner=?', work, user)
      await this.db.audit(user, 'works.delete', work)
    })
  }
  private async link(user: string, ref: string) {
    check(CLOUD_LINK.test(ref))
    return this.present(
      await this.db.get<LibraryRow>(columns + ' WHERE w.owner=? AND l.id=?', user, ref),
    )
  }
  async publish(user: string, key: unknown, body: Record<string, unknown>) {
    check(this.allows(body.access), 'disabled', 403)
    const request = requestId(key)
    const { access, proof } = await accessOf(body)
    const { db } = this
    return this.lock(user, async () => {
      const work = await this.current(user, id(body.work))
      check(work.revision === id(body.revision), 'conflict', 409)
      if (work.link) {
        check(
          work.link.publishId === request &&
            work.link.access === access &&
            work.link.revision === work.revision,
          'conflict',
          409,
        )
        if (proof) {
          const previous = await db.get<{ proof: string }>(
            'SELECT proof FROM cloud_links WHERE work=?',
            work.id,
          )
          check(await matchesCode(body.code, previous.proof), 'conflict', 409)
        }
        return work.link
      }
      const inserted = await db.run(
        'INSERT INTO cloud_publications VALUES(?,?) ON CONFLICT DO NOTHING',
        request,
        db.now() + DAY * 30,
      )
      check(inserted.changes === 1, 'conflict', 409)
      const ref = slug()
      await db.run(
        'INSERT INTO cloud_links(id,work,revision,generation,access,proof,created,request) VALUES(?,?,?,1,?,?,?,?)',
        ref,
        work.id,
        work.revision,
        access,
        proof,
        db.now(),
        request,
      )
      await db.audit(user, 'works.publish', work.id, access)
      return (await this.current(user, work.id)).link!
    })
  }
  async change(user: string, ref: string, body: Record<string, unknown>, publishRevision: boolean) {
    check(this.allows(body.access), 'disabled', 403)
    const next = publishRevision ? null : await accessOf(body)
    const { db } = this
    return this.lock(user, async () => {
      const work = await this.link(user, ref)
      const link = work.link!
      if (publishRevision) check(this.allows(link.access), 'disabled', 403)
      check(link.generation === int(body.generation, 1), 'conflict', 409)
      if (next) {
        await db.run(
          'UPDATE cloud_links SET access=?,proof=?,generation=generation+1,failures=0,retry=0 WHERE id=?',
          next.access,
          next.proof,
          ref,
        )
      } else {
        check(work.revision === id(body.revision), 'conflict', 409)
        await db.run(
          'UPDATE cloud_links SET revision=?,generation=generation+1 WHERE id=?',
          work.revision,
          ref,
        )
        await this.prune(work.id)
      }
      await db.run('DELETE FROM cloud_grants WHERE host=?', ref)
      await db.audit(
        user,
        next ? 'works.access' : 'works.publishRevision',
        work.id,
        next?.access ?? '',
      )
      return (await this.current(user, work.id)).link!
    })
  }
  async stop(user: string, ref: string) {
    return this.lock(user, async () => {
      const work = await this.link(user, ref)
      await this.db.run('DELETE FROM cloud_links WHERE id=?', ref)
      await this.db.run('DELETE FROM cloud_grants WHERE host=?', ref)
      await this.prune(work.id)
      await this.db.audit(user, 'works.stop', work.id)
    })
  }
  async open(user: string, session: string, workId: string, ref?: string, expected?: string) {
    return this.lock(user, async () => {
      const work = ref ? await this.link(user, ref) : await this.current(user, workId)
      if (ref) check(this.allows(work.link!.access), 'disabled', 403)
      const host = ref ?? 'w-' + work.id
      const token = secret()
      const revision = ref ? work.link!.revision : work.revision
      if (expected !== undefined) check(expected === revision, 'conflict', 409)
      await this.db.run(
        'INSERT INTO cloud_grants VALUES(?,?,?,?,?,1,?)',
        hash(token),
        host,
        revision,
        ref ? work.link!.generation : 0,
        session,
        this.db.now() + 60_000,
      )
      return { url: pageOrigin(this.options.origin, host) + '/open#' + token }
    })
  }
  async clean() {
    const { db } = this
    const now = db.now()
    await db.run('DELETE FROM cloud_grants WHERE expires<=?', now)
    await db.run('DELETE FROM cloud_publications WHERE expires<=?', now)
    for (const item of await db.all<{ id: string; owner: string; result: string | null }>(
      'SELECT id,owner,result FROM cloud_uploads WHERE expires<=? LIMIT 100',
      now,
    )) {
      await db.library(item.owner, async () => {
        if (item.result)
          await db.run('DELETE FROM cloud_uploads WHERE id=? AND expires<=?', item.id, now)
        else if (
          await db.one(
            'SELECT 1 FROM cloud_uploads WHERE id=? AND expires<=? AND result IS NULL',
            item.id,
            now,
          )
        )
          await this.discard(item.id)
      })
    }
    const garbage = await db.all<{ id: string }>(
      'SELECT id FROM cloud_objects WHERE garbage<=? ORDER BY garbage LIMIT 256',
      now,
    )
    for (const { id } of garbage) {
      await this.options.store.remove(id)
      await db.run('DELETE FROM cloud_objects WHERE id=? AND garbage<=?', id, now)
    }
  }
}
