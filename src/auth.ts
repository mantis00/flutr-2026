import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users, institutions } from "@/lib/schema";
import { normalizeRole } from "@/lib/authz";
import { getUserById } from "@/lib/queries/users";
import { logger } from "@/lib/logger";
import authConfig from "@/auth.config";

// Full NextAuth instance (Node runtime only — imports bcrypt and the Drizzle client).
// Middleware must NOT import from this file; it uses `src/auth.config.ts` directly.

// How long claims baked into a JWT may be trusted before they are re-read from the
// database. Bounds how long a demoted, relocated or deleted user keeps the authority
// they held at sign-in.
const CLAIM_TTL_SECONDS = 60;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,

    // @auth/core runs this on sign-in AND on every session read, so it is the one place
    // every `auth()` caller already routes through. Past the TTL the user row is re-read,
    // and returning `null` makes @auth/core clear the session cookie outright.
    //
    // It lives here rather than in `auth.config.ts` so the Drizzle client stays out of the
    // Edge middleware bundle. Middleware therefore keeps running the non-revalidating
    // callback and trails a claim change by at most one request.
    async jwt(params) {
      const { token, user } = params;

      // Sign-in: let the shared Edge callback stamp the claims, then mark them fresh.
      if (user) {
        const signedIn = authConfig.callbacks.jwt(params);
        signedIn.freshAt = nowSeconds();
        return signedIn;
      }

      if (!token.sub) return null;

      if (token.freshAt !== undefined && nowSeconds() - token.freshAt < CLAIM_TTL_SECONDS) {
        return token;
      }

      let row: Awaited<ReturnType<typeof getUserById>>;
      try {
        row = await getUserById(Number(token.sub));
      } catch (error) {
        // Fails open on a database blip: @auth/core treats a throw here as a broken JWT and
        // clears the cookie, so propagating would sign out every user during an outage.
        logger.error("jwt claim refresh failed", error);
        return token;
      }

      // Row gone (deleted, or cascade-deleted with its institution) -> kill the session.
      if (!row) return null;

      token.role = normalizeRole(row.role);
      token.institutionId = row.institutionId;
      // Unconditional, unlike the sign-in path: overwriting a renamed slug with the current
      // one is what releases the middleware lockout at `src/middleware.ts:68`.
      token.institutionSlug = row.institutionSlug ?? undefined;
      token.name = row.name;
      token.email = row.email;
      token.freshAt = nowSeconds();

      return token;
    },
  },
  providers: [
    Credentials({
      credentials: {
        email: {},
        password: {},
      },
      async authorize(credentials) {
        const email = credentials.email as string;
        const password = credentials.password as string;
        if (!email || !password) return null;

        const [row] = await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            password_hash: users.password_hash,
            role: users.role,
            institution_id: users.institution_id,
            institution_slug: institutions.slug,
          })
          .from(users)
          .leftJoin(institutions, eq(users.institution_id, institutions.id))
          .where(eq(users.email, email))
          .limit(1);

        if (!row) return null;

        const valid = await bcrypt.compare(password, row.password_hash);
        if (!valid) return null;

        return {
          id: String(row.id),
          name: row.name,
          email: row.email,
          role: normalizeRole(row.role),
          institutionId: row.institution_id,
          institutionSlug: row.institution_slug ?? undefined,
        };
      },
    }),
  ],
});
