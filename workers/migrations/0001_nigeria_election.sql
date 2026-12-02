-- Cloudflare D1 Schema for Nigeria Election Monitoring
-- Run: wrangler d1 migrations apply eagle-eyes-election

CREATE TABLE IF NOT EXISTS polling_units (
  pu_code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  location_desc TEXT DEFAULT '',
  state TEXT NOT NULL,
  lga TEXT NOT NULL,
  ward TEXT NOT NULL,
  registered_voters INTEGER DEFAULT 0,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  precision TEXT DEFAULT 'corridor',
  as_of TEXT DEFAULT '2026-12-02'
);

CREATE INDEX IF NOT EXISTS idx_pu_state ON polling_units(state);
CREATE INDEX IF NOT EXISTS idx_pu_state_lga ON polling_units(state, lga);

CREATE TABLE IF NOT EXISTS pu_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pu_code TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live', '24h')),
  source_number INTEGER NOT NULL,
  url TEXT NOT NULL,
  platform TEXT DEFAULT 'link',
  submitted_by TEXT DEFAULT 'volunteer',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sources_pu_mode ON pu_sources(pu_code, mode, source_number);

CREATE TABLE IF NOT EXISTS social_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pu_code TEXT NOT NULL,
  platform TEXT NOT NULL,
  url TEXT DEFAULT '',
  author TEXT DEFAULT 'Volunteer',
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_social_pu ON social_posts(pu_code, created_at DESC);

