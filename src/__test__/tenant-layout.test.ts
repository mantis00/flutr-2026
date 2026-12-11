/**
 * Middleware compares a tenant claim it cannot revalidate on Edge, so it defers to this
 * layout once the claim is past its freshness window. These tests pin the layout's own
 * tenant check: it runs on refreshed claims, so a renamed institution converges on the
 * current slug instead of dead-ending at /unauthorized.
 */

const redirectError = (to: string) => {
  const error = new Error(`NEXT_REDIRECT:${to}`);
  (error as Error & { to: string }).to = to;
  return error;
};

jest.mock("next/navigation", () => ({
  redirect: jest.fn((to: string) => {
    throw redirectError(to);
  }),
}));

jest.mock("@/auth", () => ({ auth: jest.fn() }));

jest.mock("@/components/platform/layout/tenant/tenant-header", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/platform/layout/tenant/tenant-sidebar", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("@/components/platform/layout/tenant/tenant-footer", () => ({
  __esModule: true,
  default: () => null,
}));

import { auth } from "@/auth";
import TenantLayout from "@/app/[institution]/(tenant)/layout";

const authMock = auth as unknown as jest.Mock;

const CHILDREN = "TENANT-CONTENT";

function render(slug: string) {
  return TenantLayout({
    children: CHILDREN,
    params: Promise.resolve({ institution: slug }),
  });
}

async function redirectTarget(slug: string) {
  try {
    await render(slug);
  } catch (error) {
    return (error as Error & { to?: string }).to;
  }
  return null;
}

beforeEach(() => {
  authMock.mockReset();
});

describe("tenant layout authorization", () => {
  it("renders the shell for a member of the institution in the URL", async () => {
    authMock.mockResolvedValue({
      user: { id: "7", role: "ADMIN", institutionId: 1, institutionSlug: "monarch-house" },
    });

    await expect(render("monarch-house")).resolves.toBeTruthy();
  });

  it("sends a signed-out visitor to the login page", async () => {
    authMock.mockResolvedValue(null);

    await expect(redirectTarget("monarch-house")).resolves.toBe("/login");
  });

  it("denies a session whose claims are past their freshness window", async () => {
    authMock.mockResolvedValue({
      user: {
        id: "7",
        role: "ADMIN",
        institutionId: 1,
        institutionSlug: "monarch-house",
        claimsStale: true,
      },
    });

    await expect(redirectTarget("monarch-house")).resolves.toBe("/login");
  });

  it("moves a user whose institution slug was renamed onto the current slug", async () => {
    authMock.mockResolvedValue({
      user: { id: "7", role: "EMPLOYEE", institutionId: 1, institutionSlug: "renamed-house" },
    });

    await expect(redirectTarget("monarch-house")).resolves.toBe("/renamed-house/dashboard");
  });

  it("refuses a user with no institution of their own", async () => {
    authMock.mockResolvedValue({ user: { id: "7", role: "EMPLOYEE", institutionId: 1 } });

    await expect(redirectTarget("monarch-house")).resolves.toBe("/unauthorized");
  });

  it("lets a superuser into any institution", async () => {
    authMock.mockResolvedValue({
      user: { id: "1", role: "SUPERUSER", institutionId: 1, institutionSlug: "platform" },
    });

    await expect(render("monarch-house")).resolves.toBeTruthy();
  });
});
