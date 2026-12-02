ALTER TABLE users ADD COLUMN username_updated_at INTEGER;
ALTER TABLE users ADD COLUMN oauth_avatar_url TEXT NOT NULL DEFAULT '';

UPDATE users
SET oauth_avatar_url = avatar_url
WHERE avatar_source = 'oauth' AND oauth_avatar_url = '';
