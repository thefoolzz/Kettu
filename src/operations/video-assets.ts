import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  isResourceFile,
  isResourceRef,
  isSoundResource,
  isTemplateResource,
  isVideoResource,
  resourceRef,
  type ResourceRef,
  type VideoResource,
  type VideoListing,
  type VideoCatalog,
} from '@shared/video/catalog'
import { bundledResources } from '@shared/video/catalog-defaults'
import { createFromVideoTemplate } from '@shared/video/templates'
import { check, int, object, uid, type Database } from './database'
import { permit, type Staff } from './access'
import type { ObjectStore } from './sharing/storage'
import { readVideoFile, saveVideoFile, upload, versionFiles, type Uploads } from './video-files'

export interface VideoStorage {
  store?: ObjectStore
  audio: string
}
const versions = ' FROM video_assets a JOIN video_asset_versions v USING(kind,id) '
const byId = ' WHERE a.kind=? AND a.id=? '
const sort = `ORDER BY CASE v.item->>'collection' WHEN 'featured' THEN 0 WHEN 'popular' THEN 1
  WHEN 'new' THEN 2 WHEN 'seasonal' THEN 3 ELSE 4 END, (v.item->>'rank')::int, a.kind, a.id`

export class VideoAssets {
  constructor(
    private readonly db: Database,
    private readonly storage: VideoStorage,
  ) {}

  async listings(staff: Staff) {
    permit(staff, 'videoAssets')
    return this.db.all<VideoListing>(
      'SELECT v.item,v.actor,v.created,a.revision,a.published,a.uses,a.favorites,a.downloads' +
        versions +
        'WHERE v.version=a.latest ' +
        sort,
    )
  }

  async catalog(memberUntil: number): Promise<VideoCatalog> {
    const rows = await this.db.all<{ item: VideoResource }>(
      'SELECT v.item' +
        versions +
        "WHERE v.version=a.published AND (NOT (v.item->>'premium')::boolean OR ?::bigint>?) " +
        sort,
      memberUntil,
      this.db.now(),
    )
    return { resources: rows.map((row) => row.item), memberUntil }
  }

  private async revision(ref: ResourceRef, staff: boolean, memberUntil: number) {
    const row = await this.db.get<{ item: VideoResource; published: number | null }>(
      'SELECT v.item,a.published' + versions + byId + 'AND v.version=?',
      ref.kind,
      ref.id,
      ref.version,
    )
    check(
      staff ||
        (row.published === ref.version && (!row.item.premium || memberUntil > this.db.now())),
      'missing',
      404,
    )
    return row.item
  }

  async read(query: URLSearchParams, staff: boolean, memberUntil = 0) {
    const ref = {
      kind: query.get('kind'),
      id: query.get('id'),
      version: Number(query.get('version')),
    }
    check(isResourceRef(ref))
    const item = await this.revision(ref, staff, memberUntil)
    const slot = query.get('file')
    if (!slot && staff) return { item }
    check(isResourceFile(slot))
    const blob = item.files[slot]
    check(blob, 'missing', 404)
    const bytes = await readVideoFile(this.db, blob, this.storage.store)
    if (!staff) {
      await this.revision(ref, false, memberUntil)
      if (slot !== 'cover') await this.count(ref, 'downloads')
    }
    return { bytes, mime: blob.mime }
  }

  private async count(ref: ResourceRef, field: 'uses' | 'downloads' | 'favorites') {
    const result = await this.db.run(
      'UPDATE video_assets SET ' + field + '=' + field + '+1 WHERE kind=? AND id=? AND published=?',
      ref.kind,
      ref.id,
      ref.version,
    )
    check(result.changes, 'missing', 404)
  }

  async event({ ref, event }: Record<string, unknown>, memberUntil: number) {
    check(isResourceRef(ref) && (event === 'use' || event === 'favorite'))
    await this.revision(ref, false, memberUntil)
    await this.count(ref, event === 'use' ? 'uses' : 'favorites')
    return { ok: true }
  }

  private async insert(actor: string, item: VideoResource, publish: boolean) {
    const { kind, id, version } = item
    if (version === 1) {
      await this.db.run(
        'INSERT INTO video_assets(kind,id,latest,published,revision) VALUES(?,?,1,?,1)',
        kind,
        id,
        publish ? 1 : null,
      )
    } else {
      await this.db.run(
        'UPDATE video_assets SET latest=?,revision=revision+1 WHERE kind=? AND id=?',
        version,
        kind,
        id,
      )
    }
    await this.db.run(
      'INSERT INTO video_asset_versions VALUES(?,?,?,?::text::jsonb,?,?)',
      kind,
      id,
      version,
      JSON.stringify(item),
      actor,
      this.db.now(),
    )
  }

  importBundled() {
    return this.write(() => 'system', { action: 'seed' }, {})
  }

  command(authorize: () => Promise<Staff>, body: Record<string, unknown>, uploads: Uploads) {
    return this.write(
      async () => {
        const staff = await authorize()
        permit(staff, 'videoAssets')
        return staff.user
      },
      body,
      uploads,
    )
  }

  private async write(
    authorize: () => Promise<string> | string,
    body: Record<string, unknown>,
    uploads: Uploads,
  ) {
    const { db, storage } = this
    const staged: string[] = []
    try {
      return await db.library('video-assets', async () => {
        const actor = await authorize()
        if (body.action === 'seed') {
          const existing = await db.all<{ kind: string; id: string }>(
            'SELECT kind,id FROM video_assets',
          )
          const keys = new Set(existing.map(({ kind, id }) => kind + ':' + id))
          let added = 0
          for (const item of bundledResources()) {
            if (keys.has(item.kind + ':' + item.id)) continue
            if (isSoundResource(item)) {
              const name = item.id + '.ogg'
              const file = upload('audio', await readFile(join(storage.audio, name)), name)
              await saveVideoFile(db, file, storage.store, staged)
              item.files.audio = { ...file.blob, bundled: true }
            }
            check(isVideoResource(item))
            await this.insert(actor, item, true)
            added++
          }
          await db.audit(actor, 'videoSeed', 'video-assets', String(added))
          return { added }
        }
        const revision = int(body.revision)
        if (body.action === 'save') {
          const draft = object(body.item)
          const fresh = revision === 0
          let prior: VideoResource | undefined
          if (fresh) check(draft.id === '' && draft.version === 0)
          else {
            const ref = { kind: draft.kind, id: draft.id, version: draft.version }
            check(isResourceRef(ref))
            const row = await db.get<{ item: VideoResource; revision: number }>(
              'SELECT v.item,a.revision' + versions + byId + 'AND a.latest=v.version',
              ref.kind,
              ref.id,
            )
            check(row.revision === revision && row.item.version === ref.version, 'stale', 409)
            prior = row.item
          }
          const item: unknown = {
            ...draft,
            id: prior?.id ?? uid('asset'),
            version: (prior?.version ?? 0) + 1,
            files: versionFiles(draft.files, prior, uploads),
          }
          check(isVideoResource(item), 'videoInvalidParams')
          if (isTemplateResource(item)) {
            check(typeof createFromVideoTemplate(item.params) !== 'string', 'videoInvalidParams')
          }
          if (isSoundResource(item) && prior && isSoundResource(prior) && !uploads.audio)
            check(item.params.seconds === prior.params.seconds, 'videoInvalidParams')
          for (const file of Object.values(uploads))
            await saveVideoFile(db, file, storage.store, staged)
          await this.insert(actor, item, false)
          await db.audit(actor, 'videoSave', item.kind + '/' + item.id, String(item.version))
          return { ref: resourceRef(item) }
        }
        const { action, ref } = body
        check((action === 'publish' || action === 'withdraw') && isResourceRef(ref))
        const publishing = action === 'publish'
        const item = await this.revision(ref, true, 0)
        if (publishing) {
          check(isVideoResource(item), 'videoInvalidParams')
          for (const blob of Object.values(item.files)) await readVideoFile(db, blob, storage.store)
        }
        const result = await db.run(
          'UPDATE video_assets SET published=?,revision=revision+1 WHERE kind=? AND id=? AND revision=?' +
            (publishing ? '' : ' AND published=?'),
          publishing ? ref.version : null,
          ref.kind,
          ref.id,
          revision,
          ...(publishing ? [] : [ref.version]),
        )
        check(result.changes, 'stale', 409)
        await db.audit(
          actor,
          publishing ? 'videoPublish' : 'videoWithdraw',
          ref.kind + '/' + ref.id,
          String(ref.version),
        )
        return { ref }
      })
    } catch (error) {
      await Promise.allSettled(staged.map((id) => storage.store?.remove(id)))
      throw error
    }
  }
}
