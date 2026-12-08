-- Cloudflare D1 Schema for Nigeria Election Monitoring Sponsors & Donations
-- Run: wrangler d1 migrations apply eagle-eyes-election

CREATE TABLE IF NOT EXISTS donations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT UNIQUE NOT NULL,
  gateway TEXT NOT NULL CHECK (gateway IN ('paystack', 'nowpayments')),
  type TEXT NOT NULL CHECK (type IN ('anonymous', 'brand')),
  name TEXT DEFAULT '',
  email TEXT NOT NULL,
  amount REAL NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paid',
  gateway_payment_id TEXT DEFAULT '',
  brand_image_url TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_donations_ref ON donations(reference);
CREATE INDEX IF NOT EXISTS idx_donations_created ON donations(created_at DESC);

CREATE TABLE IF NOT EXISTS sponsors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  donation_reference TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  image_url TEXT NOT NULL,
  amount REAL DEFAULT 0,
  currency TEXT DEFAULT 'NGN',
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sponsors_active ON sponsors(active, created_at DESC);

