# Threads Desk — Post Scheduling 1.0

## What is included
- Admin-only API to schedule an existing draft, reschedule a scheduled post, or cancel a scheduled post.
- A separate Cloudflare Worker runs every minute and processes up to 10 due posts per invocation.
- Uses the existing D1 database and encrypted Threads access tokens. No migration or plaintext token storage.
- The scheduler creates a Threads text container at/after the scheduled time, then publishes on a later cron invocation after Meta's 30-second processing window.
- Failures are recorded as `failed` with a `publish_logs` error entry. Failed posts are not automatically retried.

## Deploy the Pages app
The Pages app deploys normally from the existing `main` branch. No D1 migration is required.

## Deploy the scheduler Worker
From the repository root, deploy the separate Worker:
```sh
npx wrangler deploy --config wrangler-scheduler.toml
```

Set the same encryption secret used by the Pages app on the scheduler Worker:
```sh
npx wrangler secret put THREADS_TOKEN_ENCRYPTION_KEY --config wrangler-scheduler.toml
```
Paste the existing 32-byte Base64 key locally into Wrangler's prompt. Never commit it or share it in chat.

The D1 binding is declared in `wrangler-scheduler.toml`. Cron runs every minute. Verify the Worker is deployed and its Cron Trigger is listed in the Cloudflare dashboard.

## API
- `POST /api/posts/:id/schedule` JSON: `{"scheduled_at":"2026-12-18T10:00:00+08:00"}`
- `POST /api/posts/:id/cancel`

Scheduling requires a connected account with `threads_content_publish`. The time must be at least one minute in the future. Times are stored in UTC. A post may be edited only after cancellation returns it to draft.
