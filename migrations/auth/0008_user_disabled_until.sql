ALTER TABLE users ADD COLUMN disabled_until INTEGER;
CREATE INDEX IF NOT EXISTS idx_users_disabled_until
  ON users(disabled_until)
  WHERE status = 'disabled' AND disabled_until IS NOT NULL;
