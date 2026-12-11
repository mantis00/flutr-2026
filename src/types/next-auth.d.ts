import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface User {
    role: string;
    institutionId: number;
    institutionSlug?: string;
  }

  interface Session {
    user: User & {
      id: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      /**
       * Set by the `session` callback when the token's claims are past
       * `CLAIM_TTL_SECONDS` and were not refreshed. `requireUser` denies on it.
       */
      claimsStale?: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: string;
    institutionId: number;
    institutionSlug?: string;
    /**
     * Epoch seconds of the last database re-read of the claims above.
     * Written only by the Node `jwt` callback in `src/auth.ts`; surfaced on the session
     * as the `claimsStale` verdict, never as a timestamp.
     */
    freshAt?: number;
  }
}
