ALTER TABLE users ADD COLUMN disabled_at INTEGER;
ALTER TABLE users ADD COLUMN disabled_reason TEXT NOT NULL DEFAULT '';

UPDATE users
SET disabled_at = COALESCE(
  (SELECT MAX(created_at) FROM admin_audit_logs WHERE resource = 'users' AND action = 'disable' AND target_id = users.id),
  NULLIF(updated_at, 0),
  created_at
)
WHERE status = 'disabled' AND disabled_at IS NULL;
