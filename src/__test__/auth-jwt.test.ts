jest.mock("next-auth", () =>
  jest.fn(() => ({
    handlers: { GET: jest.fn(), POST: jest.fn() },
    auth: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  })),
);

jest.mock("next-auth/providers/credentials", () => ({
  __esModule: true,
  default: jest.fn((options: unknown) => ({ id: "credentials", type: "credentials", options })),
}));

jest.mock("bcrypt", () => ({ compare: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: { select: jest.fn() } }));

// The query layer is mocked, not the Drizzle client: the query's own shape is covered by
// `src/lib/__test__/users-queries.test.ts`.
jest.mock("@/lib/queries/users", () => ({ getUserById: jest.fn() }));

// `@/auth.config` is deliberately NOT mocked (unlike auth.test.ts and auth-authorize.test.ts):
// the sign-in branch delegates to its real `jwt` callback, and it only reads process.env.

import NextAuth from "next-auth";
import type { JWT } from "next-auth/jwt";
import type { Session } from "next-auth";

import authConfig, { CLAIM_TTL_SECONDS, claimsAreStale } from "@/auth.config";
import { AUTH_ERRORS, requireUser } from "@/lib/authz";
import { getUserById } from "@/lib/queries/users";

type JwtParams = { token: JWT; user?: unknown; trigger?: string };
type JwtCallback = (params: JwtParams) => Promise<JWT | null>;

const mockGetUserById = getUserById as jest.Mock;

const nowSeconds = () => Math.floor(Date.now() / 1000);

function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 11,
    institutionId: 7,
    institutionSlug: "butterfly-house",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "ADMIN",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

/** A token as it exists on a request after sign-in, `freshAt` seconds of age ago. */
function tokenAged(ageSeconds: number, overrides: Partial<JWT> = {}): JWT {
  return {
    sub: "11",
    name: "Ada Lovelace",
    email: "ada@example.com",
    role: "ADMIN",
    institutionId: 7,
    institutionSlug: "butterfly-house",
    freshAt: nowSeconds() - ageSeconds,
    ...overrides,
  } as JWT;
}

async function getJwtCallback(): Promise<JwtCallback> {
  await import("@/auth");
  const config = (NextAuth as unknown as jest.Mock).mock.calls[0][0] as {
    callbacks: { jwt: JwtCallback };
  };
  return config.callbacks.jwt;
}

describe("jwt claim revalidation", () => {
  let jwt: JwtCallback;

  beforeAll(async () => {
    jwt = await getJwtCallback();
  });

  beforeEach(() => {
    mockGetUserById.mockReset();
  });

  it("stamps the claims and a freshness marker at sign-in without reading the database", async () => {
    const result = await jwt({
      token: { sub: "11", name: "Ada Lovelace", email: "ada@example.com" } as JWT,
      user: { role: "ADMIN", institutionId: 7, institutionSlug: "butterfly-house" },
      trigger: "signIn",
    });

    expect(result).toMatchObject({
      role: "ADMIN",
      institutionId: 7,
      institutionSlug: "butterfly-house",
    });
    expect(result?.freshAt).toBeGreaterThanOrEqual(nowSeconds() - 1);
    expect(mockGetUserById).not.toHaveBeenCalled();
  });

  it("leaves a token inside the freshness window untouched", async () => {
    const token = tokenAged(0);

    await expect(jwt({ token })).resolves.toBe(token);
    expect(mockGetUserById).not.toHaveBeenCalled();
  });

  it("re-reads a stale token and normalizes a legacy database role", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ role: "user" }));
    const token = tokenAged(120);

    const result = await jwt({ token });

    expect(mockGetUserById).toHaveBeenCalledWith(11);
    // The DB default "user" must not reach the session: requireUser rejects it.
    expect(result?.role).toBe("EMPLOYEE");
    expect(result?.freshAt).toBeGreaterThanOrEqual(nowSeconds() - 1);
  });

  it("kills the session when the user row is gone", async () => {
    mockGetUserById.mockResolvedValue(null);

    await expect(jwt({ token: tokenAged(120) })).resolves.toBeNull();
  });

  it("picks up a demotion", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ role: "EMPLOYEE" }));

    await expect(jwt({ token: tokenAged(120, { role: "ADMIN" }) })).resolves.toMatchObject({
      role: "EMPLOYEE",
    });
  });

  it("picks up a renamed institution slug", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ institutionSlug: "new-slug" }));

    await expect(jwt({ token: tokenAged(120) })).resolves.toMatchObject({
      institutionSlug: "new-slug",
    });
  });

  it("clears the slug claim when the row has none", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ institutionSlug: null }));

    const result = await jwt({ token: tokenAged(120) });

    expect(result?.institutionSlug).toBeUndefined();
  });

  it("picks up a move to another institution", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ institutionId: 42 }));

    await expect(jwt({ token: tokenAged(120) })).resolves.toMatchObject({ institutionId: 42 });
  });

  it("picks up a renamed user, which is what gets persisted as release_events.released_by", async () => {
    mockGetUserById.mockResolvedValue(dbRow({ name: "Renamed Person" }));

    await expect(jwt({ token: tokenAged(120) })).resolves.toMatchObject({
      name: "Renamed Person",
    });
  });

  it("refreshes a token minted before this claim existed instead of killing it", async () => {
    mockGetUserById.mockResolvedValue(dbRow());
    const token = tokenAged(0, { freshAt: undefined });

    const result = await jwt({ token });

    expect(mockGetUserById).toHaveBeenCalledWith(11);
    expect(result).not.toBeNull();
    expect(result?.freshAt).toBeGreaterThanOrEqual(nowSeconds() - 1);
  });

  it("rejects a token with no subject without reading the database", async () => {
    await expect(jwt({ token: tokenAged(120, { sub: undefined }) })).resolves.toBeNull();
    expect(mockGetUserById).not.toHaveBeenCalled();
  });

  it("keeps the user signed in when the database read fails", async () => {
    mockGetUserById.mockRejectedValue(new Error("connection refused"));
    const token = tokenAged(120);

    // Throwing here would make @auth/core treat the JWT as broken and clear the cookie,
    // signing out every user for the duration of an outage.
    await expect(jwt({ token })).resolves.toBe(token);
  });

  it("does not extend the freshness window when the database read fails", async () => {
    mockGetUserById.mockRejectedValue(new Error("connection refused"));
    const freshAt = nowSeconds() - 120;

    const result = await jwt({ token: tokenAged(120, { freshAt }) });

    // The marker must not move: the claims were never verified, so the authority they
    // carry has to stay expired rather than be renewed by the failure.
    expect(result?.freshAt).toBe(freshAt);
    expect(claimsAreStale(result?.freshAt)).toBe(true);
  });
});

describe("claimsAreStale", () => {
  it("treats a token inside the window as fresh", () => {
    expect(claimsAreStale(nowSeconds())).toBe(false);
  });

  it("treats a token at the window boundary as stale", () => {
    expect(claimsAreStale(nowSeconds() - CLAIM_TTL_SECONDS)).toBe(true);
  });

  it("treats an unstamped token as stale, since Edge cannot prove it fresh", () => {
    expect(claimsAreStale(undefined)).toBe(true);
  });
});

describe("expired authority is denied, not extended", () => {
  const sessionCallback = authConfig.callbacks.session;

  function sessionFor(token: JWT): Session {
    return sessionCallback({
      session: { user: {} } as Session,
      token,
    } as Parameters<typeof sessionCallback>[0]) as Session;
  }

  it("leaves a fresh session usable", () => {
    const session = sessionFor(tokenAged(0));

    expect(session.user.claimsStale).toBeUndefined();
    expect(requireUser(session)).toMatchObject({ role: "ADMIN", institutionId: 7 });
  });

  it("marks an expired session's claims unverified and denies protected operations", () => {
    const session = sessionFor(tokenAged(120));

    expect(session.user.claimsStale).toBe(true);
    // The claims are still on the session — the browser session survives the outage —
    // but they no longer satisfy the guard every service routes through.
    expect(session.user.role).toBe("ADMIN");
    expect(() => requireUser(session)).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });
});
