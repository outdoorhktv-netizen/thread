# Threads Desk — Meta Threads OAuth Setup

This feature uses Meta's official Threads OAuth authorization-code flow. Keep the Meta app secret, encryption key, and all user access tokens server-side.

## 1. Apply the additive D1 migration

Run the contents of `migrations/0003_threads_oauth_states.sql` once in the Cloudflare D1 Console for `thread-db`. It only creates the one-time OAuth state table and its index; it does not modify or delete existing client/account data.

## 2. Register the callback URI in Meta

In Meta for Developers, open the Threads Desk app:

**Use cases → Access the Threads API → Settings → Client OAuth Settings → Valid OAuth Redirect URIs**

Add this exact URI:

`https://thread-9cd.pages.dev/api/accounts/oauth/callback`

Save the setting. The same exact URI, including its path and slash choice, must be used in Cloudflare. Do not use the Graph API Explorer URL.

## 3. Add Cloudflare Pages production variables and secrets

Open Cloudflare Dashboard → Workers & Pages → `thread` → Settings → Variables and Secrets. Add these to the **Production** environment:

| Name | Type | Value |
|---|---|---|
| `THREADS_APP_ID` | Variable | The **Threads App ID** shown under Meta App Settings → Basic (not a Facebook App ID copied from another app). |
| `THREADS_REDIRECT_URI` | Variable | `https://thread-9cd.pages.dev/api/accounts/oauth/callback` |
| `THREADS_SCOPES` | Variable | `threads_basic` |
| `THREADS_APP_SECRET` | Secret | The Threads App Secret from Meta App Settings → Basic. |
| `THREADS_TOKEN_ENCRYPTION_KEY` | Secret | A fresh 32-byte random key encoded as Base64. Generate it locally with `openssl rand -base64 32`. |

Never paste the App Secret, encryption key, authorization code, or access token into chat, GitHub, source files, or browser JavaScript. The encryption key cannot be recovered if lost; losing it makes already-encrypted tokens unreadable, so keep a secure backup in your password manager.

After saving variables/secrets, trigger a new Pages deployment so the Functions receive them.

## 4. Initial scope

The initial configuration requests only `threads_basic`, which is sufficient to connect an account and read its profile. After Meta has the publishing permission configured and the app's access is eligible, change `THREADS_SCOPES` to `threads_basic,threads_content_publish` to request publishing authorization on a new/re-authorized connection.

## 5. OAuth routes

- `POST /api/accounts/oauth/start` — admin-authenticated; requires JSON `{ "client_id": 123 }`.
- `GET /api/accounts/oauth/callback` — validates a one-time, hashed state record, exchanges the authorization code, exchanges the short-lived token for a long-lived token, reads the Threads profile, encrypts the token with AES-GCM, and saves the account.

Long-lived Threads tokens are returned with an expiry (typically 60 days). This phase stores the expiry; automated refresh scheduling is a separate follow-up task.

## 6. First test

1. Sign in to Threads Desk.
2. Open **帳戶管理**.
3. Select an active client.
4. Click **連接 Threads 帳戶**.
5. Sign in to the intended Threads account and approve the requested permissions.
6. Confirm the account appears as connected.

Only accounts with an app role/tester invitation accepted can authorize while the Meta app is in development mode. Other customer accounts will require the appropriate Meta app review/access level before production onboarding.
