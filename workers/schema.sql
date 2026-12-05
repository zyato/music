-- Cloudflare D1 schema for Music visit statistics (per-IP & daily session totals)
-- Apply remotely:
--   cd workers && npx wrangler d1 execute music-stats --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS ip_visits (
  ip TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0,
  country TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  asn INTEGER NOT NULL DEFAULT 0,
  as_org TEXT NOT NULL DEFAULT '',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ip_visits_visits ON ip_visits (visits DESC, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_ip_visits_last_seen ON ip_visits (last_seen DESC);

CREATE TABLE IF NOT EXISTS daily_visits (
  day TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0
);
