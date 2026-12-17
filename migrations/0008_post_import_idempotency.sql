-- Idempotency records prevent a retried bulk-import request from creating duplicate drafts.
CREATE TABLE IF NOT EXISTS post_import_batches (
  idempotency_key TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL,
  threads_account_id INTEGER NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
  created_count INTEGER,
  total_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_post_import_batches_updated_at
  ON post_import_batches(status, updated_at);