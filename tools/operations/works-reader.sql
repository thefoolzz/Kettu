-- Run as the database administrator once the writer has initialized the schema.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'kettu_reader') THEN
    CREATE ROLE kettu_reader LOGIN;
  END IF;
  EXECUTE format('ALTER ROLE kettu_reader PASSWORD %L',
    btrim(pg_read_file('/run/secrets/works_reader'), E' \n\r\t'));
END $$;
GRANT CONNECT ON DATABASE kettu_operations TO kettu_reader;
ALTER ROLE kettu_reader IN DATABASE kettu_operations SET search_path TO operations;
GRANT USAGE ON SCHEMA operations TO kettu_reader;
GRANT SELECT (id, locked) ON operations.members TO kettu_reader;
GRANT SELECT (id, "user", scope, expires) ON operations.sessions TO kettu_reader;
GRANT SELECT (id, owner, revision) ON operations.cloud_works TO kettu_reader;
GRANT SELECT (id, work, viewer) ON operations.cloud_versions TO kettu_reader;
GRANT SELECT ON operations.cloud_objects TO kettu_reader;
GRANT SELECT (id, work, revision, generation, access, proof, failures, retry),
  UPDATE (failures, retry) ON operations.cloud_links TO kettu_reader;
GRANT SELECT, INSERT, DELETE ON operations.cloud_grants TO kettu_reader;
COMMIT;
