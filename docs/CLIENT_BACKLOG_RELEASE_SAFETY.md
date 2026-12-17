# Client Pause & Backlog Release Safety

## Behavior
- Pausing a client changes only its status. Existing scheduled posts remain in D1 and are held because the scheduler only processes active clients.
- Resuming a paused client checks for scheduled posts already due at the time of reactivation.
- If overdue posts exist, `clients.backlog_hold_before` is set. The scheduler continues to process future-dated posts, but skips posts scheduled at or before that cutoff.
- The admin must explicitly release the backlog through the authenticated lifecycle endpoint before held posts become eligible again.
- Archiving is blocked while any scheduled posts remain.
- The existing client edit API also applies the resume hold and archive guard, so changing status through the legacy edit form cannot silently bypass the protection.

## Operations page
Open `/client-operations.html` to see each client's scheduled and overdue counts, pause/resume, release held backlog, or archive. All actions require an explicit confirmation.

## Data and deployment
Migration `0007_client_backlog_hold.sql` adds one nullable timestamp column and an index. It does not change or delete existing client or post rows. Apply the migration to the existing `thread-db` D1 database before deploying the Pages and Scheduler changes.

The Scheduler query uses `datetime()` for both scheduled time and hold cutoff, so ISO timestamps and D1 datetime values compare consistently. Publishing cadence, token encryption, OAuth, post content, and insight snapshots are unchanged.
