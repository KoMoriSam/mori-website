ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('user', 'member', 'admin'));

UPDATE users SET role = CASE WHEN can_read_novel = 1 THEN 'member' ELSE 'user' END;

INSERT OR IGNORE INTO auth_settings (key, value, updated_at)
VALUES (
  'default_user_role',
  COALESCE(
    (SELECT CASE WHEN value = '0' THEN 'user' ELSE 'member' END FROM auth_settings WHERE key = 'default_can_read_novel'),
    'member'
  ),
  0
);
