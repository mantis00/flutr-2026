# Flutr — Architecture Overview

## About

Flutr is a multi-tenant web application for butterfly houses to manage butterfly species, track shipments, monitor quality metrics, and provide public-facing educational experiences. Built as a Senior Design project with WCAG 2.1 AA compliance as a core requirement.

## Architecture

### Multi-Tenant Design

Flutr uses a shared database with institution-level data isolation:

- The `[institution]` dynamic route segment scopes all pages to a specific institution
- Every data table references an `institution_id` foreign key
- Authentication tokens carry `institutionId` for server-side filtering
- The `butterfly_species` table is global (shared reference data); `butterfly_species_institution` adds per-institution customization

### Route Groups

```
/login                              # Public login page
/admin/dashboard                    # Protected — platform dashboard (SUPERUSER)
/admin/institutions                 # Protected — platform institutions (SUPERUSER)
/[institution]/(tenant)/dashboard   # Protected — institution dashboard
/[institution]/(tenant)/inventory   # Protected — butterfly inventory
/[institution]/(tenant)/shipments   # Protected — shipment list
/[institution]/(tenant)/shipments/add # Protected — add shipment
/[institution]/(tenant)/butterflies # Protected — per-institution species overrides
/[institution]/(public)/            # Public — institution landing page
/[institution]/(public)/stats       # Public — institution statistics
/[institution]/(public)/[butterfly] # Public — species detail page
```

- `(tenant)` routes are protected by NextAuth middleware
- `(public)` routes are accessible without authentication
- `/admin/*` platform pages are protected by server-side checks in `src/app/(platform)/admin/layout.tsx` (not middleware matcher)
- Shared app navigation paths are centralized in `src/lib/routes.ts` (`ROUTES`) to avoid hardcoded URL drift.

### Authentication Flow

1. User submits email/password to `/login`
2. NextAuth credentials provider verifies via bcrypt
3. JWT token is issued with `role`, `institutionId` and `institutionSlug` claims, revalidated against the database every 60s; claims past the window that could not be re-read are denied by `requireUser`
4. Middleware intercepts `(tenant)` routes and checks session validity; role and tenant decisions on claims it cannot revalidate are deferred to the `(tenant)` layout and the services
5. Platform pages under `/admin/*` enforce authz in the platform admin layout and again in each page before its reads (`auth()` + `requireUser()` + `canCrossTenant()`)
6. Server components/API routes use `auth()` to access session data

### Database Layer

PostgreSQL 17 managed via Drizzle ORM:

- Schema defined in `src/lib/schema.ts`
- Client singleton in `src/lib/db.ts`
- Migrations in `drizzle/` directory
- Docker Compose for local development

### Component Architecture

- **Shadcn/UI**: 55 pre-installed primitives in `src/components/ui/`
- **Feature components**: Organized by domain (`admin/`, `auth/`, `public/`)
- **Forms**: React Hook Form with Zod validation
- **Charts**: Recharts for statistics dashboards
- **Maps**: react-simple-maps with world-atlas/world-countries powers the public geographic origin heat map
- **Theming**: next-themes for light/dark mode

## Data Model

### Core Entities

- **Institution** — A butterfly house organization (address, contact, branding, optional volunteer/donation links)
- **User** — An account scoped to an institution with a role
- **Butterfly Species** — Global scientific reference data. Photos come from the Wingspan microservice, matched on `scientific_name`.
- **Butterfly Species Institution** — Institution-specific species overrides (common name, lifespan)
- **Supplier** — Global butterfly vendor/supplier code used by shipments and imports
- **Shipment** — A butterfly shipment record with quality/damage tracking metrics. Each item's `good_emergence` is the authoritative aggregate for shipment Released summaries and per-item displays, Remaining/completion, and release capacity. `NULL` means the historical Released total is unknown, not zero; it intentionally reads as zero Remaining/complete.
- **Release Event** — A release workflow event linked to a shipment (`release_date`, `released_by`)
- **In Flight** — Event-level released quantities per shipment item, recorded per release event. `in_flight` is authoritative only for release-event history and per-event quantities. It may legitimately differ from aggregate `good_emergence`; event totals do not impose an additional shipment-inventory floor.
- **Release Event Losses** — Event-level loss attribution rows captured during create/edit release workflows

Shipment Force Edit permits strict numeric corrections to tracked `good_emergence` values. Historical
`NULL` (Unknown) remains read-only. Historical import/export maps blank Released cells to/from
`NULL` and numeric cells directly, including tracked zero. Persisted item updates and deletions
include the complete original accounting snapshot; the transaction locks the update/delete union
in ID order, compares every snapshot and checks release references before any write, and rejects
stale edits/deletions atomically. Items referenced by release quantities or release-associated
losses cannot be removed. On a conflict, the UI loads current values and requires the user to
review and save again rather than retrying silently.

### Key Relationships

```
Institution ─┬─ Users
              ├─ Butterfly Species Institution ── Butterfly Species (global)
              └─ Shipments ─┬─ Butterfly Species (global)
                            ├─ Supplier (global by code)
                            └─ Release Events ─┬─ In Flight
                                               └─ Release Event Losses
```

## API Routes

### Public (`/api/public/*`)

- `/api/public/institutions` — List public institutions (paginated; `page`/`limit` query params, default page 1 limit 50, max 100). Returns `institutions` array + `pagination` metadata.
- `/api/public/institutions/[slug]` — Public institution details.
- `/api/public/institutions/[slug]/gallery` — Public gallery data for an institution.
- `/api/public/institutions/[slug]/in-flight` — Current in-flight data for an institution.
- `/api/public/institutions/[slug]/species` — Species visible for an institution.
- `/api/public/institutions/[slug]/species/[scientific_name]` — Detailed species view for an institution.
- `/api/public/species` — Global species listing.

### Tenant & Platform

- `/api/auth/[...nextauth]` — NextAuth authentication.
- `/api/public/*` — Public, no-auth API surface (see `docs/api/README.md` for index).
- `/api/tenant/*` — Authenticated, tenant-scoped API surface.
- `/api/platform/*` — SUPERUSER-only API surface.
- Platform historical shipment endpoints (SUPERUSER only):
  - `GET /api/platform/institutions/[id]/shipments` — List shipment summary (id, supplier, dates, item count, total received) for an institution.
  - `DELETE /api/platform/institutions/[id]/shipments` — Bulk-delete shipments for an institution. Body: `{ mode: "all" | "year" | "range", year?, from?, to? }`. Returns `{ deleted: number }`.
  - `POST /api/platform/institutions/[id]/shipments/import/preview` — Validate a historical workbook against the strict 13-column contract (no writes); returns structured issues, existing-shipment notices, and the Arrival years found.
  - `POST /api/platform/institutions/[id]/shipments/import/commit` — Commit one Arrival year of a validated workbook (`{ raw_text, preview_hash, year, options }`) in one atomic transaction, re-validating the entire workbook fresh on every request. See "Historical import: year-by-year atomic commits" below.
  - `GET /api/platform/institutions/[id]/shipments/export?format=xlsx[&from=YYYY-MM-DD][&to=YYYY-MM-DD]` — Export institution shipment history as XLSX, optionally filtered by date range.
- Tenant historical shipment endpoints (requires `x-tenant-slug` header):
  - `GET /api/tenant/shipments/summary` — List shipment summary for the tenant institution.
  - `DELETE /api/tenant/shipments` — Tenant-scoped bulk-delete shipments (institution admin only). Body: `{ mode: "all" | "year" | "range", year?, from?, to? }`. Returns `{ deleted: number }`.
  - `POST /api/tenant/shipments/import/preview` — Tenant-scoped validate against the strict 13-column contract (no writes); force-blocks any unresolved species (tenants can never auto-create).
  - `POST /api/tenant/shipments/import/commit` — Tenant-scoped, year-scoped atomic commit; force-disables `allow_species_autocreate` server-side regardless of the request body.
  - `GET /api/tenant/shipments/export?format=xlsx[&from=YYYY-MM-DD][&to=YYYY-MM-DD]` — Tenant-scoped XLSX export, optionally filtered by date range.
- Tenant release endpoints (requires `x-tenant-slug` header):
  - `GET /api/tenant/releases` — Paginated release list with additive `totalReleased` and `totalLosses`.
  - `GET /api/tenant/releases/[releaseId]` — Release detail including `event`, `items` (in-flight), and `losses` (release_event_losses).
  - `POST /api/tenant/shipments/[id]/releases` — Create release; accepts `items` plus create-only `loss_updates` absolute shipment totals.
  - `PATCH /api/tenant/releases/[releaseId]` — Edit release; accepts event-level `items` and event-level `losses`.
  - `DELETE /api/tenant/releases/[releaseId]` — Delete release; rolls back in-flight and release-attributed loss quantities, with underflow protection.

### Historical import: year-by-year atomic commits

A validated historical workbook is committed one Arrival-date year at a time, each in its own
PostgreSQL transaction, in chronological order. The client never sends a pre-grouped structure: a
commit request always resends the complete original `raw_text` plus the target `year`, and the
server re-parses, re-groups, and re-validates the _entire_ workbook from scratch on every single
request — not only the requested year — before touching the database. This means a blocking issue
anywhere in the workbook (even in a year not being committed right now) makes every year
ineligible until it's fixed, on every retry, with no server-held validation state between
requests.

Each year's transaction is guarded by a PostgreSQL transaction-scoped advisory lock
(`pg_try_advisory_xact_lock`, keyed by institution id), fails fast (no blocking/waiting) if another
commit is already running for the same institution, and releases automatically on commit or
rollback. A failure anywhere inside one year's transaction rolls back everything that year would
have written — shipments, items, auto-created suppliers/species, and institution-species links —
while every already-committed earlier year remains untouched. Already-existing shipments are
skipped by default (not an error), so retrying a year (after a fix, or simply because the previous
attempt was interrupted) is always safe without any client-side resume token. See
`docs/api/README.md`'s "Historical shipment import/export contract" for the full request/response
shapes and `sessions/2026-10-29/` for the implementation history (gitignored, local-only).

### Backend Architecture

Authenticated API routes follow a three-layer pattern:

```
Route → Service → Query
```

- **Routes** (`src/app/api/tenant/*`) — validation and HTTP responses only; no auth or business logic
- **Services** (`src/lib/services/`) — auth, permission checks, and tenant resolution
- **Queries** (`src/lib/queries/`) — raw database access; no auth logic

Example flow for `GET /api/tenant/users`:

```
Route  →  getTenantUsers({ slug })  →  listUsersForTenant(tenantId, user)
```

Services throw `new Error("UNAUTHORIZED")` or `new Error("FORBIDDEN")` which routes map to 401/403 responses. Tenant errors (`resolveTenantBySlug`, `tenantCondition`) propagate and are handled by `handleTenantError`.

### Tenant Scoping

- **ADMIN / EMPLOYEE**: automatically scoped to their own institution via `x-tenant-slug` header; cross-tenant access is rejected
- **SUPERUSER**: can target any institution by providing its slug via `x-tenant-slug`; `resolveTenantBySlug` enforces that non-SUPERUSERs can only access their own institution's slug

### User Tenant Enforcement

All user-level operations are tenant-scoped at the query layer.

Routes MUST NOT:

- fetch users globally
- apply tenant filtering after fetch

Instead:

- queries enforce `institution_id` via `tenantCondition`

Security guarantee:

- users outside the tenant are indistinguishable from non-existent users (404)

### Tenant Users API Contract

All tenant routes require the `x-tenant-slug` header. Missing the header returns `400 INVALID_REQUEST`.

#### `GET /api/tenant/users`

```json
{ "users": [...] }
```

#### `GET /api/tenant/users/:id`

```json
{ "user": {...} }
```

#### `POST /api/tenant/users`

```json
{ "user": {...} }
```

#### `PATCH /api/tenant/users/:id`

```json
{ "user": {...} }
```

#### `DELETE /api/tenant/users/:id`

```json
{ "deleted": true }
```

## Infrastructure

### Local Development

Docker Compose runs PostgreSQL and Drizzle Studio. The Next.js dev server runs locally for fast hot reload with Turbopack.

```bash
docker compose up -d       # Start PostgreSQL + Drizzle Studio
pnpm db:push               # Sync schema (first run)
pnpm dev                   # Start Next.js dev server
```

| Service  | Port | Description        |
| -------- | ---- | ------------------ |
| `db`     | 5432 | PostgreSQL 17      |
| `studio` | 4983 | Drizzle Studio GUI |

Each Docker service can be restarted independently with `docker compose restart <service>`.

### Environment Variables

| Variable       | Description                                                         |
| -------------- | ------------------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string                                        |
| `AUTH_SECRET`  | NextAuth encryption secret (`NEXTAUTH_SECRET` accepted as fallback) |
| `AUTH_URL`     | Application base URL                                                |
