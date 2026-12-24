-- Cloudflare D1 schema for MarkMate (replaces high-read Firestore paper/page storage)
-- Deploy with:
--   npx wrangler d1 create markmate-db
--   npx wrangler r2 bucket create markmate-papers
--   npx wrangler d1 execute markmate-db --remote --file=migrations/0001_cloudflare_d1.sql

CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  shared_by TEXT NOT NULL,
  title TEXT NOT NULL,
  board TEXT NOT NULL,
  subject TEXT NOT NULL,
  paper_code TEXT NOT NULL,
  session TEXT NOT NULL,
  level TEXT NOT NULL,
  is_community_shared INTEGER NOT NULL DEFAULT 0,
  total_marks INTEGER NOT NULL DEFAULT 75,
  page_count INTEGER NOT NULL DEFAULT 1,
  check_count INTEGER NOT NULL DEFAULT 0,
  cover_r2_key TEXT,
  mark_scheme_summary TEXT,
  mark_scheme_sources_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_papers_shared_created
  ON papers (is_community_shared, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_papers_owner_created
  ON papers (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS paper_pages (
  paper_id TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  owner_id TEXT NOT NULL,
  is_community_shared INTEGER NOT NULL DEFAULT 0,
  original_r2_key TEXT,
  annotated_r2_key TEXT,
  annotations_json TEXT NOT NULL DEFAULT '[]',
  criteria_json TEXT NOT NULL DEFAULT '[]',
  page_score_awarded INTEGER,
  page_score_total INTEGER,
  last_checked_at TEXT,
  PRIMARY KEY (paper_id, page_number),
  FOREIGN KEY (paper_id) REFERENCES papers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_pages_paper
  ON paper_pages (paper_id, page_number ASC);

CREATE TABLE IF NOT EXISTS user_profiles (
  uid TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  handle TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  specialty_boards_json TEXT NOT NULL DEFAULT '[]',
  accent_theme TEXT NOT NULL DEFAULT 'slate',
  plan_id TEXT NOT NULL DEFAULT 'starter_free',
  plan_name TEXT NOT NULL DEFAULT 'Starter Free',
  price_usd_monthly INTEGER NOT NULL DEFAULT 0,
  checks_limit INTEGER NOT NULL DEFAULT 0,
  checks_used INTEGER NOT NULL DEFAULT 0,
  dodo_session_id TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS check_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  paper_id TEXT NOT NULL,
  paper_title TEXT NOT NULL,
  board TEXT NOT NULL,
  paper_code TEXT NOT NULL,
  page_number INTEGER NOT NULL,
  checked_at TEXT NOT NULL,
  score_awarded INTEGER NOT NULL DEFAULT 0,
  score_total INTEGER NOT NULL DEFAULT 0,
  sources_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ledger_user_checked
  ON check_ledger (user_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS compliance_reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  paper_id TEXT NOT NULL,
  paper_title TEXT NOT NULL,
  paper_url TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  claimant_name TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  reporter_email TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_compliance_created
  ON compliance_reports (created_at DESC);

