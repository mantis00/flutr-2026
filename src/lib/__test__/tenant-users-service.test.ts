jest.mock("@/auth", () => ({ auth: jest.fn() }));

jest.mock("@/lib/tenant", () => ({ resolveTenantBySlug: jest.fn() }));

jest.mock("@/lib/queries/users", () => ({
  listUsersForTenant: jest.fn(),
  createUser: jest.fn(),
  updateUserForTenant: jest.fn(),
  deleteUserForTenant: jest.fn(),
  getUserByIdForTenant: jest.fn(),
  countUsersForTenant: jest.fn(),
}));

jest.mock("@/lib/queries/institution", () => ({ updateInstitutionById: jest.fn() }));

import { auth } from "@/auth";
import { getUserByIdForTenant, updateUserForTenant } from "@/lib/queries/users";
import { updateTenantUser } from "@/lib/services/tenant-users";
import { resolveTenantBySlug } from "@/lib/tenant";

const mockAuth = auth as jest.Mock;
const mockResolveTenantBySlug = resolveTenantBySlug as jest.Mock;
const mockGetUserByIdForTenant = getUserByIdForTenant as jest.Mock;
const mockUpdateUserForTenant = updateUserForTenant as jest.Mock;

const TENANT_ID = 7;
const SLUG = "butterfly-house";

const admin = { id: "1", role: "ADMIN", institutionId: TENANT_ID };
const superuser = { id: "9", role: "SUPERUSER", institutionId: TENANT_ID };

function target(overrides: Record<string, unknown> = {}) {
  return {
    id: 2,
    institutionId: TENANT_ID,
    name: "Grace Hopper",
    email: "grace@example.com",
    role: "EMPLOYEE",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  };
}

function signedInAs(user: Record<string, unknown>) {
  mockAuth.mockResolvedValueOnce({
    user,
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
  mockResolveTenantBySlug.mockResolvedValueOnce(TENANT_ID);
}

describe("updateTenantUser role assignment", () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it("refuses an ADMIN promoting someone to SUPERUSER", async () => {
    signedInAs(admin);
    mockGetUserByIdForTenant.mockResolvedValueOnce(target());

    await expect(updateTenantUser({ slug: SLUG, userId: 2, role: "SUPERUSER" })).rejects.toThrow(
      "FORBIDDEN",
    );
    expect(mockUpdateUserForTenant).not.toHaveBeenCalled();
  });

  it("refuses an ADMIN promoting themselves to SUPERUSER", async () => {
    signedInAs(admin);
    mockGetUserByIdForTenant.mockResolvedValueOnce(target({ id: 1, role: "ADMIN" }));

    await expect(updateTenantUser({ slug: SLUG, userId: 1, role: "SUPERUSER" })).rejects.toThrow(
      "FORBIDDEN",
    );
    expect(mockUpdateUserForTenant).not.toHaveBeenCalled();
  });

  it("allows an ADMIN to assign a role at or below their own", async () => {
    signedInAs(admin);
    mockGetUserByIdForTenant.mockResolvedValueOnce(target());
    mockUpdateUserForTenant.mockResolvedValueOnce(target({ role: "ADMIN" }));

    await expect(updateTenantUser({ slug: SLUG, userId: 2, role: "ADMIN" })).resolves.toMatchObject(
      { role: "ADMIN" },
    );
    expect(mockUpdateUserForTenant).toHaveBeenCalledWith(2, TENANT_ID, admin, { role: "ADMIN" });
  });

  it("allows a SUPERUSER to assign SUPERUSER", async () => {
    signedInAs(superuser);
    mockGetUserByIdForTenant.mockResolvedValueOnce(target());
    mockUpdateUserForTenant.mockResolvedValueOnce(target({ role: "SUPERUSER" }));

    await expect(
      updateTenantUser({ slug: SLUG, userId: 2, role: "SUPERUSER" }),
    ).resolves.toMatchObject({ role: "SUPERUSER" });
  });

  it("leaves a role-free update alone", async () => {
    signedInAs(admin);
    mockGetUserByIdForTenant.mockResolvedValueOnce(target());
    mockUpdateUserForTenant.mockResolvedValueOnce(target({ name: "Renamed" }));

    await expect(
      updateTenantUser({ slug: SLUG, userId: 2, name: "Renamed" }),
    ).resolves.toMatchObject({ name: "Renamed" });
    expect(mockUpdateUserForTenant).toHaveBeenCalledWith(2, TENANT_ID, admin, { name: "Renamed" });
  });

  it("returns null for a user outside the tenant without checking the role", async () => {
    signedInAs(admin);
    mockGetUserByIdForTenant.mockResolvedValueOnce(null);

    await expect(
      updateTenantUser({ slug: SLUG, userId: 999, role: "SUPERUSER" }),
    ).resolves.toBeNull();
    expect(mockUpdateUserForTenant).not.toHaveBeenCalled();
  });
});
