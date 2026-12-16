-- Admin login throttling. Additive migration; existing records are preserved.
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL COLLATE NOCASE,
  success INTEGER NOT NULL DEFAULT 0 CHECK (success IN (0,1)),
  attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_admin_login_attempts_email_time
  ON admin_login_attempts(email, attempted_at, success);
