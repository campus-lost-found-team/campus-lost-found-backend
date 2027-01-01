-- =====================================================================
-- Campus Lost & Found: database schema (PostgreSQL)
-- Safe to run many times. It works for a NEW database and also upgrades
-- an OLD database made from the first version of this project.
-- Run it with:  npm run db:init
-- =====================================================================

-- ---------- users ----------
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100)  NOT NULL,
  email         VARCHAR(255)  NOT NULL UNIQUE,
  password_hash VARCHAR(255)  NOT NULL,
  role          VARCHAR(10)   NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ---------- items (lost and found reports) ----------
CREATE TABLE IF NOT EXISTS items (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        VARCHAR(10)   NOT NULL CHECK (type IN ('lost', 'found')),
  title       VARCHAR(150)  NOT NULL,
  description TEXT,
  category    VARCHAR(50),
  location    VARCHAR(150),
  date_event  DATE,
  image_url   VARCHAR(255),
  status      VARCHAR(10)   NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'returned')),
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ---------- claims (a person says "this is mine") ----------
CREATE TABLE IF NOT EXISTS claims (
  id          SERIAL PRIMARY KEY,
  item_id     INTEGER       NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  claimant_id INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message     TEXT,
  status      VARCHAR(10)   NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note  VARCHAR(300),
  decided_by  INTEGER       REFERENCES users(id) ON DELETE SET NULL,
  decided_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- ---------- notifications (the bell on the website) ----------
CREATE TABLE IF NOT EXISTS notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       VARCHAR(30)  NOT NULL,   -- new_item, new_claim, claim_approved, claim_rejected, item_returned
  title      VARCHAR(120) NOT NULL,
  message    TEXT,
  item_id    INTEGER      REFERENCES items(id)  ON DELETE CASCADE,
  claim_id   INTEGER      REFERENCES claims(id) ON DELETE CASCADE,
  is_read    BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------- activity_log (the "Recent activity" list on the admin dashboard) ----------
CREATE TABLE IF NOT EXISTS activity_log (
  id         SERIAL PRIMARY KEY,
  kind       VARCHAR(20)  NOT NULL CHECK (kind IN ('report', 'claim', 'telegram', 'returned')),
  title      VARCHAR(120) NOT NULL,
  detail     VARCHAR(255) NOT NULL DEFAULT '',
  item_id    INTEGER      REFERENCES items(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------- upgrade an old database (does nothing on a new one) ----------
ALTER TABLE claims ADD COLUMN IF NOT EXISTS admin_note VARCHAR(300);
ALTER TABLE claims ADD COLUMN IF NOT EXISTS decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE claims ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;

-- Old databases stored times WITHOUT a time zone. That shifts times by hours when the
-- server and the database use different zones, so convert them to "timestamptz".
-- (Old times are read in the database time zone. Nothing happens on a new database.)
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND data_type = 'timestamp without time zone'
      AND (table_name, column_name) IN (
        ('users', 'created_at'), ('items', 'created_at'), ('claims', 'created_at'),
        ('claims', 'decided_at'), ('notifications', 'created_at'), ('activity_log', 'created_at'))
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE current_setting(''TimeZone'')',
                   r.table_name, r.column_name, r.column_name);
  END LOOP;
END $$;

-- ---------- indexes (faster lists) ----------
CREATE INDEX IF NOT EXISTS idx_items_created      ON items (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_user         ON items (user_id);
CREATE INDEX IF NOT EXISTS idx_items_type_status  ON items (type, status);
CREATE INDEX IF NOT EXISTS idx_claims_item        ON claims (item_id);
CREATE INDEX IF NOT EXISTS idx_claims_claimant    ON claims (claimant_id);
CREATE INDEX IF NOT EXISTS idx_claims_status      ON claims (status);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_created   ON activity_log (created_at DESC);

-- One person can have only ONE pending claim on the same item (the database enforces it).
CREATE UNIQUE INDEX IF NOT EXISTS uniq_pending_claim
  ON claims (item_id, claimant_id) WHERE status = 'pending';

-- profile picture on the Account page
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url VARCHAR(255);

-- the day an item was given back
ALTER TABLE items ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;

-- website text and lists the admin can change, and password reset requests
CREATE TABLE IF NOT EXISTS settings (key VARCHAR(40) PRIMARY KEY, value TEXT NOT NULL);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_requested_at TIMESTAMPTZ;
