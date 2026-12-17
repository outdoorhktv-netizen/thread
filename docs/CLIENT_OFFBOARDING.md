# Client Offboarding 1.0

## Purpose
Provide an explicit, staged end-of-service workflow for a client. This is intentionally not a destructive one-click delete.

## Workflow
1. Pause the client. This prevents the scheduler's active-client query from selecting new due posts.
2. Resolve any post already in `publishing`. The workflow blocks cancellation while a post is publishing or awaiting manual outcome verification.
3. Explicitly cancel remaining scheduled posts. They are returned to drafts (text retained; schedule/container/error fields cleared), not deleted.
4. Disconnect all client Threads accounts. Encrypted local access tokens and current connection identity/scopes are cleared; account rows remain for historical relations.
5. Archive the client. Completion is blocked while scheduled posts, publishing posts, or connected accounts remain.

## Meta authorization
Clearing a token in Threads Desk is local credential removal. It does not claim to revoke the app authorization at Meta. The client should also remove Threads Desk from their Meta/Threads app and website permissions. Provide the client with instructions to do so.

## Data retention
No client, brand, post, publish log, snapshot, or account row is deleted. Drafts and published history remain. Scheduled posts are converted to drafts only after explicit admin confirmation.

## Deployment
No D1 migration. Pages Function route:
`/api/clients/:id/offboarding`
UI:
`/client-offboarding.html`
