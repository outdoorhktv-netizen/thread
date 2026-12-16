# Threads Desk — Phase 1 plan

## Product direction
- Markets: Hong Kong, Mainland China outbound users, and international users.
- Languages: Traditional Chinese, Simplified Chinese, and English.
- AI provider: OpenAI.
- Operating model: self-service SaaS and agency workspaces.
- Social publishing: official Meta Threads API only.

## Delivery sequence
1. Foundation: Pages dashboard, health endpoint, D1 binding and schema.
2. Identity and tenancy: users, workspaces, memberships, roles and brand profiles.
3. Threads account connection: Meta OAuth, token storage and connection status.
4. AI content studio: brand voice, multilingual drafts, revisions and approval.
5. Publishing: post creation, scheduled queue, worker execution, retries and audit log.
6. Inbox and analytics: supported comment/reply workflows and insights.
7. SaaS operations: plans, usage metering, agency client workspaces and billing integration.

## Safety and implementation rules
- Never expose OpenAI or Meta secrets in browser code.
- Do not store access tokens in plaintext; use encrypted-at-rest storage and rotateable encryption keys.
- Request only Meta permissions required by the approved Threads API use case.
- Do not run destructive migrations against an existing database.
- Validate every migration locally and against a disposable test database before production.
- Keep publishing idempotent and record every API attempt.
