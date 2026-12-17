# Unknown Threads Publish Outcome Recovery

## Why this exists

A publish request can reach Threads even when the response is lost, a Worker is interrupted, or the database write fails after Threads accepts the post. Automatically changing that attempt to `failed` and retrying can create a duplicate post.

## Safety contract

- Once a post enters `publishing`, transport errors and ambiguous successful responses keep it in `publishing`.
- The scheduler never automatically retries a post in `publishing`.
- A publishing attempt becomes eligible for manual review only after 15 minutes without an update.
- The admin must open the correct Threads profile and inspect the post before choosing either recovery action.
- If the post is found, the admin supplies its Threads permalink and marks it published. Because the original API post ID was not received, this manually verified record intentionally has no `remote_post_id` and will not contribute to Insights snapshots.
- If the post is not found, the admin explicitly confirms that fact. The record becomes `failed`, its old media container is cleared, and a new prepare/publish attempt is allowed.
- Definite non-2xx Meta publish responses remain ordinary failures and require a fresh media container.

## Operator steps

1. Wait at least 15 minutes after the last update.
2. Open the connected Threads account in a separate tab and inspect the profile for the exact text.
3. If present, use **我已在 Threads 找到貼文** and paste the post permalink.
4. Only if absent, use **我已確認沒有發布**. This clears the old container so a new attempt can be prepared.
5. If uncertain, do neither action. Leave the post in `publishing` and investigate further.

## Data and compatibility

This change adds one authenticated Pages Function endpoint and additive response fields. It does not alter the D1 schema, delete records, change OAuth/token handling, change Cron cadence, or alter the normal successful publishing flow. Existing `publishing` records are not automatically modified.
