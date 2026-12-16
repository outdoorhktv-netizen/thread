# Threads Desk

AI-powered Threads content management platform.

## Phase 0 — Foundation
This repository starts with a Cloudflare Pages-compatible static dashboard and a lightweight Pages Function health endpoint.

### Deployment
- Framework preset: **None**
- Build command: leave empty
- Build output directory: **public**
- Root directory: **/**

### Health check
After deployment, visit `/api/health`.

This foundation deliberately does **not** bind to or modify the existing `threads-desk` D1 database. Database inspection and a backward-compatible migration plan will be completed before any database changes.

## Planned modules
1. Accounts and Meta OAuth
2. Brand workspaces
3. AI content studio
4. Drafts and approvals
5. Publishing calendar and scheduled publishing
6. Publishing logs and retry handling
7. Insights and reports
8. Plans, usage limits and billing

All publishing and account access will use Meta's official Threads API and approved permissions.
