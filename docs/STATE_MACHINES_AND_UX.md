# Threads Desk — State Machine & UX Safety Audit

Audit baseline: `main` at `51c5af10a00b671a5c059568aac826df72a64da6` (2026-12-17, after PR #38).

This document records the implicit state machines found in the application and the UX rules that should govern future changes. The application is intentionally private and single-admin. Existing records, OAuth credentials, encrypted tokens, and scheduled jobs must be preserved.

## 1. Authentication and administrator lifecycle

**States**
- Uninitialized: no administrator exists.
- Setup available: setup key configured and no administrator exists.
- Active: an active administrator can create a session.
- Locked out: the email has at least five failed attempts in the rolling 15-minute window.
- Session expired/revoked: the session is absent, expired, or its administrator is inactive.

**Transitions**
- Uninitialized → Active: one-time setup succeeds.
- Active → Active session: valid login creates a 7-day session.
- Active session → revoked: logout or expiry.
- Failed login → locked out: rate limit reached.

**UX contract**
- Never expose setup again after the first administrator exists.
- Explain lockout duration and preserve the entered email, but never retain the password.
- On 401, redirect to login and explain that the session expired; do not silently discard unsaved form content where it can safely be retained locally for that page session.

## 2. Client lifecycle

**States:** active → paused → active; active/paused → archived. Archived clients are retained, not deleted.

**Implicit operational behavior**
- Scheduling rejects inactive clients.
- Scheduler only selects active clients. Paused/archived clients therefore hold queued scheduled posts rather than publishing them.
- Reactivating a client can make overdue scheduled posts eligible immediately.

**UX contract**
- Before pausing or archiving, show the number of queued posts and explain that publishing will pause.
- On reactivation, show overdue queued posts and ask for confirmation before releasing them. Do not silently publish a backlog.

## 3. Brand lifecycle

**States:** active ↔ archived (archived brands cannot be newly linked to accounts).

**Implicit behavior**
- Existing account links can remain on an archived brand.
- Brand reports and overview data may still include historical data for archived brands.

**UX contract**
- Preserve historical links and reporting.
- Clearly label archived brands and prevent new account assignment until reactivated.

## 4. Threads account lifecycle

**States:** not_connected → OAuth_pending → connected_basic_only / connected; connected → refreshed; connected → expired/error; connected → not_connected (manual disconnect).

**OAuth sub-state**
- A one-time hashed state is created for a specific admin/client and expires after 10 minutes.
- Callback consumes the state before exchanging the single-use authorization code.
- Actual granted scopes are verified with Meta; requested scopes must never be treated as granted scopes.

**Important integrity rule**
- A Threads identity is unique. Reconnecting the same Threads identity under another client moves the existing account row. Its old brand association must be cleared because that brand belongs to the previous client.

**UX contract**
- Show which client will own the account before OAuth starts.
- Show actual granted capabilities, not requested capabilities.
- Before disconnecting, show every scheduled post affected, including already-due posts.
- Keep the account row and historical posts; disconnect must never delete content or analytics.

## 5. Post lifecycle — primary state machine

**Persisted states**
- `draft`: editable, not submitted.
- `scheduled`: queued for the scheduler.
- `publishing`: a publish attempt has been claimed.
- `published`: Meta returned a remote post ID and the result was saved.
- `failed`: a definite failure or a failure requiring operator attention.
- `cancelled`: reserved status; current cancellation flow returns scheduled posts to draft instead.

**Allowed intended transitions**
- Create/import → draft.
- draft/failed → scheduled.
- scheduled → draft (cancel schedule).
- draft/failed → publishing (manual publish claim).
- scheduled → publishing (scheduler claim).
- publishing → published (confirmed Meta success).
- publishing → failed (definite rejection or uncertain network outcome; the error text must distinguish these).

**Critical UX distinction**
- A definite Meta rejection is safe to prepare again with a fresh container.
- A network timeout after submitting a publish request is an *unknown outcome*, not proof of failure. The admin must check Threads before retrying to avoid duplicate posts.
- A worker crash after claiming `publishing` can leave a stale in-progress record. It must not be blindly retried; recovery needs an explicit “verify on Threads” path.

**UX contract**
- Always show the next available action and explain why an action is disabled.
- Never present “failed” as “definitely not published” when the outcome is uncertain.
- A post must not be edited, scheduled, or submitted twice while another operation is in progress.
- Preserve the original content and error details on failure.

## 6. Media-container preparation sub-state

**Implicit states:** no container → creating → container created/waiting (minimum 30 seconds) → ready → published/invalidated.

The container is stored in `posts.media_json`; it is not itself a post status.

**UX contract**
- Show a visible countdown/ready time.
- Reuse a valid prepared container for the same unchanged text/account.
- Clear it when text/account/schedule changes or Meta definitively rejects it.
- Do not create a second container while the first preparation request is still in flight.

## 7. Scheduled publishing worker

**States:** due scheduled row → lock acquired → container creation → waiting for readiness → publishing → published/failed.

The active deployed entry point is `scheduler/index.js`, configured by `scheduler/wrangler.toml`. It runs every minute for publishing and every six hours for insight snapshots.

The legacy source file `scheduler/worker.js` remains for historical reference. Both `scheduler/wrangler.toml` and the compatibility config `wrangler-scheduler.toml` now point to the active `scheduler/index.js` implementation and include the publishing and six-hour insights schedules. Do not deploy `scheduler/worker.js` directly.

**UX contract**
- A scheduler failure must identify whether it was a definite rejection or an unknown publish outcome.
- Do not automatically retry uncertain publish outcomes.
- If a client/account is paused or disconnected, keep the queued post visible and explain why it is on hold.

## 8. Insights and performance history

**States:** not synced → synced/imported → waiting for first snapshot → snapshots accumulating → metrics available / metric unavailable.

Meta metrics are cumulative. A zero value, unavailable metric, and not-yet-captured snapshot are different states and must not be conflated.

**UX contract**
- Show last successful sync/snapshot time.
- Label imported historical posts separately from posts published by Threads Desk where relevant.
- Explain that 24h/7d/30d comparisons require snapshots at those milestones; missing snapshots are not zero performance.

## 9. AI generation and bulk import

**AI generation states:** idle → generating → generated / failed. Generated text is an unsaved editor value; it must never be saved or published automatically.

**Bulk import states:** no file → parsing → preview-valid / preview-invalid → importing → imported / failed. Import creates drafts only; it never schedules or publishes.

**UX contract**
- Disable duplicate submission while requests are in flight.
- Preserve the preview/file selection after validation or network failure when possible.
- Report row numbers and reasons for invalid items.
- Clearly distinguish generated/imported text from saved drafts.

## 10. Guardrails applied in this audit

This audit applies only backward-compatible safeguards:
1. Clear a brand association when a reconnect moves a Threads account to a different client.
2. Warn/block account disconnection when any scheduled posts remain, including due-but-not-yet-processed posts.
3. Validate that a scheduled post's connected account belongs to the same client as the post.

No rows are deleted. No tokens or secrets are changed. No migration is required. Publishing, OAuth protocol, cron cadence, and historical metrics logic are otherwise unchanged.

## 11. Recommended future sequence

1. Add a safe “unknown publish outcome / verify before retry” recovery state and stale-`publishing` operator workflow. This requires an additive migration and careful UI/API coordination; do not implement as an automatic retry.
2. Add client pause/archive confirmation with queued-post counts and an explicit backlog-release action.
3. Add a single shared post-state/action component so list, calendar, and reports use identical labels and available actions.
4. Add end-to-end tests for every transition and concurrency race before changing the publishing worker.


## 12. Follow-up safety pass — baseline 51c5af1

The follow-up review identified additional high-risk transitions. This pass applies the first three safeguards without changing the database schema:

1. Both scheduler Wrangler configs now target the active `scheduler/index.js` entry point and include the publishing and six-hour insights cron schedules. The legacy `scheduler/worker.js` remains in the repository but is no longer referenced by either deployment config.
2. Manual prepare and publish endpoints reject paused or archived clients. The manual publish claim also checks that the client is still active in the same conditional database update.
3. Client pause operations through both lifecycle and offboarding APIs are blocked while any post is in `publishing`, including records awaiting manual verification. This closes the race where an in-flight publish could continue after a client was shown as paused.
4. Manual and scheduled publishing now treat HTTP 408 and 5xx responses as unknown outcomes. The post remains `publishing` for the existing manual-review recovery flow; it is not marked failed or offered a blind retry.
5. A definite non-408 4xx rejection in the scheduler clears the old media container, matching the manual publishing path before a fresh preparation attempt.

No migration, row deletion, token change, OAuth change, or cron cadence change is required. The scheduler Worker must be redeployed after merging because `scheduler/index.js` and the legacy deployment config are both updated; Cloudflare Pages must also be redeployed for the Pages Function and client lifecycle changes.


## 13. Bulk import retry safety — PR follow-up

Bulk draft imports now use a client-generated idempotency key and a server-side request fingerprint. A repeated request with the same key and payload returns the original completed result instead of inserting another set of drafts. A different payload cannot reuse the same key. In-progress requests are held for five minutes before a safe recovery claim; failed batches can be retried with the same key. The post inserts and completion record are committed in one D1 batch, so a completed batch is replay-safe after a lost browser response.

The browser keeps the request key in session storage for the current tab so reloading and retrying the same file, client, account, and content reuses the key. A deliberate new import receives a new key. Imports still create drafts only and never schedule or publish.
