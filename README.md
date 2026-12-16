# Threads Desk

Private, single-administrator platform for managing multiple clients' Threads accounts.

## Scope
Only the owner/administrator signs in. There is no public registration, customer login, employee login, subscription billing or multi-tenant SaaS.

The administrator can manage client profiles, connect authorized Threads accounts through Meta OAuth, create AI-assisted posts, schedule publishing, manage supported comments/replies and review basic analytics.

## Phase 0 — Foundation
Cloudflare Pages dashboard and Pages Function health endpoint.

### Cloudflare Pages
- Framework preset: **None**
- Build command: leave empty
- Build output directory: **public**
- Root directory: **/**

### Health check
After deployment, visit `/api/health`.

The application will use a new D1 database for this project. No existing database is required. Do not configure or delete unrelated D1 databases.

## Roadmap
1. Private administrator login and fresh D1 schema
2. Client management
3. Official Meta Threads account connection
4. OpenAI-powered content studio
5. Drafts, calendar and scheduled publishing
6. Supported comment/reply management
7. Per-client analytics

All Threads account access and publishing will use Meta's official API and the permissions approved for the app.
