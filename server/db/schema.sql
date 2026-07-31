-- InsureTrack schema. Run once against the shared Postgres instance.

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id           SERIAL PRIMARY KEY,
  owner_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate_number TEXT NOT NULL,
  vin          TEXT NOT NULL,
  make         TEXT,
  model        TEXT,
  year         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, plate_number)
);

-- One current policy per vehicle. A renewal replaces the row's dates
-- rather than keeping history, since the spec asks for "a policy per
-- vehicle", not a policy history log.
CREATE TABLE IF NOT EXISTS policies (
  id             SERIAL PRIMARY KEY,
  vehicle_id     INTEGER NOT NULL UNIQUE REFERENCES vehicles(id) ON DELETE CASCADE,
  insurer_name   TEXT NOT NULL,
  policy_number  TEXT NOT NULL,
  premium_amount NUMERIC(12,2) NOT NULL,
  sum_insured    NUMERIC(12,2) NOT NULL DEFAULT 0,
  start_date     DATE NOT NULL,
  renewal_date   DATE NOT NULL,
  coverage_type  TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added after the initial release, so existing databases need the column
-- added explicitly. CREATE TABLE IF NOT EXISTS above is a no-op once the
-- table already exists, this line is what actually reaches those.
ALTER TABLE policies ADD COLUMN IF NOT EXISTS sum_insured NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS claims (
  id          SERIAL PRIMARY KEY,
  vehicle_id  INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  claim_date  DATE NOT NULL,
  description TEXT NOT NULL,
  amount      NUMERIC(12,2) NOT NULL,
  status      TEXT NOT NULL DEFAULT 'filed' CHECK (status IN ('filed', 'approved', 'denied')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vehicles_owner ON vehicles(owner_id);
CREATE INDEX IF NOT EXISTS idx_claims_vehicle ON claims(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_policies_renewal ON policies(renewal_date);

-- Session store table for connect-pg-simple (shared across both app
-- servers so either one can serve a request for an existing session).
CREATE TABLE IF NOT EXISTS session (
  sid    VARCHAR NOT NULL COLLATE "default" PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TIMESTAMP(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_expire ON session(expire);
