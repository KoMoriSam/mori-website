ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_updated_at INTEGER;
ALTER TABLE users ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0 CHECK (is_owner IN (0, 1));
ALTER TABLE users ADD COLUMN onboarding_dismissed_at INTEGER;

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  device_type TEXT NOT NULL DEFAULT 'singleDevice',
  backed_up INTEGER NOT NULL DEFAULT 0 CHECK (backed_up IN (0, 1)),
  transports TEXT NOT NULL DEFAULT '[]',
  aaguid TEXT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX passkeys_user_id ON passkeys(user_id, created_at DESC);

CREATE TABLE auth_challenges (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  email TEXT,
  secret_hash TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX auth_challenges_expires ON auth_challenges(expires_at);
CREATE INDEX auth_challenges_lookup ON auth_challenges(kind, email, created_at DESC);
CREATE INDEX auth_challenges_user ON auth_challenges(kind, user_id, created_at DESC);

ALTER TABLE oauth_transactions ADD COLUMN provider TEXT NOT NULL DEFAULT 'github';
ALTER TABLE oauth_transactions ADD COLUMN mode TEXT NOT NULL DEFAULT 'login';
ALTER TABLE oauth_transactions ADD COLUMN link_user_id TEXT;
