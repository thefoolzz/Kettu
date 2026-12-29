import { dirname, join } from 'node:path'
import { check, object, type Database } from '../database'
import { cloudStorage, identifier, verified, type ObjectStore, type StoredFile } from './storage'
import { id } from './validation'

// Capture the complete private snapshot in one statement, independent of the wallet lock.
// An older public revision is deliberately not reinstated on restore.
export async function privateCopies(db: Database) {
  // The backup command also runs before the first upgrade, without initializing the schema.
  if (!(await db.one("SELECT 1 WHERE to_regclass('cloud_works') IS NOT NULL"))) return []
  return db.all<{ work: unknown; version: unknown; files: StoredFile[] }>(`
 SELECT to_jsonb(w) AS work,to_jsonb(v) AS version,
 (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.position) FROM cloud_objects o
 WHERE o.revision=v.id AND o.ready=1 AND o.garbage IS NULL) AS files
 FROM cloud_works w LEFT JOIN cloud_versions v ON v.id=w.revision AND v.work=w.id`)
}
export async function saveCopies(
  copies: Awaited<ReturnType<typeof privateCopies>>,
  directory: string,
  store?: ObjectStore,
) {
  if (!copies.length) return
  check(store, 'storageRequired')
  const backup = cloudStorage({ directory: join(directory, 'works') })
  for (const copy of copies) {
    check(
      copy.files?.length &&
        copy.files.reduce((sum, file) => sum + file.bytes, 0) === object(copy.version).bytes,
      'incomplete',
    )
    for (const file of copy.files) await backup.put(file.id, await verified(store, file))
  }
}

export async function stageCopies(value: unknown, file: string, store?: ObjectStore) {
  const copies = value ?? []
  check(Array.isArray(copies))
  const backup = cloudStorage({ directory: join(dirname(file), 'works') })
  const objects: string[] = []
  const cleanup = async () => {
    for (const key of objects) await store?.remove(key)
  }
  try {
    for (const item of copies) {
      const { work, version, files } = object(item)
      const source = object(work)
      const v = object(version)
      check(store && Array.isArray(files) && files.length > 0, 'storageRequired')
      check(id(source.revision) === id(v.id) && id(source.id) === id(v.work), 'invalid')
      let bytes = 0
      for (const [index, raw] of files.entries()) {
        const record = object(raw)
        check(
          record.revision === v.id &&
            record.ready === 1 &&
            record.garbage === null &&
            record.position === index,
        )
        const data = await verified(backup, raw as StoredFile)
        const key = identifier()
        objects.push(key)
        await store.put(key, data)
        record.id = key
        bytes += data.length
      }
      check(bytes === v.bytes, 'invalid')
    }
  } catch (error) {
    await cleanup()
    throw error
  }
  return {
    cleanup,
    async insert(db: Database) {
      for (const copy of copies) {
        await db.run(
          'INSERT INTO cloud_works SELECT * FROM jsonb_populate_record(NULL::cloud_works,?::text::jsonb)',
          JSON.stringify(copy.work),
        )
        await db.run(
          'INSERT INTO cloud_versions SELECT * FROM jsonb_populate_record(NULL::cloud_versions,?::text::jsonb)',
          JSON.stringify(copy.version),
        )
        await db.run(
          'INSERT INTO cloud_objects SELECT * FROM jsonb_populate_recordset(NULL::cloud_objects,?::text::jsonb)',
          JSON.stringify(copy.files),
        )
      }
    },
  }
}
