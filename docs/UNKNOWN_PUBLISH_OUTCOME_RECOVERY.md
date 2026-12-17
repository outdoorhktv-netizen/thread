# Unknown Threads Publish Outcome Recovery

## Why this exists

A publish request can reach Threads even when the response is lost, a Worker is interrupted, or the database write fails after Threads accepts the post. Automatically changing that attempt to `failed` and retrying can create a duplicate post.

## Safety contract

- Once a post enters `publishing`, transport errors and ambiguous successful responses keep it in `publishing`.
- The scheduler never automatically retries a post in `publishing`.
- A publishing attempt becomes eligible for manual review only after 15 minutes without an update.
- The admin must open the correct Threads profile and inspect the post before choosing either recovery action.
- If the post is found, the admin supplies its Threads permalink and marks it published. The record initially has no `remote_post_id`; it is not duplicated when history sync later encounters the same permalink.
- During history sync, the account-scoped permalink is normalized across Threads.com / Threads.net hostnames and URL query strings. A matching manually verified record is updated in place with Meta's real post ID and metadata, allowing future Insights snapshots to include it.
- If the post is not found, the admin explicitly confirms that fact. The record becomes `failed`, its old media container is cleared, and a new prepare/publish attempt is allowed.
- Definite non-2xx Meta publish responses remain ordinary failures and require a fresh media container.
- If Meta does not return a permalink, the system cannot safely match by URL; it imports according to the normal remote-ID duplicate check rather than guessing from text.

## Operator steps

1. Wait at least 15 minutes after the last update.
2. Open the connected Threads account in a separate tab and inspect the profile for the exact text.
3. If present, use **我已在 Threads 找到貼文** and paste the post permalink.
4. Only if absent, use **我已確認沒有發布**. This clears the old container so a new attempt can be prepared.
5. If uncertain, do neither action. Leave the post in `publishing` and investigate further.
6. After confirming a found post, use **同步歷史貼文** on the same connected account. The existing record should be reconciled, not duplicated.

## Data and compatibility

This update changes only the authenticated recovery and history-sync Pages Functions plus this document. It adds no D1 migration, deletes no records, changes no OAuth/token handling, changes no Cron cadence, and does not alter normal successful publishing. Existing manually verified records are matched during future syncs when Meta returns the same permalink.
