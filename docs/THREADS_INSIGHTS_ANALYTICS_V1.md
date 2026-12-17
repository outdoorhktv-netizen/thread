# Threads Insights Analytics 1.0

## What it does
- Adds a private admin-only analytics page at `/analytics.html`.
- Lists connected Threads accounts that have the verified `threads_manage_insights` permission.
- Reads lifetime media insights for the latest 50 locally recorded published posts per selected account.
- Displays views, likes, replies, reposts, quotes and shares, with totals across the posts returned.
- Reads metrics live from Meta; no token is sent to the browser and no analytics data is written to D1.

## API
`GET /api/insights?account_id=<threads_accounts.id>`

Requires an authenticated admin session, a connected account, an encrypted token and the verified `threads_manage_insights` scope. Meta requests use `GET /v1.0/{threads-media-id}/insights` with `metric=views,likes,replies,reposts,quotes,shares`.

## Important limitations
- Media insights are lifetime values. This first version does not offer date-range filtering.
- Only the latest 50 published posts known to Threads Desk are queried.
- Posts published outside Threads Desk are not listed in this first version.
- Meta may return unavailable metrics or errors for individual posts; the page shows partial results and continues.
- Meta documents `views` and `shares` as metrics in development. Nested reply metrics are not included.
- Calls are made sequentially to avoid a burst of requests. Refreshing the page calls Meta again.

No D1 migration is required. Existing publishing, scheduling, OAuth, token refresh and scheduler behavior are unchanged.
