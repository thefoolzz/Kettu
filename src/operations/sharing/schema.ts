// Only committed works and their currently referenced revisions belong in a backup.
// Restores keep the owner's copy private and never recreate a visitor's access.
export const workSchema = `
CREATE TABLE IF NOT EXISTS cloud_works(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES members(id), source TEXT NOT NULL,
 revision TEXT NOT NULL, updated BIGINT NOT NULL, UNIQUE(owner,source));
CREATE TABLE IF NOT EXISTS cloud_versions(
 id TEXT PRIMARY KEY, work TEXT NOT NULL REFERENCES cloud_works(id) ON DELETE CASCADE,
 title TEXT NOT NULL, kind TEXT NOT NULL, version BIGINT NOT NULL,
 bytes BIGINT NOT NULL CHECK(bytes>0), viewer BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS cloud_work_versions ON cloud_versions(work);
CREATE TABLE IF NOT EXISTS cloud_publications(
 request TEXT PRIMARY KEY, expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS cloud_links(
 id TEXT PRIMARY KEY, work TEXT NOT NULL REFERENCES cloud_works(id) ON DELETE CASCADE UNIQUE,
 revision TEXT NOT NULL REFERENCES cloud_versions(id), generation BIGINT NOT NULL,
 access TEXT NOT NULL CHECK(access IN ('public','code')), proof TEXT, created BIGINT NOT NULL,
 request TEXT NOT NULL UNIQUE, failures BIGINT NOT NULL DEFAULT 0, retry BIGINT NOT NULL DEFAULT 0,
 CHECK ((access='code')=(proof IS NOT NULL)));
CREATE TABLE IF NOT EXISTS cloud_uploads(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES members(id), request TEXT NOT NULL,
 fingerprint TEXT NOT NULL, manifest TEXT, title TEXT, reserved BIGINT NOT NULL CHECK(reserved>=0),
 result TEXT, expires BIGINT NOT NULL, UNIQUE(owner,request));
CREATE INDEX IF NOT EXISTS cloud_timeouts ON cloud_uploads(expires);
CREATE TABLE IF NOT EXISTS cloud_objects(
 id TEXT PRIMARY KEY, revision TEXT NOT NULL, position BIGINT NOT NULL, path TEXT NOT NULL,
 bytes BIGINT NOT NULL, digest TEXT NOT NULL, ready BIGINT NOT NULL DEFAULT 0,
 garbage BIGINT, UNIQUE(revision,position), UNIQUE(revision,path));
CREATE INDEX IF NOT EXISTS cloud_cleanup ON cloud_objects(garbage) WHERE garbage IS NOT NULL;
CREATE TABLE IF NOT EXISTS cloud_grants(
 token TEXT PRIMARY KEY, host TEXT NOT NULL, revision TEXT NOT NULL,
 generation BIGINT NOT NULL, parent TEXT REFERENCES sessions(id) ON DELETE CASCADE,
 ticket BIGINT NOT NULL, expires BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS cloud_grant_expiry ON cloud_grants(expires);
`
