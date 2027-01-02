import { workSchema } from './sharing/schema'

export const schema = `
    CREATE TABLE IF NOT EXISTS members(
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, digest TEXT NOT NULL,
      locked BIGINT NOT NULL DEFAULT 0, created BIGINT NOT NULL,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS staff(
      id TEXT PRIMARY KEY, role TEXT NOT NULL, enabled BIGINT NOT NULL DEFAULT 1,
      digest TEXT NOT NULL, temporary BIGINT NOT NULL DEFAULT 0);
    CREATE UNIQUE INDEX IF NOT EXISTS staffNames ON staff(lower(id));
    CREATE UNIQUE INDEX IF NOT EXISTS soleOwner ON staff(role) WHERE role='owner';
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY, "user" TEXT NOT NULL, device TEXT NOT NULL,
      hash TEXT UNIQUE NOT NULL, scope TEXT NOT NULL, created BIGINT NOT NULL, expires BIGINT NOT NULL);
    ${workSchema}
    CREATE TABLE IF NOT EXISTS video_assets(
      kind TEXT NOT NULL, id TEXT NOT NULL, latest INTEGER NOT NULL, published INTEGER,
      revision INTEGER NOT NULL, uses BIGINT NOT NULL DEFAULT 0,
      favorites BIGINT NOT NULL DEFAULT 0, downloads BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS video_asset_versions(
      kind TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL,
      item JSONB NOT NULL, actor TEXT NOT NULL, created BIGINT NOT NULL,
      PRIMARY KEY(kind,id,version), FOREIGN KEY(kind,id) REFERENCES video_assets);
    CREATE TABLE IF NOT EXISTS video_asset_blobs(
      digest TEXT PRIMARY KEY, data BYTEA NOT NULL,
      CHECK (digest=encode(sha256(data),'hex')));
    CREATE INDEX IF NOT EXISTS userSessions ON sessions("user",expires);
    CREATE TABLE IF NOT EXISTS desktop_codes(
      hash TEXT PRIMARY KEY, "user" TEXT NOT NULL REFERENCES members(id),
      redirect TEXT NOT NULL, challenge TEXT NOT NULL, info TEXT NOT NULL, expires BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS desktop_clients(
      id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, info TEXT NOT NULL,
      refresh TEXT UNIQUE NOT NULL, previous TEXT UNIQUE, salt TEXT, refreshed BIGINT NOT NULL,
      access_until BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS products(
      sku TEXT NOT NULL, version BIGINT NOT NULL, cents BIGINT NOT NULL,
      points BIGINT NOT NULL, enabled BIGINT NOT NULL, PRIMARY KEY(sku,version));
    CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY, "user" TEXT NOT NULL REFERENCES members, sku TEXT NOT NULL, version BIGINT NOT NULL,
      cents BIGINT NOT NULL, points BIGINT NOT NULL, state TEXT NOT NULL, "transactionId" TEXT UNIQUE,
      "orderKey" TEXT NOT NULL, created BIGINT NOT NULL, paid BIGINT, refunded BIGINT,
      UNIQUE("user","orderKey"), FOREIGN KEY(sku,version) REFERENCES products,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS userOrders ON orders("user",created);
    CREATE TABLE IF NOT EXISTS paymentEvents(
      event TEXT PRIMARY KEY, "transactionId" TEXT NOT NULL, "orderId" TEXT NOT NULL REFERENCES orders, at BIGINT NOT NULL);
    CREATE TABLE IF NOT EXISTS periods(
      id TEXT PRIMARY KEY REFERENCES orders, "user" TEXT NOT NULL REFERENCES members,
      starts BIGINT NOT NULL, ends BIGINT NOT NULL, anchor BIGINT NOT NULL, points BIGINT NOT NULL,
      issued BIGINT NOT NULL DEFAULT 0, UNIQUE("user",starts));
    CREATE TABLE IF NOT EXISTS batches(
      id TEXT PRIMARY KEY, "user" TEXT NOT NULL REFERENCES members, kind TEXT NOT NULL, source TEXT NOT NULL UNIQUE,
      initial BIGINT NOT NULL, remaining BIGINT NOT NULL, held BIGINT NOT NULL DEFAULT 0,
      expires BIGINT, CHECK(remaining BETWEEN 0 AND initial AND held BETWEEN 0 AND remaining),
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS userBatches ON batches("user",expires);
    CREATE TABLE IF NOT EXISTS entries(
      id TEXT PRIMARY KEY,"user" TEXT NOT NULL REFERENCES members,batch TEXT NOT NULL REFERENCES batches,
      source TEXT NOT NULL,ref TEXT NOT NULL,event TEXT NOT NULL,delta BIGINT NOT NULL,
      reserved BIGINT NOT NULL,balance BIGINT NOT NULL,at BIGINT NOT NULL,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS userEntries ON entries("user",at);
    CREATE TABLE IF NOT EXISTS rates(
      model TEXT NOT NULL,protocol TEXT NOT NULL,version BIGINT NOT NULL,input BIGINT NOT NULL,output BIGINT NOT NULL,
      cached BIGINT NOT NULL, write BIGINT NOT NULL, "costIn" BIGINT NOT NULL, "costOut" BIGINT NOT NULL,
      "costCached" BIGINT NOT NULL, "costWrite" BIGINT NOT NULL,"maxOutput" BIGINT NOT NULL,
      budget BIGINT NOT NULL,premium BIGINT NOT NULL,enabled BIGINT NOT NULL,simulated BIGINT NOT NULL,
      PRIMARY KEY(model,version),
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    ALTER TABLE rates ADD COLUMN IF NOT EXISTS "contextWindow" BIGINT;
    ALTER TABLE rates ADD COLUMN IF NOT EXISTS multiplier NUMERIC(9,6) NOT NULL DEFAULT 1
      CHECK (multiplier > 0 AND multiplier <= 100);
    CREATE TABLE IF NOT EXISTS requests(
      id TEXT PRIMARY KEY,"user" TEXT NOT NULL REFERENCES members,model TEXT NOT NULL,task TEXT NOT NULL,
      version BIGINT NOT NULL,state TEXT NOT NULL,reserved BIGINT NOT NULL,charged BIGINT NOT NULL DEFAULT 0,
      input BIGINT NOT NULL DEFAULT 0, output BIGINT NOT NULL DEFAULT 0,cached BIGINT NOT NULL DEFAULT 0,
      writes BIGINT NOT NULL DEFAULT 0,reason TEXT NOT NULL DEFAULT '',at BIGINT NOT NULL,finished BIGINT,
      cost BIGINT NOT NULL DEFAULT 0, "firstByte" BIGINT, "costLimit" BIGINT NOT NULL, "requestKey" TEXT NOT NULL,
      UNIQUE("user","requestKey"), FOREIGN KEY(model,version) REFERENCES rates,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS userRequests ON requests("user",at);
    CREATE INDEX IF NOT EXISTS modelRequests ON requests(model,at);
    CREATE TABLE IF NOT EXISTS holds(
      ref TEXT NOT NULL REFERENCES requests,batch TEXT NOT NULL REFERENCES batches,
      amount BIGINT NOT NULL, charged BIGINT NOT NULL DEFAULT 0, PRIMARY KEY(ref,batch),
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS channels(
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, name TEXT NOT NULL, protocols TEXT NOT NULL,
      budget BIGINT NOT NULL, parallel BIGINT NOT NULL, version BIGINT NOT NULL, enabled BIGINT NOT NULL,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE TABLE IF NOT EXISTS modelPlans(
      model TEXT NOT NULL, version BIGINT NOT NULL, name TEXT NOT NULL, routes TEXT NOT NULL,
      PRIMARY KEY(model,version), FOREIGN KEY(model,version) REFERENCES rates);
    CREATE TABLE IF NOT EXISTS dispatches(
      ref TEXT PRIMARY KEY REFERENCES requests, channel TEXT NOT NULL REFERENCES channels,
      upstream TEXT NOT NULL, priority BIGINT NOT NULL, skipped TEXT NOT NULL, protocol TEXT NOT NULL,
      quantity BIGINT NOT NULL, due BIGINT, "costIn" BIGINT NOT NULL, "costOut" BIGINT NOT NULL,
      "costCached" BIGINT NOT NULL, "costWrite" BIGINT NOT NULL);
    DO $$ BEGIN
      IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema()
        AND table_name='rates' AND column_name='input' AND data_type='bigint') THEN
        ALTER TABLE rates ALTER COLUMN "input" TYPE NUMERIC(18,6),
          ALTER COLUMN "output" TYPE NUMERIC(18,6),
          ALTER COLUMN "cached" TYPE NUMERIC(18,6),
          ALTER COLUMN "write" TYPE NUMERIC(18,6),
          ALTER COLUMN "costIn" TYPE NUMERIC(18,6),
          ALTER COLUMN "costOut" TYPE NUMERIC(18,6),
          ALTER COLUMN "costCached" TYPE NUMERIC(18,6),
          ALTER COLUMN "costWrite" TYPE NUMERIC(18,6);
        ALTER TABLE dispatches ALTER COLUMN "costIn" TYPE NUMERIC(18,6),
          ALTER COLUMN "costOut" TYPE NUMERIC(18,6),
          ALTER COLUMN "costCached" TYPE NUMERIC(18,6),
          ALTER COLUMN "costWrite" TYPE NUMERIC(18,6);
      END IF;
    END $$;
    CREATE INDEX IF NOT EXISTS channelDispatch ON dispatches(channel);
    CREATE INDEX IF NOT EXISTS videoDue ON dispatches(due) WHERE due IS NOT NULL;
    CREATE TABLE IF NOT EXISTS reviews(
      id TEXT PRIMARY KEY,kind TEXT NOT NULL,target TEXT NOT NULL,payload TEXT NOT NULL,
      reason TEXT NOT NULL,maker TEXT NOT NULL,reviewer TEXT,state TEXT NOT NULL,at BIGINT NOT NULL,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE UNIQUE INDEX IF NOT EXISTS pendingReview ON reviews(kind,target) WHERE state='pending';
    CREATE TABLE IF NOT EXISTS audit(
      id TEXT PRIMARY KEY, actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,detail TEXT NOT NULL,at BIGINT NOT NULL,
      rowid BIGINT GENERATED ALWAYS AS IDENTITY);
    CREATE INDEX IF NOT EXISTS reviewDecisions ON audit(target) WHERE action IN ('approve','reject');
    CREATE TABLE IF NOT EXISTS config(name TEXT PRIMARY KEY,value TEXT NOT NULL);
`

export const initialCatalog = `
    INSERT INTO channels VALUES
      ('local-a','Kettu Local','Local A','["messages","chat","responses","image","speech","transcription","video"]',50000000,10,1,1),
      ('local-b','Kettu Local','Local B','["messages","chat","responses","image","speech","transcription","video"]',50000000,10,1,1) ON CONFLICT DO NOTHING;
    UPDATE channels SET protocols='["messages","chat","responses","image","speech","transcription","video"]'
      WHERE id IN ('local-a','local-b') AND version=1 AND protocols='["messages","chat","image","speech","transcription","video"]';
    INSERT INTO products VALUES ('monthly',1,3900,39000000,1),('pack',1,990,6500000,1) ON CONFLICT DO NOTHING;
    INSERT INTO rates VALUES
      ('standard', 'messages',1,26,156,13,39,2,10,1,3,4096,50000000,0,1,1),
      ('coder', 'responses',1,39,195,13,39,3,12,1,3,4096,50000000,0,1,1),
      ('writer', 'chat',1,39,195,13,39,3,12,1,3,4096,50000000,0,1,1) ON CONFLICT DO NOTHING;
`
