### Goals

- Strict multi-tenant safety (no cross-tenant leaks)
- Centralized authz + tenant enforcement helpers
- Zod `.strict()` validation + sanitization in validation layer only
- Consistent error envelope + status code semantics
- Jest tests written alongside routes

### Route groups

- **Public**: `src/app/api/public/*` (no auth)
- **Tenant**: `src/app/api/tenant/*` (auth required, tenant-scoped)
- **Platform**: `src/app/api/platform/*` (SUPERUSER only)
- **Auth**: `src/app/api/auth/[...nextauth]`

### Error envelope (all routes)

All errors use:

```jsonc
{
  "error": {
    "code": "INVALID_REQUEST | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | CONFLICT | INTERNAL_ERROR",
    "message": "Human readable message",
    "details": [{ "path": "field.path", "message": "Validation message" }],
  },
}
```

- `details` is only present for validation errors.

### Status code rules (protected routes)

- `401` unauthenticated
- `403` permission violation OR wrong-tenant slug (slug exists but belongs to a different institution)
- `404` resource does not exist
- `400` invalid input
- `409` conflict (unique constraint / semantic conflict)
- `500` internal error

### Tenant Context Model

All tenant routes use `x-tenant-slug` for tenant context:

- All tenant routes require the `x-tenant-slug` request header.
- Missing header returns `400 INVALID_REQUEST`.
- SUPERUSER may supply any valid slug.
- Non-SUPERUSER may only supply their own institution's slug — any other slug returns `403 FORBIDDEN`.

#### SUPERUSER tenant access

- SUPERUSER does **not** use `institutionId` in tenant routes — there is no mechanism to do so.
- All cross-tenant access is performed via the `x-tenant-slug` header, identical to any other user.
- `resolveTenantBySlug` skips the institution match check for SUPERUSER and resolves any valid slug.

### Slug vs ID Rule

- **Slug** (`x-tenant-slug` header) — used exclusively for tenant context in tenant routes.
- **ID** (URL path segment) — used exclusively to target a specific platform resource in platform routes.
- No tenant route accepts `institutionId` in a body or query parameter.

### Authorization & tenant rules

- API routes must never do raw role checks (no `user.role === ...`).
- All authz must go through `src/lib/authz.ts` `canX(...)` helpers.
- All tenant enforcement must go through `src/lib/tenant.ts`:
  - `resolveTenantBySlug(user, slug)` — reads tenant from the `x-tenant-slug` request header; non-SUPERUSER may only access their own institution's slug.
  - `tenantCondition(...)` — query layer only; must not be relied on for access control at the route level.

### Validation rules

- All input must be validated using Zod schemas with `.strict()`.
- All user-provided text must be sanitized using `sanitizeText` in the validation layer only.
- Params/query schemas live in `src/lib/validation/*` alongside body schemas.
- `institutionId` must not appear in any body or query schema for tenant routes.

### Tests

- Tests live in `src/__test__/api/**` and mirror the route tree.
- Each route test must include:
  - happy path (2xx)
  - invalid input (400)
  - not found (404)
  - internal error (500)
- Protected routes also require:
  - unauthenticated (401)
  - forbidden (403)
  - missing `x-tenant-slug` header (400) — one per HTTP method, for all tenant routes
  - wrong-tenant access (slug mismatch) returns 403

### Endpoint index

#### Public routes

- `GET /api/public/institutions` — list institutions
- `GET /api/public/institutions/[slug]` — institution details
- `GET /api/public/institutions/[slug]/gallery` — public gallery
- `GET /api/public/institutions/[slug]/in-flight` — in-flight for institution (lifespan-filtered currently alive)
- `GET /api/public/institutions/[slug]/species` — species visible for institution
- `GET /api/public/institutions/[slug]/species/[scientific_name]` — species detail within institution
- `GET /api/public/species` — global species list

#### Tenant routes (all require `x-tenant-slug` header)

- `GET/POST /api/tenant/shipments` — list paginated shipments & create shipments
- `GET/PATCH/DELETE /api/tenant/shipments/[id]` — shipment detail, update, delete
- `GET /api/tenant/species` — list global species alongside this institution's overrides
  (`linkId` is null when the institution does not carry the species)
- `PATCH /api/tenant/species/[id]` — upsert tenant override fields for a species
- `GET /api/tenant/releases` — list paginated release events for the institution
- `POST /api/tenant/shipments/[id]/releases` — create release event with multiple shipment items
- `POST /api/tenant/releases/[releaseId]/in-flight` — add one in-flight row to an existing release event
- `PATCH/DELETE /api/tenant/in-flight/[id]` — update or remove an in-flight row
- `GET/PATCH/DELETE /api/tenant/releases/[releaseId]` — release detail, quantity updates, and delete
- `GET /api/tenant/suppliers` — list global suppliers available to tenant shipment forms
- `GET/POST /api/tenant/users` — list and create users for a tenant
- `GET/PATCH/DELETE /api/tenant/users/[id]` — user detail, update, delete
- `GET/PATCH /api/tenant/institution` — tenant institution profile
- `GET /api/tenant/shipments/[id]/releases` — list release events for a shipment
- `GET/POST /api/tenant/news` — list and create institution news entries
- `PATCH/DELETE /api/tenant/news/[id]` — update or delete a news entry
- `POST /api/tenant/shipments/import/preview` — validate a historical workbook, no writes
- `POST /api/tenant/shipments/import/commit` — commit one Arrival year of a validated workbook
- `GET /api/tenant/shipments/export` — export the institution's shipment data as `.xlsx`

#### Platform routes

- `GET/POST /api/platform/institutions` — list & create institutions
- `GET/PATCH/DELETE /api/platform/institutions/[id]` — institution detail, update, delete
- `GET/POST /api/platform/species` — list and create global species
- `GET/PATCH/DELETE /api/platform/species/[id]` — species detail, update, delete
- `GET/POST /api/platform/suppliers` — list & create global suppliers
- `GET/PATCH/DELETE /api/platform/suppliers/[id]` — global supplier detail, update, delete
- `POST /api/platform/institutions/[id]/shipments/import/preview` — validate a historical workbook for any institution, no writes
- `POST /api/platform/institutions/[id]/shipments/import/commit` — commit one Arrival year of a validated workbook for any institution
- `GET /api/platform/institutions/[id]/shipments/export` — export any institution's shipment data as `.xlsx`

### Platform species create/update contract

`POST /api/platform/species` accepts a full species payload.

`PATCH /api/platform/species/[id]` accepts any subset of the same fields, but at least one field is required.

`fun_facts` shape:

```json
[
  {
    "title": "Fun Fact",
    "fact": "Adults can glide for long distances."
  },
  {
    "title": "Fun Fact",
    "fact": "Larvae prefer citrus host plants."
  }
]
```

Example request body:

```json
{
  "scientific_name": "Papilio glaucus",
  "common_name": "Eastern Tiger Swallowtail",
  "family": "Papilionidae",
  "sub_family": "Papilioninae",
  "lifespan_days": 14,
  "range": ["North America"],
  "description": "A striking yellow butterfly species",
  "host_plant": "Willow",
  "habitat": "Woodlands",
  "fun_facts": [
    { "title": "Fun Fact", "fact": "Adults can glide for long distances." },
    { "title": "Fun Fact", "fact": "Larvae prefer citrus host plants." }
  ]
}
```

Notes:

- Species imagery is owned by the Wingspan microservice and cannot be set through this API. Image URLs are no longer accepted in `POST` / `PATCH` bodies — both schemas are `.strict()`, so sending one returns `400`.
- `fun_facts` is optional.
- When provided, `fun_facts` must be a non-empty array of `{ title, fact }` objects.
- `PATCH` replaces the full `fun_facts` array; it does not append a single fact item.
- The legacy string format for `fun_facts` is no longer accepted.

### Public institutions list contract

`GET /api/public/institutions` supports optional pagination via query params:

- `page` (number, default `1`)
- `limit` (number, default `50`, max `100`)

Response shape:

```json
{
  "institutions": [
    {
      "id": 1,
      "slug": "butterfly-house",
      "name": "Butterfly House",
      "city": "Springfield",
      "state_province": "IL",
      "country": "US",
      "website_url": null,
      "facility_image_url": "https://example.com/img.jpg",
      "logo_url": null,
      "stats_active": true
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 1,
    "totalPages": 1
  }
}
```

- Results are ordered alphabetically by institution name.
- Only institutions with `stats_active = true` are returned.
- Returns `400 INVALID_REQUEST` for non-numeric, zero, negative, or above-max `page`/`limit` values.

### Public species detail contract

`GET /api/public/institutions/[slug]/species/[scientific_name]` response shape:

```json
{
  "species": {
    "speciesId": 10,
    "scientific_name": "Papilio glaucus",
    "common_name": "Eastern Tiger Swallowtail",
    "common_name_override": null,
    "lifespan_days": 14,
    "lifespan_override": null,
    "description": "A striking yellow butterfly species",
    "host_plant": "Willow",
    "habitat": "Woodlands",
    "fun_facts": [
      { "title": "Fun Fact", "fact": "Adults can glide for long distances." },
      { "title": "Fun Fact", "fact": "Larvae prefer citrus host plants." }
    ],
    "images": [
      {
        "id": 276,
        "label": "Wings open, female",
        "thumb": "https://sfo3.digitaloceanspaces.com/wingspan/..._xsmall.jpg",
        "card": "https://sfo3.digitaloceanspaces.com/wingspan/..._small.jpg",
        "full": "https://sfo3.digitaloceanspaces.com/wingspan/..._large.jpg"
      }
    ]
  }
}
```

### Tenant shipments list contract

`GET /api/tenant/shipments` supports pagination with query params:

- `page` (number, default `1`)
- `limit` (number, default `50`)

Response shape:

```json
{
  "shipments": [
    {
      "id": 1,
      "supplierCode": "SUP-1",
      "shipmentDate": "2026-01-10",
      "arrivalDate": "2026-01-11",
      "createdAt": "2026-01-12T00:00:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 1,
    "totalPages": 1
  }
}
```

### Tenant shipment detail contract

`GET /api/tenant/shipments/[id]` response shape:

```json
{
  "shipment": {
    "id": 1,
    "supplierCode": "SUP-1",
    "shipmentDate": "2026-01-10",
    "arrivalDate": "2026-01-11",
    "createdAt": "2026-01-12T00:00:00.000Z"
  },
  "items": []
}
```

Each item includes both `goodEmergence` and `inFlightQuantity`.
`goodEmergence` is the authoritative aggregate for shipment Released summaries,
per-item Released displays, Remaining/completion, and release capacity.
`inFlightQuantity` is the event-backed sum used for release history and per-event
quantities. The values may legitimately differ; neither is recomputed from the
other, and event totals do not impose a second shipment-accounting floor.

Each item also includes `hasReleaseReference` (boolean): `true` when any
`in_flight` row or any `release_event_losses` row for this institution
references the item. The shipment editor uses it to block and explain Remove
before Save (loss-only references included). It is display-only; the PATCH
deletion precheck and database foreign keys remain authoritative.

Shipment list and detail `remaining`/`isCompleted` are computed from
`goodEmergence`, not `in_flight`: `remaining = number_received - losses -
good_emergence`, clamped at 0. A `null` `goodEmergence` means Released is unknown,
not zero; it displays as Unknown and forces that item's Remaining to 0/complete.
If any shipment item is unknown, the shipment-level Released summary is also
Unknown. Shipment Force Edit may submit a numeric `good_emergence` correction for
a tracked row only. Every persisted `update_items` row, whether or not it changes
Released, must include a complete original `expected_item` snapshot:

```json
{
  "id": 17,
  "number_received": 25,
  "emerged_in_transit": 1,
  "damaged_in_transit": 2,
  "diseased_in_transit": 0,
  "parasite": 0,
  "non_emergence": 1,
  "poor_emergence": 1,
  "good_emergence": 18,
  "expected_item": {
    "number_received": 24,
    "emerged_in_transit": 1,
    "damaged_in_transit": 2,
    "diseased_in_transit": 0,
    "parasite": 0,
    "non_emergence": 1,
    "poor_emergence": 1,
    "good_emergence": 17
  }
}
```

Persisted deletions use the same snapshot contract rather than an ID-only request:

```json
{
  "delete_items": [
    {
      "id": 17,
      "expected_item": {
        "number_received": 24,
        "emerged_in_transit": 1,
        "damaged_in_transit": 2,
        "diseased_in_transit": 0,
        "parasite": 0,
        "non_emergence": 1,
        "poor_emergence": 1,
        "good_emergence": 17
      }
    }
  ]
}
```

Legacy ID-only deletions are invalid. Update and deletion IDs must be unique, and
the same ID cannot appear in both collections. The transaction locks the unique
update/delete union in ID order and NULL-safely compares all eight expected
accounting values before any header or item write. Any mismatch — including an
item that is no longer in this shipment (deleted since load, or an ID from another
shipment or institution) — returns `409 CONFLICT` with one identical message
("Shipment items changed or were removed after this shipment was loaded"), so the
response never reveals where an ID lives; the whole transaction writes nothing. A
missing or other-tenant **shipment** still returns `404 NOT_FOUND`
("Shipment not found"). Omitting `good_emergence`
from an update preserves the locked aggregate after its snapshot matches. A new
manual Released value must be numeric, and a historical Unknown row cannot
transition to numeric through this endpoint. Deletion is rejected with an
actionable `409 CONFLICT` if either `in_flight` or `release_event_losses` references
the item; database foreign keys remain the final safeguard. The client handles a
409 by refetching current values, resetting stale drafts, and requiring a new
explicit save; it never automatically retries the mutation.

Conflict-recovery copy for the shipment and release editors is built client-side
by `@/components/tenant/shipments/conflict-recovery-message` from the shared,
client-safe text in `@/lib/conflict-messages` (which the routes and release
queries also use). Messages say what changed, which action did not happen (save
or delete), and that the latest values are shown — never "reload", because the
editor has already reloaded. If the recovery reload fails, the page keeps the
context and offers "Retry loading current values"; if it returns `404` (the
shipment or release no longer exists), the page ends in a "no longer exists"
state with no retry. A `404` from the mutation itself takes the same reload path.

### DELETE /api/tenant/shipments/[id]

Requires `DELETE_SHIPMENT` (ADMIN or SUPERUSER); EMPLOYEE receives `403 FORBIDDEN`.

Returns `200 OK` with `{ "deleted": true }` after deleting `in_flight`, `release_event_losses`, `release_events`, `shipment_items`, then the shipment in one transaction. Every destructive statement is scoped by `institution_id`; shared records are preserved.

Returns `404 NOT_FOUND` if the shipment does not exist in the resolved institution. ADMIN can only resolve their own institution; SUPERUSER can resolve any valid tenant slug.

Release mutation note: current operational `shipment_items.good_emergence` values
are numeric and new rows default to `0`. The nullable column reserves `NULL` for
historical rows whose Released total was not tracked. `NULL` is distinct from
tracked `0`, and release-quantity mutations reject a row if its `good_emergence`
is `NULL`. The historical import/export endpoints below (`/shipments/import/*`,
`/shipments/export`) implement this NULL-vs-zero mapping explicitly: a blank
`Released` cell imports as `NULL`; a numeric cell (including `0`) imports as that
exact tracked value; export reverses the mapping exactly (`NULL` → blank cell,
`0`/positive → the literal number). See "Historical shipment import/export
contract" below for the full behavior.

Capacity validation note: new release capacity is computed only from the target
row's `good_emergence`, never by summing `in_flight`. Existing release edits and
deletes apply their signed event delta to the current aggregate and clamp the
result to `0..(number_received - all six losses)`. A clamp requires an exact,
stale-safe confirmation bound to the current aggregate, Received, every loss,
the previous/requested event quantities, maximum, and result. Event quantities
themselves are not clamped and may intentionally diverge from the aggregate.
`NULL` rows still reject release-quantity changes, while loss-only corrections
remain supported. Release edit/delete clients use the same controlled 409 recovery:
pending confirmation state is closed, authoritative release and shipment snapshots
are refetched, drafts are reset, and a persistent explanation tells the user to
review before saving again.

### Historical shipment import/export contract

Routes: `POST /api/tenant/shipments/import/{preview,commit}` (institution resolved from
`x-tenant-slug`) and `POST /api/platform/institutions/[id]/shipments/import/{preview,commit}`
(any institution, SUPERUSER only). Export: `GET /api/tenant/shipments/export` and
`GET /api/platform/institutions/[id]/shipments/export`.

**Canonical 13-column contract** (`CANONICAL_SHIPMENT_IMPORT_HEADERS`, single source of truth for
header validation, export, and the blank template): `Species`, `Common name`, `No. rec`,
`Supplier`, `Ship date`, `Arrival date`, `Emerg. in transit`, `Damag in transit`, `No. disea`,
`No. parasit`, `No emerg`, `Poor emerg`, `Released`. Header matching is exact (case/whitespace-
insensitive only, no fuzzy/alias matching) against this exact set — missing, duplicated, or
unrecognized headers all block the entire workbook, collected and reported together. Every
quantity column (`No. rec`, the six loss columns, `Released`) is validated against PostgreSQL's
`integer` column maximum (`POSTGRES_INTEGER_MAX`, `2,147,483,647`) — both per source row and again
on the post-grouping aggregate, since summing several individually in-bounds rows for the same
shipment+species key can still overflow.

**`Released` / `good_emergence` mapping**: a blank `Released` cell imports as SQL `NULL`
(historically unknown); a numeric cell (including `0`) imports as that exact tracked value — never
coalesced (`??`) with a missing/omitted value, which would silently turn "unknown" into "known
zero." Export reverses this exactly: `NULL` → blank cell, any numeric value (including `0`) → the
literal number.

**Validation (`POST .../import/preview`)**: request `{ raw_text, source, allow_species_autocreate?
}`; no database writes. `allow_species_autocreate` is optional and omitting it defaults to
`false` — the same conservative default commit itself applies when its own `options.
allow_species_autocreate` is omitted, so a preview and a commit that both omit it always agree on
whether an unresolved species blocks. Validates the complete workbook — every row, every
duplicate-species group, every quantity bound — and returns structured `issues` (each
`{ rowNumber, rowNumbers?, field, value, message }`), the derived flat `row_errors` strings,
non-blocking `existing_shipments` (shipments already on record, which commit will skip by default)
and `unknown_suppliers` notices, the sorted distinct Arrival `years` found, and a `preview_hash`
(SHA-256 over `raw_text` + institution id). An unresolved species that cannot legally be
auto-created is a **blocking** issue; a tenant request always treats it as blocking regardless of
the submitted option (tenants can never legally auto-create a species, enforced server-side even
if a tenant request body sends `allow_species_autocreate: true`), while a platform/SUPERUSER
request's unresolved species blocks when `allow_species_autocreate` is `false` (or omitted) and is
only an informational notice (`unknown_species`) when it is `true`. Commit independently
re-derives and re-validates this same decision from its own request's `options.
allow_species_autocreate` — never from anything a prior preview call concluded — so a preview
result only predicts what an _immediately following_ commit with the same option value will do,
not what commit will do if that value, the raw text, or the catalog changes in between.

**Commit (`POST .../import/commit`)**: request `{ raw_text, preview_hash, year, options? }` —
`options: { allow_species_autocreate?, allow_duplicate_headers? }`. There is no `shipments` field;
the server never receives or trusts a pre-grouped structure from the client — it re-derives and
re-validates the _entire_ workbook from `raw_text` fresh on every single request (not only the
requested year), rejecting the whole request if any blocking issue exists anywhere in the
workbook. Tenant commits force `allow_species_autocreate: false` server-side regardless of what the
request body asks for. One commit request covers exactly one Arrival-date year, inside one
PostgreSQL transaction guarded by a per-institution `pg_try_advisory_xact_lock` (fails fast with
`409 CONFLICT` if another commit is already running for the same institution; never blocks/waits).
A failure anywhere in that transaction rolls back everything the request would have written for
that year — there is no partial-success result. Response: `{ year, created, skipped, warnings }`.
Already-existing shipments are skipped by default (not an error); `allow_duplicate_headers: true`
creates them again anyway. Retrying a year (after fixing a failure, or simply re-running) is always
safe: re-submit the same `raw_text`/`preview_hash`/`year` and already-committed shipments are
detected and skipped automatically — there is no client-side resume token of any kind.

Committing a full multi-year historical workbook means one request per Arrival year, in ascending
order, each awaiting the previous response before starting the next (the client hook,
`useShipmentImport`, does this automatically) — this does not run as a background job; closing or
refreshing the page simply stops the sequence where it is, and already-committed years remain
committed regardless.

**Error responses specific to this contract**: `400 INVALID_REQUEST` with `error.details` naming
each blocking issue's `path`/`message` (validation failure), `400 INVALID_REQUEST` for a
`preview_hash` mismatch or a `year` absent from the validated workbook, `409 CONFLICT` for a commit
already running for the institution.

**Export**: always writes the same 13 canonical headers in the documented order, with `Released`
as the 13th column, mapped directly from `shipment_items.good_emergence` (not recomputed from
`remaining`/release events). Optional `from`/`to` query params filter by `shipment_date`. A real
export's header row is guaranteed to pass this same strict validator unchanged — confirmed by a
real commit → export → re-validate → re-import round trip against `flutr_import_test` (Phase 6).

### Tenant releases list contract

`GET /api/tenant/releases` supports pagination with query params (mirrors the
shipments list shape):

- `page` (number, default `1`)
- `limit` (number, default `50`, max `200`)

Response shape:

```json
{
  "releases": [
    {
      "id": 9,
      "shipmentId": 55,
      "supplierCode": "SUP-1",
      "shipmentDate": "2026-03-01T00:00:00.000Z",
      "releaseDate": "2026-03-13T00:00:00.000Z",
      "releasedBy": "Alice",
      "totalReleased": 25,
      "totalLosses": 4
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 50,
    "total": 1,
    "totalPages": 1
  }
}
```

Returns `400 INVALID_REQUEST` for non-numeric `page` / `limit` values or
`limit` > 200.

`totalReleased` in this release-event list is the event-backed `in_flight` total for
that release. It is intentionally independent of the shipment's aggregate
`good_emergence` Released value.

### Tenant release detail contract

`GET /api/tenant/releases/[releaseId]`, `PATCH /api/tenant/releases/[releaseId]`, and
`DELETE /api/tenant/releases/[releaseId]` all require the `x-tenant-slug` header.

`PATCH /api/tenant/releases/[releaseId]` body shape:

```json
{
  "items": [
    {
      "shipment_item_id": 101,
      "quantity": 8
    }
  ],
  "losses": [
    {
      "shipment_item_id": 101,
      "damaged_in_transit": 0,
      "diseased_in_transit": 0,
      "parasite": 0,
      "non_emergence": 0,
      "poor_emergence": 2
    }
  ],
  "expected_items": [{ "shipment_item_id": 101, "quantity": 8 }],
  "expected_losses": [],
  "clamp_confirmations": []
}
```

- `items` and `losses` are event-level final values for the target release event.
- `items` quantities are nonnegative integers (0 allowed on edit).
- `losses` quantities are nonnegative integers (0 allowed on edit).
- A patch that results in all in-flight and all losses being 0 is rejected (`400 INVALID_REQUEST`).
- If `losses` is omitted, existing `release_event_losses` rows are preserved (non-destructive compatibility behavior).
- Returns `409 CONFLICT` if a touched item's `good_emergence` is `NULL`.
- `expected_items` and `expected_losses` must exactly match the locked event state;
  stale or incomplete snapshots return `409 CONFLICT`.
- `clamp_confirmations` is empty when no clamp is needed. When a clamp is needed,
  omitting, adding, or changing any confirmation value returns `409 CONFLICT`.

`GET /api/tenant/releases/[releaseId]` response shape:

```json
{
  "event": {
    "id": 500,
    "shipmentId": 55,
    "releaseDate": "2026-03-13T12:00:00.000Z",
    "releasedBy": "Release Admin"
  },
  "items": [
    {
      "id": 1,
      "shipmentItemId": 101,
      "quantity": 8
    }
  ],
  "losses": [
    {
      "id": 11,
      "shipmentItemId": 101,
      "damagedInTransit": 0,
      "diseasedInTransit": 0,
      "parasite": 0,
      "nonEmergence": 0,
      "poorEmergence": 2
    }
  ]
}
```

`DELETE /api/tenant/releases/[releaseId]` accepts the same `expected_items`,
`expected_losses`, and `clamp_confirmations` object (without `items`/`losses`):

- Returns `200 OK` with `{ "deleted": true }` on success.
- Returns `409 CONFLICT` when delete rollback would reduce shipment loss totals below 0.
- Returns `409 CONFLICT` when a rolled-back item's `good_emergence` is `NULL`.
- Applies the same confirmed aggregate clamp rule as edit.

### Tenant institution PATCH contract

`PATCH /api/tenant/institution` accepts any subset of the following fields:

- `name`, `street_address`, `extended_address`, `city`, `state_province`, `postal_code`, `country` — address fields
- `phone_number`, `email_address`, `website_url`, `volunteer_url`, `donation_url`, `facility_image_url`, `logo_url` — contact/media
- `description` — text (max 2000 chars)
- `time_zone` — text (max 100 chars)
- `theme_colors` — array of strings
- `social_links` — record of string key/value pairs
- `stats_active` — boolean

### Tenant news contract

`GET /api/tenant/news` — lists news for the institution identified by `x-tenant-slug`.

`POST /api/tenant/news` body shape:

```json
{
  "title": "Butterfly Season Opens",
  "content": "Come visit us this spring!",
  "image_url": "https://example.com/img.jpg",
  "is_active": true
}
```

- `title` and `content` are required. `image_url` and `is_active` are optional.

`PATCH /api/tenant/news/[id]` body shape: any subset of `title`, `content`, `image_url`,
`is_active`, `show_on_homepage`. Only active entries may be selected for the homepage; selecting
one clears the previous selection for that institution. Hiding or deleting the selected entry
clears the override, so the newest active entry is shown instead.

Response shape for list:

```json
{
  "news": [
    {
      "id": 1,
      "institution_id": 1,
      "title": "...",
      "content": "...",
      "image_url": null,
      "is_active": true,
      "show_on_homepage": false,
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

Response shape for create/update:

```json
{
  "news": {
    "id": 1,
    "institution_id": 1,
    "title": "...",
    "content": "...",
    "image_url": null,
    "is_active": true,
    "show_on_homepage": false,
    "created_at": "...",
    "updated_at": "..."
  }
}
```

### Tenant enforcement — tenant context reference

All tenant routes use the `x-tenant-slug` header for tenant context. Missing header returns `400 INVALID_REQUEST`. SUPERUSER may use any slug; non-SUPERUSER attempting a mismatched slug receives `403 FORBIDDEN`.

| Route                                    | Method(s)          | Tenant source          |
| ---------------------------------------- | ------------------ | ---------------------- |
| `/tenant/users`                          | GET, POST          | `x-tenant-slug` header |
| `/tenant/users/[id]`                     | GET, PATCH, DELETE | `x-tenant-slug` header |
| `/tenant/institution`                    | GET, PATCH         | `x-tenant-slug` header |
| `/tenant/suppliers`                      | GET                | `x-tenant-slug` header |
| `/tenant/species`                        | GET                | `x-tenant-slug` header |
| `/tenant/species/[id]`                   | PATCH              | `x-tenant-slug` header |
| `/tenant/news`                           | GET, POST          | `x-tenant-slug` header |
| `/tenant/news/[id]`                      | PATCH, DELETE      | `x-tenant-slug` header |
| `/tenant/shipments`                      | GET, POST          | `x-tenant-slug` header |
| `/tenant/shipments/[id]`                 | GET, PATCH, DELETE | `x-tenant-slug` header |
| `/tenant/shipments/[id]/releases`        | GET, POST          | `x-tenant-slug` header |
| `/tenant/releases`                       | GET                | `x-tenant-slug` header |
| `/tenant/releases/[releaseId]`           | GET, PATCH, DELETE | `x-tenant-slug` header |
| `/tenant/releases/[releaseId]/in-flight` | POST               | `x-tenant-slug` header |
| `/tenant/in-flight/[id]`                 | PATCH, DELETE      | `x-tenant-slug` header |

### Tenant suppliers contract

Tenant supplier reads return the global supplier list. The `x-tenant-slug` header is still required
for authentication, authorization, and tenant-route consistency, but suppliers are not owned by that
institution.

Response shape:

```json
{
  "suppliers": [
    { "id": 1, "name": "Butterfly Farm", "code": "BF-1", "country": "CR", "isActive": true }
  ]
}
```

### Tenant species list contract

Response shape:

```json
{
  "species": [
    {
      "id": 10,
      "scientificName": "Papilio glaucus",
      "linkId": null,
      "commonName": "Eastern Tiger Swallowtail",
      "commonNameOverride": null,
      "lifespanDays": 14,
      "lifespanOverride": null
    }
  ]
}
```

### Tenant species override PATCH contract

`PATCH /api/tenant/species/[id]` body shape:

```json
{
  "common_name_override": "Tiger Swallowtail",
  "lifespan_override": 18
}
```

- At least one of `common_name_override` or `lifespan_override` must be present.
- Either field can be set to `null` to clear the override. An empty or whitespace-only
  `common_name_override` is normalized to `null`, so a blank name is never stored.
- An omitted field is left untouched; only the fields present in the body are written.
- Requires the `CHANGE_BUTTERFLY` permission — held by EMPLOYEE, ADMIN and SUPERUSER.
- Saving an override for a species the institution has not received creates the link row,
  which makes that species appear in the institution's public gallery.

### Tenant shipments/[id]/releases contract

`GET /api/tenant/shipments/[id]/releases` response shape:

```json
{
  "releaseEvents": [
    {
      "id": 500,
      "shipmentId": 55,
      "releaseDate": "2026-03-13T12:00:00.000Z",
      "releasedBy": "Release Admin",
      "totalReleased": 20,
      "totalLosses": 2
    }
  ]
}
```

`POST /api/tenant/shipments/[id]/releases` body shape:

```json
{
  "released_at": "2026-03-13T12:00:00.000Z",
  "items": [{ "shipment_item_id": 101, "quantity": 20 }],
  "loss_updates": [
    {
      "shipment_item_id": 101,
      "damaged_in_transit": 1,
      "diseased_in_transit": 0,
      "parasite": 0,
      "non_emergence": 0,
      "poor_emergence": 2
    }
  ]
}
```

- `released_at` is optional and sets the release event's date (`release_date`); when omitted, it
  defaults to the current server time, with no range restriction.
- When provided, `released_at` accepts either a plain `YYYY-MM-DD` date-only string or a full
  ISO-8601 timestamp string (e.g. `2026-03-13T12:00:00.000Z`) — only the calendar-date portion of
  an ISO timestamp is used; any time-of-day component is discarded, and the stored value is
  normalized to UTC midnight of that calendar date. Any other string shape (including non-ISO
  formats such as `March 13, 2026`) is rejected as a standard `400` validation error.
- When provided, `released_at` must fall on or after the shipment's `arrival_date` and on or
  before today, compared by UTC calendar day (not exact timestamp), so a same-day release is
  never rejected due to time-of-day. Violating the lower bound returns `400` with
  `RELEASE_DATE_BEFORE_ARRIVAL`; violating the upper bound returns `400` with
  `RELEASE_DATE_IN_FUTURE`.
- `released_at` applies to the release event as a whole — it is the same date whether the
  payload is release-only (`items` only), loss-only (`loss_updates` only), or a combination of
  both.
- Create supports in-flight only, losses only, or mixed payloads.
- At least one release item or at least one loss-update value is required.
- `loss_updates` values are absolute shipment-item totals in create flow (not event deltas).
- Decreasing an existing shipment-item loss total via create is rejected (`409 CONFLICT`).
- Creating a release for an item whose `good_emergence` is `NULL` is rejected (`409 CONFLICT`).
- Duplicate `shipment_item_id` values are rejected within `items` and within `loss_updates`.
- An existing release's date cannot be changed via `PATCH` — only `items`/`losses` are editable.

### Tenant in-flight row contracts

`PATCH /api/tenant/in-flight/[id]` body:

```json
{ "quantity": 5, "expected_quantity": 4, "expected_good_emergence": 12 }
```

- Returns `409 CONFLICT` if the target item's `good_emergence` is `NULL`.
- Include `clamp_confirmation` when the aggregate result must be clamped.

`DELETE /api/tenant/in-flight/[id]` requires a JSON body with
`expected_quantity`, `expected_good_emergence`, and an optional
`clamp_confirmation`. Returns `200 OK` with `{ "deleted": true }` on success.

- Returns `404 NOT_FOUND` if the shipment item for this in-flight row cannot be found.
- Returns `409 CONFLICT` if the target item's `good_emergence` is `NULL`.
- Returns `409 CONFLICT` for stale expected values or a missing/mismatched clamp confirmation.

### Tenant releases/[releaseId]/in-flight contract

`POST /api/tenant/releases/[releaseId]/in-flight` body shape:

```json
{
  "shipment_item_id": 101,
  "quantity": 3,
  "expected_good_emergence": 12
}
```

- `shipment_item_id`, `quantity`, and `expected_good_emergence` are required.
- Include `clamp_confirmation` when the aggregate result must be clamped.
- Returns `409 CONFLICT` if the target item's `good_emergence` is `NULL`.

## Test file layout recommendation

Mirror the route structure so it's always obvious what's covered:

- `src/__test__/api/public/institutions.route.test.ts`
- `src/__test__/api/public/institutions.slug.route.test.ts`
- `src/__test__/api/public/institutions.slug.gallery.route.test.ts`
- `src/__test__/api/public/inflight.route.test.ts`
- `src/__test__/api/public/institutions.slug.species.route.test.ts`
- `src/__test__/api/public/institutions.slug.species.scientific-name.route.test.ts`
- `src/__test__/api/public/species.route.test.ts`

- `src/__test__/api/tenant/shipments.route.test.ts`
- `src/__test__/api/tenant/releases.route.test.ts`
- `src/__test__/api/tenant/inflight.route.test.ts`
- `src/__test__/api/tenant/institution.route.test.ts`
- `src/__test__/api/tenant/suppliers.route.test.ts`
- `src/__test__/api/tenant/species.route.test.ts`
- `src/__test__/api/tenant/users.route.test.ts`
- `src/__test__/api/tenant/news.route.test.ts`
- `src/__test__/api/platform/institutions.route.test.ts`
- `src/__test__/api/platform/suppliers.route.test.ts`
- `src/__test__/api/platform/species.route.test.ts`
