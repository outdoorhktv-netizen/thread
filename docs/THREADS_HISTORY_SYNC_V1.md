# Threads History Sync 1.0

## What it does
- Adds an authenticated admin endpoint to import the connected account's existing Threads posts.
- Uses Meta's official `GET /{threads-user-id}/threads` endpoint with the account's encrypted OAuth token.
- Requires the existing `threads_basic` permission; it does not require an additional OAuth scope.
- Imports post text, Meta post ID, original timestamp, media type, permalink and quote-post flag into the existing `posts` table.
- Imported posts are marked `published` and linked to the selected client and Threads account, so the existing Insights dashboard can request their metrics.
- Skips any Meta post ID already present in the database. Existing records are not overwritten or deleted.

## Usage
1. Open `/analytics.html` and select a connected Threads account.
2. Click **同步歷史貼文** and confirm.
3. The first run imports up to 500 posts (5 pages × 100). If more posts are available, click again to continue.
4. Refresh the analytics view to retrieve Insights for imported posts.

## Safety and limitations
- Admin session is required.
- Access tokens remain server-side and are never returned to the browser.
- The API only follows pagination URLs on `graph.threads.com`.
- A post that Meta does not expose to this app-scoped user will not be imported.
- Some post formats may not include text; these are represented with a media-type placeholder while preserving their Meta ID and media metadata.
- No database migration is required. Existing data, publishing, scheduling and the scheduler Worker are unchanged.
