-- Hold only posts that were already overdue when a client is reactivated.
-- Future scheduled posts continue to publish at their scheduled time.
ALTER TABLE clients ADD COLUMN backlog_hold_before TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_client_scheduled_at ON posts(client_id, status, scheduled_at);