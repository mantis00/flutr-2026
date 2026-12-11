// src/__test__/middleware.test.ts
//
// The middleware imports `next-auth` (ESM) at module load. Jest can't parse that,
// so we mock it to return a pass-through `auth` wrapper. Tests exercise
// `handleAuthorizedRequest` directly with a pre-populated `req.auth`.
jest.mock("next-auth", () => {
  type ReqHandler = (req: unknown) => unknown;
  const NextAuth = () => ({
    auth: (handler: ReqHandler) => handler,
  });
  return { __esModule: true, default: NextAuth };
});

import type { NextAuthRequest } from "next-auth";
import { handleAuthorizedRequest, config } from "@/middleware";

type SessionUser = {
  role: "EMPLOYEE" | "ADMIN" | "SUPERUSER";
  institutionSlug?: string;
  id: string;
  claimsStale?: boolean;
};

function makeRequest(pathname: string, user?: SessionUser): NextAuthRequest {
  return {
    nextUrl: {
      pathname,
      clone: () => new URL(pathname, "http://localhost"),
    },
    auth: user ? ({ user } as NextAuthRequest["auth"]) : null,
  } as unknown as NextAuthRequest;
}

function makeUser(role: "EMPLOYEE" | "ADMIN" | "SUPERUSER", institutionSlug?: string): SessionUser {
  return {
    id: "1",
    role,
    ...(institutionSlug !== undefined ? { institutionSlug } : {}),
  };
}

describe("middleware", () => {
  describe("config.matcher", () => {
    it("is defined", () => {
      expect(config.matcher).toBeDefined();
      expect(config.matcher).toHaveLength(1);
    });

    it("matches actual admin route segments", () => {
      expect(config.matcher[0]).toBe(
        "/:institution/(dashboard|organization|shipments|butterflies)/:path*",
      );
    });
  });

  it("redirects unauthenticated users to /login", () => {
    const response = handleAuthorizedRequest(makeRequest("/monarch-house/dashboard"));

    expect(response.headers.get("location")).toContain("/login");
  });

  it("allows EMPLOYEE users on permitted routes in their own institution", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/shipments", makeUser("EMPLOYEE", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows EMPLOYEE users on organization route (view only)", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/organization", makeUser("EMPLOYEE", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows ADMIN users on shipments route in their own institution", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/shipments", makeUser("ADMIN", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows ADMIN users on organization route", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/organization", makeUser("ADMIN", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows EMPLOYEE to access shipments/add (has CREATE_SHIPMENT)", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/shipments/add", makeUser("EMPLOYEE", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows EMPLOYEE on butterflies route (has CHANGE_BUTTERFLY)", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/butterflies", makeUser("EMPLOYEE", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("allows ADMIN on butterflies route", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/butterflies", makeUser("ADMIN", "monarch-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("blocks users from accessing another institution's butterflies route", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/butterflies", makeUser("EMPLOYEE", "other-house")),
    );

    expect(response.headers.get("location")).toContain("/unauthorized");
  });

  it("blocks users from accessing another institution", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/dashboard", makeUser("EMPLOYEE", "other-house")),
    );

    expect(response.headers.get("location")).toContain("/unauthorized");
  });

  it("allows SUPERUSER across institutions", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/dashboard", makeUser("SUPERUSER", "other-house")),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects to /unauthorized for a role outside the supported set", () => {
    const req = makeRequest("/monarch-house/dashboard", {
      id: "1",
      role: "VIEWER" as unknown as SessionUser["role"],
      institutionSlug: "monarch-house",
    });

    expect(handleAuthorizedRequest(req).headers.get("location")).toContain("/unauthorized");
  });

  it("accepts a lower-case stored role, which is upper-cased before the check", () => {
    const req = makeRequest("/monarch-house/dashboard", {
      id: "1",
      role: "admin" as unknown as SessionUser["role"],
      institutionSlug: "monarch-house",
    });

    expect(handleAuthorizedRequest(req).headers.get("location")).toBeNull();
  });

  it("defers to the Node boundary instead of redirecting on claims it cannot revalidate", () => {
    // A renamed slug, a demotion or a move leaves the Edge copy of the claims wrong, and a
    // bare `auth()` never writes the refreshed cookie back — so enforcing a mismatch here
    // would be permanent. The `(tenant)` layout and the services decide on refreshed rows.
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/dashboard", {
        ...makeUser("EMPLOYEE", "renamed-house"),
        claimsStale: true,
      }),
    );

    expect(response.headers.get("location")).toBeNull();
  });

  it("redirects to /unauthorized when non-superuser has no institution slug", () => {
    const response = handleAuthorizedRequest(
      makeRequest("/monarch-house/dashboard", makeUser("EMPLOYEE")),
    );

    expect(response.headers.get("location")).toContain("/unauthorized");
  });
});
