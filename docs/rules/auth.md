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

The `jwt` callback in `src/auth.ts` re-reads the user row when the token's `freshAt` claim is older
than `CLAIM_TTL_SECONDS` (60s), refreshing `role`, `institutionId`, `institutionSlug`, `name` and
`email`, and returns `null` — clearing the session cookie — when the row is gone.

- It lives in `src/auth.ts`, not the Edge-safe `src/auth.config.ts`, to keep Drizzle out of the Edge
  bundle. Middleware runs the non-revalidating callback and trails a claim change by one request.
- A failed read returns the existing token: `@auth/core` reads a throw here as a broken JWT and
  clears the cookie, which would sign out every user during an outage.

## Route Protection

- Middleware at `src/middleware.ts` protects `/:institution/(tenant)/*` routes
- Platform UI routes under `/admin/*` are protected at the server-layout level in `src/app/(platform)/admin/layout.tsx` (`auth()` + `requireUser()` + `canCrossTenant()`), not by middleware matcher
- Login page at `/login`
- Use `auth()` in server components/API routes to get the session

## Password Handling

- Always hash with `bcrypt` before storing
- Never log or return passwords/hashes in responses
- Verify with `bcrypt.compare()`
