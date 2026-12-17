# Threads Post Performance Tracking 1.0

## What it does
- Adds an additive D1 table for periodic post Insights snapshots.
- The existing Scheduler Worker continues publishing every minute.
- A second Cron trigger captures up to the latest 50 published posts per connected Insights-enabled account every six hours.
- Adds `/performance.html` to show the latest cumulative metrics, change since the first snapshot, 24-hour / 7-day / 30-day milestones when available, and the snapshot timeline.

## Deployment
1. Apply `migrations/0004_post_insight_snapshots.sql` to the existing `thread-db` D1 database (remote). Do not reset or replace the database.
2. Merge the PR. Cloudflare Pages will deploy the new API and page.
3. Allow the connected Worker Git deployment to deploy `scheduler/wrangler.toml` and `scheduler/index.js`. Confirm the Worker has both cron triggers: every minute and every six hours.
4. Open `/analytics.html`, then use **貼文成長追蹤**.

## Notes
- No backfilled or fabricated historical snapshots. The first snapshot is recorded at the next six-hour run after deployment; comparisons become available as data accumulates.
- 24-hour / 7-day / 30-day values are the first captured snapshot at or after each milestone, not an exact timestamp reading.
- Snapshot collection reads at most 50 recent published posts per connected account per run and stores cumulative Meta metrics. Meta may omit metrics for individual posts.
- Existing publishing, scheduling, token encryption, and minute-by-minute scheduler logic are preserved.
