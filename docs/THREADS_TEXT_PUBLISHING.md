# Threads Text Publishing Setup

This release adds private text-post drafts and two-step publishing. It does not add image/video uploads, scheduling, AI generation, or public user accounts.

## Meta permission

Threads publishing requires both:
- `threads_basic`
- `threads_content_publish`

In Meta for Developers, open the Threads API use case and ensure `threads_content_publish` is enabled for the app. While the app remains in Development mode, publishing is limited to Threads testers who have accepted the app invitation. Production use for other users may require Meta Advanced Access / App Review.

## Cloudflare Pages variable

After merging this release, update the existing `[vars]` entry in `wrangler.toml`:

```toml
THREADS_SCOPES = "threads_basic,threads_content_publish"
```

Keep the existing Threads App ID, Redirect URI, D1 binding, and both encrypted Secrets unchanged:
- `THREADS_APP_SECRET`
- `THREADS_TOKEN_ENCRYPTION_KEY`

Commit the change to `main` and wait for a successful Pages deployment.

## Re-authorize the test account

The already connected account was authorized with `threads_basic` only. After deployment, open Threads Desk → 帳戶管理, select the same client, and connect the same Threads tester account again. The OAuth callback updates the existing account row with the newly granted scopes and encrypted token; it does not create a duplicate account.

Verify that the account remains shown as connected. Do not copy tokens or authorization codes into chat, GitHub, or browser code.

## Text-only publishing flow

1. Open 貼文管理 and create a draft for a connected client/account.
2. Select 準備發布. The server creates a text media container through `POST /{threads-user-id}/threads`.
3. Wait at least 30 seconds. Refresh the list.
4. Select 正式發布. The server calls `POST /{threads-user-id}/threads_publish` and stores the returned post ID and publish log.

Meta's current documentation limits text posts to 500 characters, with emojis counted by UTF-8 bytes. The app validates the UTF-8 byte length before saving.

## Safety

- Only authenticated administrators can access the post API.
- Access tokens are decrypted only in the server-side Pages Function and are never returned to the browser.
- Draft editing is blocked after a post is published or while it is publishing.
- The publish API enforces the 30-second container processing delay and blocks duplicate concurrent publish requests.
- This release does not add scheduled or background publishing.
