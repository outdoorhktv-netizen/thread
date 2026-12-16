# Threads Desk — Simple single-admin plan

## Product definition
Threads Desk is a private internal tool. Only the owner/administrator can sign in. There is no public registration, customer login, employee login, SaaS subscription system, or multi-tenant billing.

The administrator uses the platform to manage multiple clients and each client's authorized Threads account(s).

## Core features
1. One administrator login; no public sign-up.
2. Client records: create, edit, archive and maintain brand details.
3. Threads account connections for each client using Meta's official OAuth flow.
4. AI post writing with client-specific brand voice and Traditional Chinese, Simplified Chinese and English.
5. Post drafts, editing, approval status and publishing calendar.
6. Scheduled publishing and publishing history with safe failure handling.
7. Comment inbox and AI reply suggestions; sending replies only where official API permissions support it.
8. Basic per-client post and engagement reports using metrics available from the official API.

## Delivery sequence
1. Foundation: Pages dashboard and health endpoint.
2. Private administrator authentication and fresh D1 schema.
3. Client management and client brand profiles.
4. Meta OAuth and secure Threads account/token management.
5. OpenAI content generation and draft management.
6. Scheduling, official publishing, logs and retry handling.
7. Supported comments/replies and basic analytics.

## Security and scope
- No customer-facing accounts or public registration.
- Keep Meta and OpenAI secrets server-side as Cloudflare secrets.
- Protect administrator sessions and use secure password hashing.
- Store OAuth tokens encrypted at rest; never return tokens to browser code.
- Request only Meta permissions approved for the app and needed for each feature.
- Verify API support and App Review requirements before promising publishing, replies or insights.
- Use non-destructive, versioned migrations. Never delete or reset production data without explicit approval.
