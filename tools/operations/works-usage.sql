-- Bytes pending reclamation are excluded from the account quota.
WITH saved AS (
  SELECT w.owner, count(DISTINCT w.id) AS works, sum(v.bytes) AS used_bytes,
         sum(v.bytes) FILTER (WHERE v.id <> w.revision) AS pinned_bytes
  FROM cloud_works w JOIN cloud_versions v ON w.id = v.work GROUP BY w.owner
), pending AS (
  SELECT owner, sum(reserved) AS reserved_bytes FROM cloud_uploads
  WHERE result IS NULL AND expires > extract(epoch FROM now()) * 1000 GROUP BY owner
)
SELECT owner, coalesce(works, 0) AS works, coalesce(used_bytes, 0) AS used_bytes,
       coalesce(pinned_bytes, 0) AS pinned_bytes, coalesce(reserved_bytes, 0) AS reserved_bytes
FROM saved FULL JOIN pending USING (owner) ORDER BY owner;

SELECT count(*) AS pending_objects, coalesce(sum(bytes), 0) AS pending_bytes,
       count(*) FILTER (WHERE garbage < extract(epoch FROM now()) * 1000 - 86400000) AS overdue
FROM cloud_objects WHERE garbage IS NOT NULL;
