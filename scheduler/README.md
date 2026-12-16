Threads Desk Scheduler Worker 1.0

Deploy this as a separate Cloudflare Worker from the scheduler/ directory. Add THREADS_TOKEN_ENCRYPTION_KEY as an encrypted Worker Secret using the exact same value as the existing Pages secret. Do not generate a new key: existing encrypted tokens require the original key. Never put the key in GitHub or chat.

The Worker binds the existing thread-db D1 database and runs every minute. It processes only due posts for active clients. It claims each due post with a conditional D1 update, creates a Threads media container, waits until a later Cron run after the 30-second readiness window, then atomically claims and publishes. Success marks published; errors mark failed and write publish_logs. Failed posts are not automatically retried; review and reschedule manually. No D1 migration is required.

After deployment, verify Settings > Triggers shows * * * * *. Do not change or remove the Pages encryption secret.
Deployment setup verified.
