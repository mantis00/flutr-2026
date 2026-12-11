# Authentication & Authorization

## Auth Stack

- NextAuth 5 with credentials provider (email/password)
- Bcrypt for password hashing
- JWT sessions with custom claims (`role`, `institutionId`, `institutionSlug`)
- No adapter: sessions are pure JWT, with no session table

## Session Data

JWT tokens and sessions include:

- `id` — User ID
- `name` — Display name
- `email` — Email address
- `role` — User role (default: `"user"`)
- `institutionId` — Associated institution ID
- `institutionSlug` — Slug of that institution; middleware compares it against the URL

## Claim Freshness

Claims in a JWT are authority, so they are only trusted for a bounded window:
`CLAIM_TTL_SECONDS` (60s) in `src/auth.config.ts`.

- The `jwt` callback in `src/auth.ts` re-reads the user row once the token's `freshAt` marker is
  past the window, refreshing `role`, `institutionId`, `institutionSlug`, `name` and `email`, and
  returns `null` — clearing the session cookie — when the row is gone.
- A failed read returns the existing token rather than throwing: `@auth/core` reads a throw here as
  a broken JWT and clears the cookie, which would sign out every user during an outage. `freshAt` is
  left untouched, so the failure **cannot extend** expired authority.
- `claimsAreStale(freshAt)` is the single verdict: past the window, or never stamped. The `session`
  callback surfaces it as `session.user.claimsStale`, and `requireUser` throws `UNAUTHORIZED` on it.
  The browser session survives a database outage; every protected operation is denied until a read
  succeeds.

### Where authorization is decided

Middleware runs on Edge with no database, so it cannot revalidate. It is a fast path, never the
authority:

- No session → redirect to `/login` (always).
- Claims provably fresh → the role, tenant and section checks run there as before.
- Claims stale → `NextResponse.next()`, deferring the decision to Node. This is deliberate: a bare
  `auth()` in a server component refreshes the token but cannot write the cookie back, so a stale
  Edge copy would never converge, and enforcing a month-old slug claim locked a tenant's staff out
  of their own renamed institution.

The Node boundaries are authoritative, and each re-reads the row through `auth()`:

- `src/app/[institution]/(tenant)/layout.tsx` — `requireUser`, then the tenant check against the
  refreshed `institutionSlug`; a renamed institution redirects to the current slug.
- `src/app/[institution]/guides/layout.tsx` — same tenant check for the password-reachable guides.
- Services (`src/lib/services/*`) — `requireUser` + the `can*` permission check +
  `resolveTenantBySlug`, on every read and write.

## Route Protection

- Middleware at `src/middleware.ts` fast-paths `/:institution/(tenant)/*` routes; authorization is
  enforced at the Node boundaries above (see Claim Freshness)
- Platform UI routes under `/admin/*` are protected at the server-layout level in `src/app/(platform)/admin/layout.tsx` (`auth()` + `requireUser()` + `canCrossTenant()`), not by middleware matcher
- Login page at `/login`
- Use `auth()` in server components/API routes to get the session

## Password Handling

- Always hash with `bcrypt` before storing
- Never log or return passwords/hashes in responses
- Verify with `bcrypt.compare()`
