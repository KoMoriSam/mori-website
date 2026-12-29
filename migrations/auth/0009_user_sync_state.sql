CREATE TABLE IF NOT EXISTS user_sync_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reading_json TEXT NOT NULL DEFAULT '{}',
  announcements_json TEXT NOT NULL DEFAULT '{}',
  games_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);
