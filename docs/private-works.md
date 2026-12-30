# Private works on Operations

**Share** offers **Share and copy link** for the current work. It saves a reading copy and
copies the link with a generated access code. The code is visible until the dialog closes.
Reopen **Share** to copy the link or **Update shared version** with the current content.
**Save to private space** saves a copy for the author alone. Manage saved copies and link
access in **Private space** on the works page. Changing the code invalidates old reader
sessions. **Stop sharing** keeps the private copy. **Delete cloud
copy** revokes the link and releases quota without changing the local original. Readers can
keep anything already downloaded.

The first release supports articles, simple Markdown documents and structured slides. The
desktop saves all visible article editions in canvas order in one reading copy with one link.
An article with no platform editions uses the original. Hidden rows and empty editions are
omitted, and images shared by multiple editions are stored once. The desktop omits presenter
notes, includes only referenced images and renders supported embedded diagrams as static images.
Readers see a compact reading layout. Arbitrary HTML, spreadsheets,
canvases, standalone diagrams and complex slide layouts remain outside this service. Anyone
operating storage can read the contents. Protect originals, backups and credentials accordingly.

## Topology

Use one writer per database. Two writers on different disks will return the same metadata
but different files. A local Operations process can forward only the work routes to the writer.
The relay has no storage role. A separate reader has a read-only filesystem mount, its own
database role, no model credentials and no account API. The repository's local configuration
points at the test writer. An empty member list enables nobody.

The [test deployment](operations.md#test-storage) runs the writer and reader from the same
build as the test account service. Apply member and sharing policy changes in `pilot.env` and
recreate both services with `docker compose -f compose.lan.yaml up -d --wait writer reader`.
The database, operator console, test payments and model gateway stay on the private network.

For an account service that also hosts the writer, provision two trusted HTTPS origins,
for example `https://accounts.example.test` and
`https://read.example.test`. Use separate sites with no shared cookies. Reserve wildcard DNS
and a certificate for `*.read.example.test`. Do not point links directly at the volume or bucket.

- Route the account origin to the writer on port 4391. Set the incoming Host to the configured
  account host, preserve browser Origin and avoid redirects. Route only required account and
  work endpoints through the intended gateway. Keep the existing console private. The configured
  origin replaces the LAN Host for ordinary requests. Update other clients of that port too,
  including the local gateway's `KETTU_OPS_GATEWAY_ORIGIN` when used.
- Route only the reader wildcard to the loopback listener on port 4394. Preserve the original
  subdomain and Origin. Disable caching, redirection and request-body logging. Keep the security
  headers intact. Do not log query strings, form contents, cookies, codes, tickets or file bodies.
- Permit individual upload requests up to 20 MiB on the account route. The service limits each
  snapshot to 64 MiB, 256 files and a 4 MiB JSON entry. Files are individually retriable. The
  account server's ordinary request timeout is 30 seconds. Test the largest image on the intended
  network before rollout. Loopback HTTP with a `localhost` reader base is for isolated tests only.

## Provision a private volume

The following Compose overlay runs the writer inside the account service. Set
`KETTU_WORKS_UPSTREAM` to an empty value for this deployment.

1. Back up the original database. Build with `pnpm build:operations` and copy the contents of
   `out/operations/` into the deployment's `app/`. Copy `compose.works.yaml`, `works-reader.sql`,
   `works-usage.sql` and the updated `pg_hba.conf` from [tools/operations](../tools/operations).
   Preserve the existing database and private files.
2. Create an empty durable `works/` directory owned by UID 1000, mode 0700. Create a separate,
   random database password in `secrets/works_reader` inside the protected secrets directory.
   Make only the mounted secret readable by the database and reader processes. Do not reuse
   the operator password. Keep the base Compose file and the overlay together for all commands.
3. Set the following variables for Compose interpolation. Use the actual origins with no trailing
   slash. Begin with no member IDs and no external links.

```sh
export COMPOSE_FILE=compose.yaml:compose.works.yaml
export KETTU_OPS_SITE_ORIGIN=https://accounts.example.test
export KETTU_WORKS_ORIGIN=https://read.example.test
export KETTU_WORKS_MEMBERS=''
export KETTU_WORKS_SHARING=0
export KETTU_WORKS_PAUSE_UPLOADS=0
export KETTU_WORKS_BYTES=1073741824
docker compose config --quiet
docker compose up -d --wait db app
docker compose exec -T -u postgres db psql -v ON_ERROR_STOP=1 -d kettu_operations < works-reader.sql
docker compose up -d --wait reader
docker compose ps
```

The app initializes the tables before the grants run. The reader can check membership, session
validity and current versions, issue and consume grants, and update code-attempt counters.
The database's container network must match the reader rule in `pg_hba.conf`. After editing
an existing file, reload PostgreSQL or recreate the database container with its volume preserved.
The app and reader health probes use the loopback Host inside each container. Verify an actual
private image through the HTTPS gateway as well. The probes alone do not exercise object access.

For a bucket deployment, remove the `/works` mounts and `KETTU_WORKS_DIR` entries from both services.
Provide `KETTU_WORKS_BUCKET`, `KETTU_WORKS_REGION`, `KETTU_WORKS_ENDPOINT` (canonical HTTPS origin),
`KETTU_WORKS_ACCESS_FILE` and `KETTU_WORKS_SECRET_FILE`. The last two are paths to mounted files.
Use a dedicated private bucket with public access off. Give the writer read, write and delete
access under `objects/`, and give the reader a distinct read-only identity. Exercise upload,
read, deletion and restore against the target provider before switching. The service never
falls back to another store.

## Enable the desktop

Use [the local or test launcher](operations.md#run-a-desktop-against-the-platform).
Both account services resolve capabilities and usage through the same HTTPS
`KETTU_WORKS_UPSTREAM`. Leave both store options unset on these proxies. The local
desktop uses loopback. With the HTTP test console the launcher verifies the writer
certificate against `writer.crt` and pins its public key for that run. The desktop
sends work requests directly to the HTTPS writer on the account host. The reader
origin in the member profile is only for validating links.

For an account site serving the API and works together over trusted HTTPS, pass
`KETTU_OPS_SITE_ORIGIN` to `pnpm desktop:test` to use its origin-specific profile.
Leave the upstream unset on the writer. Refresh the account after policy changes.

The desktop uses the member profile's `works` capability (protocol 2), and sends
`X-Works-Protocol: 2` on work requests. The server rejects legacy directory uploads with 426.
A disabled Operations account reports `works: null`. Services that omit the capability field
retain the previous protocol. A failed refresh never confirms removal.

| Request under `/api/v1`                           | Operation                                                                        |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET works`                                       | Owner's complete library, live and private revisions, permissions and usage      |
| `POST uploads`                                    | Reserve the manifest with a UUID idempotency key and return missing file indices |
| `PUT uploads/{job}/files/{index}`                 | Check file length, type and digest and store the bytes                           |
| `GET` or `DELETE uploads/{job}`                   | Resume a job or release an uncommitted reservation                               |
| `POST works` or `PUT works/{id}`                  | Commit a complete upload, checking the expected private revision                 |
| `POST works/{id}/open` or `POST shares/{id}/open` | Issue a one-use author ticket valid for 60 seconds                               |
| `GET shares` or `POST shares`                     | List links or publish a confirmed saved revision                                 |
| `PATCH` or `PUT shares/{id}`                      | Change access or publish the current private revision, checking the generation   |
| `DELETE shares/{id}` or `DELETE works/{id}`       | Revoke the link or delete the private copy and revoke access                     |

### Example private upload

Use an authenticated desktop session on a pilot account. Include `X-Works-Protocol: 2` on each
request. For a new local document, send this JSON to `POST /api/v1/uploads` with a fresh UUID
in `Idempotency-Key`. The example uses a synthetic source identifier. The desktop derives a
stable source from the owner and the local work ID.

```json
{
  "source": "50d858e0985ecc7f60418aaf0cc5ab587f42c2570a884095a9e8ccacd0f6545c",
  "type": "document",
  "version": 1,
  "viewer": 1,
  "files": [
    {
      "path": "snapshot.json",
      "bytes": 58,
      "digest": "c2308890d8b42b0bf4f980d6783266db8355c2d4d2bf5e46327bdd745d5b2f7e"
    }
  ]
}
```

1. Take the returned `id` as the job ID. If `missing` includes 0, send the exact UTF-8 bytes of
   `{"title":"Walk","blocks":[{"kind":"p","text":"At noon."}]}` with no trailing newline to
   `PUT /api/v1/uploads/{id}/files/0` as `application/octet-stream`.
2. Send `{"upload":"<job ID>"}` to `POST /api/v1/works`. The writer reads the stored files back
   and checks each length and digest before committing. Use the resulting `id` and `revision`
   to identify the private copy. Confirm its `link` is null in `GET /api/v1/works`.
3. To remove the test copy, send `{"revision":"<revision>"}` to `DELETE /api/v1/works/{id}` with
   the **work** ID. Confirm the deletion receipt and the original usage total.

### Troubleshooting

| Symptom                                   | What to check                                                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing private space                     | Refresh the account. Check the member list on both services, the writer origin and the local proxy's upstream. A disabled or unreachable service can return a null capability.                          |
| Missing file or interrupted commit        | Retry the same manifest with the original idempotency key. A non-null `result` is the original receipt. Otherwise upload only the indices in `missing` and commit again. Check storage health on a 503. |
| Revision conflict                         | Refresh the library and compare both revisions before saving again. A different device may have updated the work.                                                                                       |
| Quota still in use                        | Run `works-usage.sql`. A live edition can pin an old revision. Incomplete uploads reserve space separately.                                                                                             |
| Revocation response lost                  | Refresh the complete owner's library and check the link. A timeout or generic 404 cannot confirm revocation.                                                                                            |
| Reader health succeeds but the page fails | Check the wildcard Host and certificate, reader permissions, file mount and storage digests. Check the current generation after a code change.                                                          |

## Rollout and rollback

1. Set `KETTU_WORKS_MEMBERS` to a comma-separated list of pilot member IDs. The value `*`
   includes every member. Apply the same list and sharing mode to both processes with
   `docker compose up -d --wait app reader`. Check a private copy on a second signed-in client
   after closing the uploader. A different member and an anonymous visitor must be denied.
2. Set `KETTU_WORKS_SHARING=code` for access codes only. Rotate a code and check that the previous
   session can no longer fetch the image. Set `KETTU_WORKS_SHARING=1` to also allow public links.
   Save a second edition, verify the old link still shows the first, explicitly update and then
   revoke it. Confirm that the former page and its assets stop loading.
3. Use `KETTU_WORKS_PAUSE_UPLOADS=1` on the writer to stop new reservations, file writes and
   commits while preserving viewing, deletion and revocation. Set sharing to `0` on **both**
   services to suspend all visitor access. In an emergency close the wildcard gateway first.
   Suspension preserves links, so old links may resume when re-enabled. Explicitly revoke
   any that must stay closed. Keep the schema and volume during rollback.
4. Each account can hold 100 works. The default limit is 1 GiB. A shared revision counts once
   until a different private revision replaces it, at which point both count. Reservations
   expire after 30 minutes of inactivity. Commit results remain for a day. Unreferenced blobs
   are marked for deletion after a 30-minute grace period. Run `works-usage.sql` with the
   operator role on the operations schema to inspect active bytes, pinned bytes, reservations
   and overdue cleanup. Investigate rising backlog, quota discrepancies or failed reads before
   expanding access.

## Backup and restore

Run the backup on the **writer**. Pause writes and deletions during the snapshot. Keep the
entire snapshot directory, including `operations.json` and its sibling `works/` directory.
Treat a failed backup or a directory missing its JSON file as incomplete.

In the test storage subdirectory, run
`docker compose -f compose.lan.yaml exec -T writer /runtime/bun service.mjs backup`.
With the account service hosting the writer, use the command below.

```sh
docker compose exec -T app /runtime/bun service.mjs backup
```

Copy that directory to an isolated recovery environment. Set the PostgreSQL variables and
password file for an empty schema and configure a separate empty volume or bucket. Keep the
reader offline. Run `bun out/operations/service.mjs restore /path/to/operations.json` there.
The restore verifies object digests, uses new object keys and restores only the current private
revision. Live links, older pinned editions, access codes, grants, sessions and unfinished
uploads stay absent. Reapply reader grants to the new schema. Check the ledger report, usage,
private text and images. Confirm that old visitor links do not work before enabling the reader.
Account for deletions since the backup before admitting users. Authors must explicitly share again.
