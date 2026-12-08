// Every current role holds the section and subsection permissions the middleware checks,
// so those two guards are only reachable with `hasPermission` stubbed. They are the
// backstop for the admin UI: if the permission matrix ever narrows, these must still redirect.
jest.mock("next-auth", () => {
  type ReqHandler = (req: unknown) => unknown;
  const NextAuth = () => ({ auth: (handler: ReqHandler) => handler });
  return { __esModule: true, default: NextAuth };
});

jest.mock("@/lib/permissions", () => {
  const actual = jest.requireActual("@/lib/permissions");
  return { ...actual, hasPermission: jest.fn() };
});

import type { NextAuthRequest } from "next-auth";

import { hasPermission } from "@/lib/permissions";
import { handleAuthorizedRequest } from "@/middleware";

const mockHasPermission = hasPermission as jest.Mock;

function request(pathname: string, role = "EMPLOYEE", institutionSlug = "monarch-house") {
  return {
    nextUrl: { pathname, clone: () => new URL(pathname, "http://localhost") },
    auth: { user: { id: "1", role, institutionSlug } },
  } as unknown as NextAuthRequest;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("middleware permission guards", () => {
  it("redirects to /unauthorized when a subsection permission is missing", () => {
    mockHasPermission.mockReturnValue(false);

    const response = handleAuthorizedRequest(request("/monarch-house/shipments/add"));

    expect(response.headers.get("location")).toContain("/unauthorized");
    expect(mockHasPermission).toHaveBeenCalledWith("EMPLOYEE", "CREATE_SHIPMENT");
  });

  it("redirects to /unauthorized when a section permission is missing", () => {
    // Subsection check passes; the section check is the one that refuses.
    mockHasPermission.mockImplementation(
      (_role: string, permission: string) => permission === "CREATE_SHIPMENT",
    );

    const response = handleAuthorizedRequest(request("/monarch-house/shipments/add"));

    expect(response.headers.get("location")).toContain("/unauthorized");
    expect(mockHasPermission).toHaveBeenCalledWith("EMPLOYEE", "VIEW_SHIPMENTS");
  });

  it("lets the request through once both checks pass", () => {
    mockHasPermission.mockReturnValue(true);

    const response = handleAuthorizedRequest(request("/monarch-house/shipments/add"));

    expect(response.headers.get("location")).toBeNull();
  });

  it("skips the subsection check for a path that has no mapped subsection", () => {
    mockHasPermission.mockReturnValue(true);

    handleAuthorizedRequest(request("/monarch-house/shipments/42"));

    expect(mockHasPermission).toHaveBeenCalledTimes(1);
    expect(mockHasPermission).toHaveBeenCalledWith("EMPLOYEE", "VIEW_SHIPMENTS");
  });

  it("allows a section with no permission requirement", () => {
    const response = handleAuthorizedRequest(request("/monarch-house/unmapped-section"));

    expect(response.headers.get("location")).toBeNull();
    expect(mockHasPermission).not.toHaveBeenCalled();
  });
});
