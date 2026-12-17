-- Threads post performance snapshots (additive; preserves existing posts and data)
CREATE TABLE IF NOT EXISTS post_insight_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  threads_account_id INTEGER NOT NULL REFERENCES threads_accounts(id) ON DELETE CASCADE,
  remote_post_id TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  views INTEGER,
  likes INTEGER,
  replies INTEGER,
  reposts INTEGER,
  quotes INTEGER,
  shares INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(post_id, captured_at)
);
CREATE INDEX IF NOT EXISTS idx_post_insight_snapshots_account_time
  ON post_insight_snapshots(threads_account_id, captured_at);
CREATE INDEX IF NOT EXISTS idx_post_insight_snapshots_post_time
  ON post_insight_snapshots(post_id, captured_at);
