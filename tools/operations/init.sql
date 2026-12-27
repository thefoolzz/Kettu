CREATE ROLE kettu_ops LOGIN;
DO $$
BEGIN
  EXECUTE format('ALTER ROLE kettu_ops PASSWORD %L', trim(trailing E'\n' FROM pg_read_file('/run/secrets/operator')));
END $$;
REVOKE ALL ON DATABASE kettu_operations FROM PUBLIC;
GRANT CONNECT ON DATABASE kettu_operations TO kettu_ops;
CREATE SCHEMA operations AUTHORIZATION kettu_ops;
ALTER ROLE kettu_ops IN DATABASE kettu_operations SET search_path TO operations;
