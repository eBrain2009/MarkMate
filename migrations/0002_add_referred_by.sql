-- Additive migration: add creator/YouTube referral attribution to user_profiles
-- Safe to run on an existing D1 database (does not drop or modify existing rows).
-- Execute with:
--   npx wrangler d1 execute markmate-db --remote --file=migrations/0002_add_referred_by.sql

ALTER TABLE user_profiles ADD COLUMN referred_by TEXT;

CREATE INDEX IF NOT EXISTS idx_user_profiles_referred_by
  ON user_profiles (referred_by);
