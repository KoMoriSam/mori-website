ALTER TABLE users ADD COLUMN uid INTEGER CHECK (uid >= 1);
ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN nickname TEXT;
ALTER TABLE users ADD COLUMN email TEXT;
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;
ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN website TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN locale TEXT;
ALTER TABLE users ADD COLUMN avatar_source TEXT NOT NULL DEFAULT 'oauth' CHECK (avatar_source IN ('oauth', 'custom'));
ALTER TABLE users ADD COLUMN profile_meta TEXT NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login_at INTEGER;
ALTER TABLE users ADD COLUMN last_seen_at INTEGER;

UPDATE users SET updated_at = created_at WHERE updated_at = 0;

CREATE UNIQUE INDEX users_uid_unique ON users(uid) WHERE uid IS NOT NULL;
CREATE UNIQUE INDEX users_username_nocase ON users(lower(username)) WHERE username IS NOT NULL;
CREATE UNIQUE INDEX users_email_nocase ON users(lower(email)) WHERE email IS NOT NULL;
CREATE INDEX users_created_at ON users(created_at DESC);

INSERT OR IGNORE INTO auth_settings (key, value, updated_at)
VALUES ('next_auto_uid', '51', 0);
