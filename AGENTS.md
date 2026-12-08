# Flutr

A WCAG-compliant, multi-tenant web application for butterfly houses to track shipments, quality metrics, and historical records while delivering public-facing galleries and statistics.

## Tech Stack

- **Framework**: Next.js 16 (App Router)
- **Language**: TypeScript
- **Package Manager**: pnpm
- **Styling**: Tailwind CSS 4
- **UI**: Shadcn/UI (Radix-based), Lucide icons, Sonner toasts, next-themes
- **Forms**: React Hook Form + Zod validation
- **Charts**: Recharts
- **Maps**: React Simple Maps + world-atlas + world-countries
- **Auth**: NextAuth 5 (credentials provider, JWT sessions)
- **Database**: PostgreSQL 17 (Docker) + Drizzle ORM
- **Testing**: Jest
- **Deployment**: Docker Compose (PostgreSQL)

## Project Structure

```
src/
├── app/                    # Next.js pages and API routes
│   ├── (platform)/         # Superuser platform admin panel
│   │   └── admin/          # Platform admin routes (/admin/*)
│   │       ├── layout.tsx  # Admin shell (sidebar + header + footer)
│   │       ├── dashboard/  # Dashboard (nav cards)
│   │       ├── institutions/ # Institutions management
│   │       ├── species/    # Butterfly species management
│   │       └── suppliers/  # Suppliers management
│   ├── (home)/             # Public root routes (landing, login)
│   │   ├── page.tsx        # Root public landing page
│   │   └── login/          # Login page
│   ├── [institution]/      # Multi-tenant institution routes
│   │   ├── (tenant)/       # Protected tenant admin routes (sidebar + header + footer shell)
│   │   │   ├── dashboard/  # Admin dashboard
│   │   │   ├── butterflies/ # Per-institution species overrides (common name, lifespan)
│   │   │   ├── organization/ # Institution organization management
│   │   │   └── shipments/  # Shipment list, detail (force-edit + release history), add, create release (shipments/[id]/release/new), edit release (shipments/[id]/release/[releaseId]/edit)
│   │   ├── guides/         # In-app staff guides (index + FAQ, organization, shipments, releases, butterflies, news, import). Outside (tenant) because they open to a signed-in session OR the shared guides password
│   │   └── (public)/       # Public-facing routes
│   │       ├── gallery/    # Butterfly species gallery
│   │       ├── stats/      # Institution statistics
│   │       └── [butterfly]/ # Individual species detail
│   └── api/                # API routes
│       ├── auth/[...nextauth]/ # NextAuth handlers
│       ├── public/         # Public no-auth API routes
│       ├── tenant/         # Tenant-scoped authenticated API routes
│       ├── platform/       # Platform/SUPERUSER API routes
├── components/             # React components by feature
│   ├── platform/           # Superuser platform admin components
│   │   ├── layout/         # PlatformSidebar, PlatformHeader, PlatformFooter, nav items
│   │   │   └── tenant/     # TenantHeader, TenantSidebar, TenantFooter, TenantNavList, nav items
│   │   ├── institutions/   # InstitutionsTable and related
│   │   └── detail/         # Institution detail tab components (DangerZone, FileDropZone, ImportResultsPanel, ImportExportGuideDialog, SectionInfo, ShipmentViewer)
│   │   ├── species/        # Platform species CRUD client, dialogs, table/cards, utilities
│   │   └── suppliers/      # SuppliersTable, toolbar, row, utils
│   ├── tenant/             # Tenant-facing feature components
│   │   ├── guides/         # Guide page building blocks (GuideHeader, GuideSteps/GuideStep, GuideNote, GuideShot, SpreadsheetExample), guide index items, password gate + guest header
│   │   ├── species/        # Tenant species override client, edit dialog, table/cards, utilities
│   │   ├── shipments/      # SpeciesPickerDialog, ShipmentItemsTable, ShipmentStatusBadge, SupplierSelect, types
│   │   └── releases/       # ReleaseCategoryComposer, ReleaseEditComposer, ReleaseQuantityControls
│   ├── nav/                # Public navigation components (top-nav, mobile-nav, footer)
│   ├── providers/          # Context providers (session, institution data, theme)
│   ├── public/             # Public-facing components (gallery, home, species detail)
│   ├── shared/             # Shared components used across public/admin (theme toggle, back button, nav card, DatePicker, species search toolbar)
│   └── ui/                 # 55 Shadcn/UI primitives
├── hooks/                  # Custom React hooks
│   ├── use-dialog-focus-restore.ts # Returns focus to a dialog's opener on close (used by the dialog primitives)
│   ├── use-institution.ts  # Institution slug/basePath from URL params
│   ├── use-mobile.ts       # Responsive design hook
│   ├── use-shipment-delete.ts # Delete state, counts, and handleDelete for the Danger Zone
│   ├── use-shipment-import.ts # Import/export state for the data tab, incl. year-by-year commit orchestration (yearProgress, running totals)
│   ├── use-shipment-viewer.ts # Fetches and manages shipment summary list (auto-loads on mount)
│   ├── use-species-search.ts # Client-side species search, sort, filter, pagination
│   └── use-unsaved-changes-warning.ts # Confirms before unsaved form edits are lost
├── lib/                    # Utilities and configuration
│   ├── __test__/           # Utility, service, and query Jest tests
│   ├── api-response.ts     # Standard API response helpers
│   ├── conflict-messages.ts # Client-safe 409 message text shared by routes/queries and editor conflict-recovery copy
│   ├── authz.ts            # Authorization policy helpers
│   ├── calendar-day-label.ts # Accessible day-button names for the Calendar primitive (visible day number as a whole word)
│   ├── date-only.ts        # Shipment date-only validation, extraction, UTC storage, and display helpers
│   ├── db.ts               # Drizzle ORM client
│   ├── queries/            # Server-side data queries (gallery, home, institution, shipments, suppliers, species, users, inflight, releases, news)
│   ├── services/           # Business logic layer (auth, permissions, tenant resolution)
│   ├── schema.ts           # Database schema definitions
│   ├── maps/               # Geographic mapping utilities/data wrappers for stats map
│   ├── tenant.ts           # Tenant resolution/enforcement helpers
│   ├── validation/         # Zod schemas + request/query helpers
│   ├── wingspan/           # Wingspan image microservice client (client.ts) + pure image helpers (images.ts)
│   ├── logger.ts           # Dev-only logging utility
│   ├── institution-profile-body.ts # Pure builder for the organization profile PATCH body (dirty fields only)
│   ├── shipment-import-parser.ts # Strict 13-column historical import parser/grouping, header validation; re-exports `POSTGRES_INTEGER_MAX` from quantity.ts for backward compatibility
│   ├── shipment-import-utils.ts # Pure helpers for shipment import/export (SourceKind, detectSourceKind, readUploadFileAsText, formatShipmentDate, extractYear, filterRowsByDateRange, CANONICAL_SHIPMENT_IMPORT_HEADERS, buildValidationReportCsv, buildCanonicalXlsxTemplateBlob)
│   ├── quantity.ts         # Canonical `POSTGRES_INTEGER_MAX` (PostgreSQL `int4` bound) and strict, non-clamping `parseNonNegativeQuantityInput`; shared by manual Released correction and the historical importer
│   ├── release-accounting.ts # Pure final-loss, signed-delta, clamp, and exact confirmation-comparison helpers (`computeReleaseAggregateAdjustment` and related) shared by release create/edit/delete and the client release-edit preview
│   └── utils.ts            # Shared utilities: Tailwind class merging (cn), downloadBlob
├── types/                  # TypeScript type definitions
│   ├── institution.ts      # Public institution type definitions
│   └── next-auth.d.ts      # NextAuth session augmentation
└── __test__/               # Jest test files
docs/                       # Project documentation
drizzle/                    # Generated database migrations
public/docs/field-guide/    # Annotated screenshots shown in the organization info modals
public/docs/guides/         # Annotated screenshots shown in the in-app user guides. Served statically, so anyone can fetch them without signing in or knowing the guides password — capture them against test data only
```

## Commands

```bash
pnpm dev            # Start dev server
pnpm build          # Production build
pnpm start          # Start production server
pnpm lint           # ESLint check
pnpm test           # Run Jest tests
pnpm format         # Format code with Prettier
pnpm format:check   # Check code formatting
pnpm db:generate    # Generate Drizzle migrations
pnpm db:migrate     # Run database migrations
pnpm db:push        # Push schema to database
pnpm db:studio      # Open Drizzle Studio GUI
```

## Key Patterns

- Path alias: `@/` maps to `/src/`
- Multi-tenant routing: `[institution]` dynamic segment isolates data per institution
- Institution validation: `[institution]/layout.tsx` calls `getInstitutionBySlug(slug)` (ignores `stats_active`) and triggers `notFound()` if the institution doesn't exist, so staff of a hidden institution keep admin access. `(public)/layout.tsx` and the public pages use `getPublicInstitution` (filters `stats_active = true`) and call `notFound()` on null. `src/app/[institution]/not-found.tsx` catches 404s under `/[institution]`; the root `src/app/not-found.tsx` catches the rest. The layout passes the profile to `InstitutionDataProvider` only when the public site is live or the viewer is that institution's staff (or can cross tenants) — a Client Component's props are serialized into the HTML and RSC payload, so a hidden institution's profile would otherwise be readable on routes that 404.
- Route groups: `(tenant)` for protected institution routes, `(public)` for public-facing institution routes, `(home)` for root public pages, `(platform)` for superuser platform pages
- Client components marked with `"use client"`
- API layer: Routes (validation + HTTP) → Services (auth, permissions, tenant logic) → Queries (DB only). Routes never call queries directly for authenticated resources.
- Auth: NextAuth 5 with credentials provider, JWT tokens carry `role` and `institutionId`
- Middleware: Protects `/:institution/(tenant)/*` routes via NextAuth. Platform UI routes (`/admin/*`) are guarded in `src/app/(platform)/admin/layout.tsx` using `auth()`, `requireUser()`, and `canCrossTenant()`.
- Database: Drizzle ORM with typed schema, PostgreSQL via Docker Compose
- UI components: Shadcn/UI installed via CLI, located in `src/components/ui/`
- Forms: React Hook Form with Zod schema validation
- Commits: [Conventional Commits](https://www.conventionalcommits.org/) enforced by commitlint (`feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`)

## Database Tables

- `institutions` — Multi-tenant organizations (slug, name, optional main_header, full address fields, IABES membership, stats_active flag (public-site visibility only; staff keep admin access), theming, contact info, timestamps). `main_header` overrides the default public homepage headline when set.
- `institution_news` — Institution-specific news entries (institution_id, title, content, is_active, optional image_url, timestamps)
- `users` — User accounts tied to an institution (name, globally unique email, password_hash, role, institution_id, timestamps)
- `butterfly_species` — Global master species catalog (scientific_name, common_name, family, sub_family, lifespan_days, range, optional description, host_plant, habitat, fun_facts, timestamps). Imagery lives in the Wingspan microservice, matched on `scientific_name` — the legacy `img_wings_open` / `img_wings_closed` / `extra_img_1` / `extra_img_2` columns still exist but are no longer read or written.
- `butterfly_species_institution` — Institution-specific overrides for global species (butterfly_species_id, institution_id, optional common_name_override, lifespan_override, timestamps). A row also marks the species as carried by that institution, which is what the public gallery lists. Edited at `/[institution]/butterflies`.
- `suppliers` — Butterfly suppliers/vendors (institution_id, name, code, country, is_active, optional website_url, timestamps)
- `shipments` — Shipment headers (institution_id, supplier_code, shipment_date, arrival_date, timestamps)
- `shipment_items` — Shipment line items per species (institution_id, shipment_id, butterfly_species_id, number_received, emerged_in_transit, damaged_in_transit, diseased_in_transit, parasite, non_emergence, poor_emergence, good_emergence, timestamps). `good_emergence` is the authoritative aggregate Released total for shipment summaries and per-item displays, Remaining/completion, and release capacity. Current operational rows are numeric and default to `0`; `NULL` means historical Released is unknown, remains distinct from tracked `0`, and reads as zero Remaining/complete. Release-quantity mutations reject `NULL` rows. Release mutations adjust numeric `good_emergence` by the same signed event delta without recomputing it from `in_flight`, preserving legitimate historical/manual divergence. `in_flight` remains authoritative for release-event history, per-event quantities, and current/live tracking. Shipment detail items expose both values as `goodEmergence` and `inFlightQuantity`, plus a display-only `hasReleaseReference` (any `in_flight` or `release_event_losses` reference) that drives the editor's blocked, explained Remove control via `isShipmentItemRemovalBlocked`. Shipment Force Edit permits numeric Released corrections for tracked rows; Unknown remains read-only. Every persisted `update_items` and `delete_items` row carries a complete original `expected_item` accounting snapshot. The update/delete ID union is locked in ascending order and every snapshot and deletion reference restriction is checked before writes; a mismatch — or an item no longer in that shipment (one uniform response for deleted, other-shipment, or other-institution IDs) — returns `409 CONFLICT` and the client refetches current values without automatically retrying; a missing shipment stays `404`. Items referenced by `in_flight` or `release_event_losses` cannot be removed.
- `release_events` — Butterfly release events (institution_id, shipment_id, release_date, released_by, created_at, updated_at)
- `in_flight` — Species released during a release event (institution_id, release_event_id, shipment_item_id, quantity, created_at, updated_at)

## Documentation

Detailed documentation lives in `docs/`:

- `docs/overview.md` — Architecture overview
- `docs/rules/` — Development rules and conventions (centralized, referenced by both Claude and Cursor)
  - `api-routes.md` — API route conventions
  - `auth.md` — Authentication & authorization patterns
  - `database.md` — Drizzle ORM and database conventions
  - `accessibility.md` — WCAG 2.1 AA requirements
  - `docs.md` — Documentation maintenance guidelines
- `docs/commands/` — Agent command templates
  - `review.md` — Code review checklist
  - `deploy-check.md` — Pre-deployment verification
  - `test-and-fix.md` — Targeted test + fix workflow
- `docs/deployment/` — Production operations
  - `ssh-access.md` — Server access, key setup, and port forwarding
  - `deployments.md` — Applying schema migrations to production
  - `backups.md` — Database backup state, scheduled dumps, and restore procedure

## Conventions & Utilities

| Utility                     | Import                                                                                                                                                                                                                                                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logger                      | `logger` from `@/lib/logger`                                                                                                                                                                                                                                                | Use instead of `console.log` (dev-only log/warn/info/error)                                                                                                                                                                                                                                                                                                                                                                        |
| Class names                 | `cn()` from `@/lib/utils`                                                                                                                                                                                                                                                   | Always use for conditional/merged Tailwind class names                                                                                                                                                                                                                                                                                                                                                                             |
| Blob download               | `downloadBlob(blob, fileName)` from `@/lib/utils`                                                                                                                                                                                                                           | Triggers a browser file download from a Blob; handles anchor creation and URL cleanup                                                                                                                                                                                                                                                                                                                                              |
| Shipment import utils       | `detectSourceKind`, `readUploadFileAsText`, `formatShipmentDate`, `extractYear`, `filterRowsByDateRange`, `CANONICAL_SHIPMENT_IMPORT_HEADERS`, `buildValidationReportCsv`, `suggestCorrectionForIssue`, `buildCanonicalXlsxTemplateBlob` from `@/lib/shipment-import-utils` | Pure helpers for the shipment import/export flow; no React dependencies. `CANONICAL_SHIPMENT_IMPORT_HEADERS` is the single source of truth for the 13-column contract, shared by header validation, export, the blank template, and the validation report.                                                                                                                                                                         |
| Quantity bound & parsing    | `POSTGRES_INTEGER_MAX`, `parseNonNegativeQuantityInput` from `@/lib/quantity`                                                                                                                                                                                               | Canonical PostgreSQL `int4` upper bound (`2147483647`) and strict, non-clamping direct-input quantity parsing — never coerces, truncates, or silently substitutes a parse failure. Used by manual Released correction and re-exported by `shipment-import-parser.ts` for the historical importer.                                                                                                                                  |
| Historical import parser    | `parseShipmentImportRowsStrict`, `groupShipmentImportRowsStrict`, `validateHeaderRow` from `@/lib/shipment-import-parser`                                                                                                                                                   | Strict, exact-match header validation and tri-state Released parsing for the 13-column historical contract (see `docs/api/README.md` for the full contract). Enforces `POSTGRES_INTEGER_MAX` (re-exported from `@/lib/quantity`) on every quantity column, per-row and again post-grouping (a sum of in-bounds rows can still overflow). No fuzzy/alias header matching — this is the only shipment-import parser in the codebase. |
| Date-only helpers           | `isDateOnlyString`, `extractDateOnly`, `dateOnlyToUtcDate`, `formatDateOnlyForDisplay`, `utcStartOfDay` from `@/lib/date-only`                                                                                                                                              | Validate and display shipment calendar dates without timezone shifts; extract only supported date-only/ISO inputs and use UTC for storage conversion. `utcStartOfDay(date)` normalizes a `Date` to UTC midnight of its own calendar day, for calendar-day bound comparisons (e.g. a release date against a shipment's arrival date and today).                                                                                     |
| Toasts                      | `toast` from `sonner`                                                                                                                                                                                                                                                       | User feedback (success/error)                                                                                                                                                                                                                                                                                                                                                                                                      |
| API response helpers        | `ok`, `invalidRequest`, etc. from `@/lib/api-response`                                                                                                                                                                                                                      | Keep response envelopes/status mapping consistent                                                                                                                                                                                                                                                                                                                                                                                  |
| Service layer               | `getTenantX`, `createTenantX`, etc. from `@/lib/services/*`                                                                                                                                                                                                                 | Routes call services; services own all auth + permission logic                                                                                                                                                                                                                                                                                                                                                                     |
| Authorization helpers       | `requireUser`, `canX(...)` from `@/lib/authz`                                                                                                                                                                                                                               | Used inside services, not routes directly                                                                                                                                                                                                                                                                                                                                                                                          |
| Tenant helpers              | `resolveTenantBySlug`, `tenantCondition`, `handleTenantError` from `@/lib/tenant`                                                                                                                                                                                           | `resolveTenantBySlug` resolves `x-tenant-slug` header in service layer; `tenantCondition` enforces isolation at query layer; `handleTenantError` maps tenant errors to 403/404 in catch blocks                                                                                                                                                                                                                                     |
| Validation helpers          | `requireValidBody` / `requireValidQuery` from `@/lib/validation/*`                                                                                                                                                                                                          | Standardized request validation flow                                                                                                                                                                                                                                                                                                                                                                                               |
| Route constants             | `ROUTES` from `@/lib/routes`                                                                                                                                                                                                                                                | Centralized app route paths and builders (for example `/admin/*` and `/:institution/*`). Prefer this over hardcoded links/redirect strings.                                                                                                                                                                                                                                                                                        |
| Sanitize                    | `sanitizeText` from `@/lib/validation/sanitize`                                                                                                                                                                                                                             | Strip HTML from user input                                                                                                                                                                                                                                                                                                                                                                                                         |
| Sanitized non-empty         | `sanitizedNonEmpty(maxLen)` from `@/lib/validation/sanitize`                                                                                                                                                                                                                | Sanitize + trim before enforcing non-empty (required texts)                                                                                                                                                                                                                                                                                                                                                                        |
| DB client                   | `db` from `@/lib/db`                                                                                                                                                                                                                                                        | Drizzle ORM client with full schema                                                                                                                                                                                                                                                                                                                                                                                                |
| Schema                      | `* from @/lib/schema`                                                                                                                                                                                                                                                       | All table definitions (institutions, users, species, etc.)                                                                                                                                                                                                                                                                                                                                                                         |
| Auth                        | `auth` from `@/auth`                                                                                                                                                                                                                                                        | NextAuth session helper                                                                                                                                                                                                                                                                                                                                                                                                            |
| Link (no prefetch)          | `Link` from `@/components/ui/link`                                                                                                                                                                                                                                          | Next.js Link without scroll-prefetch (hover/focus only). Used for large lists to reduce requests                                                                                                                                                                                                                                                                                                                                   |
| Date picker                 | `DatePicker` from `@/components/shared/date-picker`                                                                                                                                                                                                                         | Popover + calendar that stores its value as a `YYYY-MM-DD` string; supports `minDate` / `maxDate` bounds, `clearable` (adds a Clear control for optional bounds), `className` (trigger width) and `aria-invalid` / `aria-describedby`. Use instead of `<input type="date">`                                                                                                                                                        |
| Calendar day labels         | `calendarDayLabel` from `@/lib/calendar-day-label`                                                                                                                                                                                                                          | Default `labels.labelDayButton` of `@/components/ui/calendar` ("Tuesday, December 1, 2026"). Keeps react-day-picker's localized label when it already contains the visible day number as a whole word, otherwise drops the ordinal ("1st") so the name contains the visible label (WCAG 2.5.3)                                                                                                                                     |
| Theme foreground            | `readableForeground`, `readableAccentOnDark`, `institutionAccentText`, `accentTextColor`, `contrastRatio`, `relativeLuminance` from `@/lib/theme-color`                                                                                                                     | `readableForeground`: black/white `--primary-foreground` (≥ 4.58:1). Theme color as text: `text-primary-text dark:text-primary-text-dark`, never `text-primary`; set by `[institution]/layout.tsx` from `institutionAccentText` (brand only where ≥ 4.5:1 on the rendered surfaces, else `--foreground`). Not set inside portals (dialogs, menus). Surface hexes mirror `globals.css`. `readableAccentOnDark`: hero only           |
| Unsaved changes guard       | `useUnsavedChangesWarning(enabled)`, `confirmDiscardUnsavedChanges()` from `@/hooks/use-unsaved-changes-warning`                                                                                                                                                            | Pass `form.formState.isDirty`. Prompts on reload/close via `beforeunload` and on in-app link clicks via a capture-phase guard. Controls that swap content without navigating (tabs) call `confirmDiscardUnsavedChanges()` in their own change handler. Reset the form after a successful save                                                                                                                                      |
| Dialog focus restore        | `useDialogFocusRestore(onOpenAutoFocus, onCloseAutoFocus)` from `@/hooks/use-dialog-focus-restore`                                                                                                                                                                          | Built into `DialogContent` / `AlertDialogContent`: returns focus to the opener on close (a menu item's menu button), also without a `DialogTrigger`. Caller handlers run first; `preventDefault()` in `onCloseAutoFocus` to place focus yourself                                                                                                                                                                                   |
| Section info modal          | `SectionHeading`, `InfoUse` from `@/components/platform/institutions/detail/section-info`                                                                                                                                                                                   | Heading + "i" button that opens a modal explaining where a group of fields is used publicly. `InfoUse` takes `src`/`alt` for an annotated screenshot from `public/docs/field-guide/`                                                                                                                                                                                                                                               |
| Guide pages                 | `GuideHeader`, `GuideSteps`, `GuideStep`, `GuideNote`, `GuideShot` from `@/components/tenant/guides/guide-step`; `GUIDE_ITEMS` from `@/components/tenant/guides/guide-items`                                                                                                | Building blocks for `/[institution]/guides`. Steps are a native `<ol>`; `GuideShot` lightboxes an annotated still from `public/docs/guides/`. Annotations are baked into the image, so repeat every label in the `caption` — a screen reader cannot read the picture                                                                                                                                                               |
| Guide spreadsheet examples  | `SpreadsheetExample` from `@/components/tenant/guides/guide-spreadsheet-example`                                                                                                                                                                                            | Renders a synthetic spreadsheet excerpt as a real, semantic `ui/table` (not an image) — `kind="complete"` vs. `"excerpt"` renders a "Complete example" / "Illustrative excerpt" badge; a `null` cell renders as a visible "(blank)", never an empty cell with no signal. Used by the historical-import guide                                                                                                                       |
| Guides access               | `canReadGuides(slug)`, `passwordMatches`, `isGuidesUnlocked`, `setGuidesUnlockedCookie` from `@/lib/guides-access`                                                                                                                                                          | Guides open to a session on that institution (or cross-tenant) or the shared `GUIDES_PASSWORD` (default `flutr2026`). **Every guide page must call `canReadGuides(slug)` itself** — a layout can neither withhold the page by dropping `children` nor stop it by redirecting, since the page streams out ahead of the redirect. Screenshots under `public/docs/guides/` are served statically and are not behind the password      |
| Supplier select             | `SupplierSelect` from `@/components/tenant/shipments/supplier-select`                                                                                                                                                                                                       | Tenant-scoped supplier combobox used by the shipment add/edit forms                                                                                                                                                                                                                                                                                                                                                                |
| Profile PATCH body          | `buildProfileUpdateBody` from `@/lib/institution-profile-body`                                                                                                                                                                                                              | Builds the organization profile update payload from React Hook Form's `dirtyFields`, so an untouched field can't overwrite a concurrent edit                                                                                                                                                                                                                                                                                       |
| Shipment status badge       | `ShipmentStatusBadge` from `@/components/tenant/shipments/shipment-status-badge`                                                                                                                                                                                            | Standard pill rendering for "In flight" / "Completed" shipment status                                                                                                                                                                                                                                                                                                                                                              |
| Shipment items table        | `ShipmentItemsTable` from `@/components/tenant/shipments/shipment-items-table`                                                                                                                                                                                              | Read-only + inline-editable species cards wrapped in the shared search toolbar; enforces per-metric min/max client-side, including the numeric-only, non-clamping Released control for tracked rows                                                                                                                                                                                                                                |
| Species picker dialog       | `SpeciesPickerDialog` from `@/components/tenant/shipments/species-picker-dialog`                                                                                                                                                                                            | Multi-select species picker backed by `useSpeciesSearch`; used by shipment add/edit                                                                                                                                                                                                                                                                                                                                                |
| Wingspan images             | `attachImages`, `attachImagesCamel`, `getSpeciesImages` from `@/lib/wingspan/client`                                                                                                                                                                                        | Server-only. Resolve butterfly imagery for query rows by `scientific_name`; one cached upstream call serves the whole batch. Returns `images: []` on a miss or outage — never throws.                                                                                                                                                                                                                                              |
| Image helpers               | `pickPrimary`, `tierUrl`, `labelFromTags`, `normalizeKey`, `WithImages<T>` from `@/lib/wingspan/images`                                                                                                                                                                     | Pure helpers + types. `images[0]` is the primary; each `SpeciesImage` carries pre-resolved `thumb` / `card` / `full` URLs — pick the one matching the rendered size.                                                                                                                                                                                                                                                               |
| Butterfly of the Day        | `getButterflyOfTheDay` from `@/lib/services/butterfly-of-the-day`                                                                                                                                                                                                           | Shared by the institution home and stats pages so both show the same species. Prefers candidates Wingspan has a photo for.                                                                                                                                                                                                                                                                                                         |
| Species overrides           | `resolveCommonName`, `resolveLifespan`, `hasOverride`, `filterSpecies` from `@/components/tenant/species/species.utils`                                                                                                                                                     | Resolve an institution's species overrides against the global catalog; an empty override counts as absent so a blank name never renders                                                                                                                                                                                                                                                                                            |
| Shipment accounting helpers | `computeShipmentReleasedTotal`, `formatReleasedQuantity`, `computeItemEditReserve`, `computeItemRemaining`, `computeItemReleaseCap`, `isGoodEmergenceTracked` from `@/components/tenant/shipments/types`                                                                    | Use aggregate/format helpers for Released display, `computeItemRemaining` for display Remaining (NULL → 0), `computeItemReleaseCap` for allocation capacity (NULL subtracts 0), `computeItemEditReserve` for the Received/loss metric-edit reserve (aggregate Good Emergence alone — the event-backed floor was removed), and `isGoodEmergenceTracked` to gate actual releases.                                                    |
| Release accounting helpers  | `computeReleaseAggregateAdjustment` and related final-loss/signed-delta/clamp/confirmation-comparison helpers from `@/lib/release-accounting`                                                                                                                               | Pure logic shared by server release create/edit/delete (`@/lib/queries/releases`) and the client release-edit capacity preview (`@/components/tenant/releases/release-edit-capacity`) — no reimplementation to drift from the server formula on the edit/delete path.                                                                                                                                                              |
| Conflict recovery copy      | `buildConflictRecoveryMessage`, `buildMissingResourceMessage`, `ConflictRecoveryContext` from `@/components/tenant/shipments/conflict-recovery-message`; shared 409 text from `@/lib/conflict-messages`                                                                     | Shipment and release editors build action-specific (save/delete) recovery messages after a 409/404 reload; never say "reload" once values are reloaded. A reload 404 ends in a "no longer exists" state with no retry. Keep server conflict text in `@/lib/conflict-messages` so the client can recognize it                                                                                                                       |
| Shipment item removal guard | `isShipmentItemRemovalBlocked`, `SHIPMENT_ITEM_REMOVAL_BLOCKED_REASON` from `@/components/tenant/shipments/types`                                                                                                                                                           | Blocks Remove for any `in_flight` or loss-only release reference (`hasReleaseReference`). Render blocked controls focusable with `aria-disabled` + description + tooltip, not `disabled`. Server precheck stays authoritative                                                                                                                                                                                                      |
| Manual Released permission  | `EDIT_RELEASED` permission (`@/lib/permissions`), `canEditReleased` (`@/lib/authz`)                                                                                                                                                                                         | Semantic permission gating manual Good Emergence correction; granted to EMPLOYEE, ADMIN, and SUPERUSER. Enforced in `updateTenantShipment` (`@/lib/services/tenant-shipments`) only when a persisted `update_items` row carries `good_emergence`.                                                                                                                                                                                  |

Manual Released editing also uses `computeItemMaximumReleased` from `@/components/tenant/shipments/types` and the pure `deriveManualReleasedDraft`, `deriveManualReleasedDrafts`, `buildExpectedShipmentItemSnapshot`, and `buildShipmentItemDeletion` helpers from `@/components/tenant/shipments/manual-released-draft`. These helpers are the single source for raw Released validity, value, maximum, changed state, Remaining, and complete optimistic update/deletion snapshots.

## Workflow Rules

### Before Implementing

- Read relevant code and get full context before making changes
- Ask clarifying questions when requirements are unclear — do not assume intent
- Check accessibility implications for all UI changes (WCAG 2.1 AA required)

### During Implementation

- Leverage subagents to parallelize work when possible
- Do not run `pnpm build` for minor changes — the user runs builds manually after reviewing
- Follow the conventions and utilities documented above
- All public-facing interfaces must include proper ARIA attributes and keyboard navigation

### After Implementation

- Update documentation affected by the change (see `docs/rules/docs.md` for the full mapping)
- Key triggers: new/removed files → update Project Structure; new API routes → update endpoints; new tables → update Database Tables list; new utilities → update Conventions table

### Code Reviews

- Be comprehensive: check code quality, logic, security, accessibility, and test coverage
- Accessibility is a first-class concern — validate ARIA, color contrast, keyboard nav, screen reader support
- Tests should cover logic (not UI rendering)
- Leverage subagents to review different aspects in parallel
