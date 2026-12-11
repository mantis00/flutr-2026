import type { NextAuthConfig } from "next-auth";
import { authSecret } from "@/lib/auth-secret";

// Edge-safe base config (no providers, no DB, no bcrypt).
//
// - `src/middleware.ts` imports this directly so it can run on Edge runtime.
// - `src/auth.ts` extends this with the Credentials provider for Node runtime.
//
// Keeping providers out of this file prevents bcrypt/Drizzle from leaking into
// the Edge bundle. The `jwt` and `session` callbacks only touch the token/session
// objects, so they are safe on Edge.

// How long claims baked into a JWT may be trusted before the Node `jwt` callback in
// `src/auth.ts` re-reads them from the database. Bounds how long a demoted, relocated
// or deleted user keeps the authority they held at sign-in.
export const CLAIM_TTL_SECONDS = 60;

/**
 * True when the token's claims cannot be proven fresh — either past the TTL or never
 * stamped (the Edge callback cannot stamp, so middleware sees this on every token it
 * has not seen refreshed). Authority must not be granted on claims this returns true
 * for: a failed refresh leaves `freshAt` behind, so expiry is never extended by an
 * outage.
 */
export function claimsAreStale(freshAt: number | undefined): boolean {
  return freshAt === undefined || Math.floor(Date.now() / 1000) - freshAt >= CLAIM_TTL_SECONDS;
}

export default {
  secret: authSecret,
  // Providers are added in `src/auth.ts`. Required here by the `NextAuthConfig` type,
  // but intentionally empty so this config stays Edge-safe.
  providers: [],
  callbacks: {
    // Persist role + institutionId + institutionSlug into the JWT when the user signs in.
    jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.institutionId = user.institutionId;
        if (user.institutionSlug) token.institutionSlug = user.institutionSlug;
      }
      return token;
    },

    // Surface id, role, institutionId, and institutionSlug on session.user for client use.
    session({ session, token }) {
      session.user.id = token.sub!;
      session.user.role = token.role;
      session.user.institutionId = token.institutionId;
      if (token.institutionSlug) session.user.institutionSlug = token.institutionSlug;
      // Carries the verdict, not the timestamp, so `requireUser` can fail closed without
      // importing this module and middleware can hand the decision to the Node boundary.
      if (claimsAreStale(token.freshAt)) session.user.claimsStale = true;
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
} satisfies NextAuthConfig;
