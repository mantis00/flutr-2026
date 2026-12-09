import {
  requireUser,
  normalizeRole,
  AUTH_ERRORS,
  canAssignRole,
  canCreateInstitution,
  canCreateRelease,
  canCrossTenant,
  canDeleteShipment,
  canDeleteUser,
  canEditInventory,
  canEditReleased,
  canManageGlobalButterflies,
  canManageInstitutionProfile,
  canManageSpeciesOverrides,
  canManageSuppliers,
  canManageUsers,
  canModifyUser,
  canReadShipment,
  canReadSpecies,
  canReadSuppliers,
  canViewDashboard,
  canViewInventory,
  canWriteShipment,
  type UserRole,
} from "@/lib/authz";
import { hasPermission } from "@/lib/permissions";
import type { Session } from "next-auth";

function makeSession(
  overrides: Partial<{ id: string; role: string; institutionId: number | null }>,
): Session {
  const { id = "1", role = "EMPLOYEE", institutionId = 1 } = overrides;
  return {
    expires: new Date(Date.now() + 1000 * 60 * 60).toISOString(),
    user: { id, role, institutionId } as Session["user"],
  };
}

describe("requireUser", () => {
  it("accepts EMPLOYEE role", () => {
    const user = requireUser(makeSession({ role: "EMPLOYEE" }));
    expect(user.role).toBe("EMPLOYEE");
  });

  it("accepts ADMIN role", () => {
    const user = requireUser(makeSession({ role: "ADMIN" }));
    expect(user.role).toBe("ADMIN");
  });

  it("accepts SUPERUSER role", () => {
    const user = requireUser(makeSession({ role: "SUPERUSER" }));
    expect(user.role).toBe("SUPERUSER");
  });

  it("rejects legacy 'user' role (DB default — must be normalized before JWT is issued)", () => {
    expect(() => requireUser(makeSession({ role: "user" }))).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });

  it("rejects unknown roles", () => {
    expect(() => requireUser(makeSession({ role: "unknown" }))).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });

  it("throws UNAUTHORIZED when session is null", () => {
    expect(() => requireUser(null)).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });

  it("throws UNAUTHORIZED when id is missing", () => {
    const session = makeSession({});
    (session.user as unknown as Record<string, unknown>).id = undefined;
    expect(() => requireUser(session)).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });

  it("normalizes institutionId to null when not provided", () => {
    const user = requireUser(makeSession({ institutionId: null }));
    expect(user.institutionId).toBeNull();
  });

  it("rejects invalid institutionId (zero)", () => {
    const session = makeSession({});
    (session.user as unknown as Record<string, unknown>).institutionId = 0;
    expect(() => requireUser(session)).toThrow(AUTH_ERRORS.UNAUTHORIZED);
  });
});

describe("normalizeRole", () => {
  it("maps 'user' (DB default) to EMPLOYEE", () => {
    expect(normalizeRole("user")).toBe("EMPLOYEE");
  });

  it("maps 'EMPLOYEE' to EMPLOYEE", () => {
    expect(normalizeRole("EMPLOYEE")).toBe("EMPLOYEE");
  });

  it("keeps ADMIN as ADMIN", () => {
    expect(normalizeRole("ADMIN")).toBe("ADMIN");
  });

  it("keeps SUPERUSER as SUPERUSER", () => {
    expect(normalizeRole("SUPERUSER")).toBe("SUPERUSER");
  });

  it("maps unknown/arbitrary roles to EMPLOYEE", () => {
    expect(normalizeRole("unknown")).toBe("EMPLOYEE");
    expect(normalizeRole("")).toBe("EMPLOYEE");
  });
});

describe("shipment deletion permission", () => {
  it.each([
    ["ADMIN", true],
    ["SUPERUSER", true],
    ["EMPLOYEE", false],
  ] as const)("grants DELETE_SHIPMENT to %s: %s", (role, allowed) => {
    const user = requireUser(makeSession({ role }));

    expect(hasPermission(role, "DELETE_SHIPMENT")).toBe(allowed);
    expect(canDeleteShipment(user)).toBe(allowed);
  });

  it("preserves EMPLOYEE shipment creation without granting deletion", () => {
    const user = requireUser(makeSession({ role: "EMPLOYEE" }));

    expect(canWriteShipment(user)).toBe(true);
    expect(canDeleteShipment(user)).toBe(false);
  });

  it("does not grant shipment deletion to unknown roles", () => {
    expect(hasPermission("unknown", "DELETE_SHIPMENT")).toBe(false);
  });
});

describe("manual Released permission", () => {
  it.each(["EMPLOYEE", "ADMIN", "SUPERUSER"] as const)("grants EDIT_RELEASED to %s", (role) => {
    const user = requireUser(makeSession({ role }));

    expect(hasPermission(role, "EDIT_RELEASED")).toBe(true);
    expect(canEditReleased(user)).toBe(true);
  });

  it("does not grant EDIT_RELEASED to unknown roles", () => {
    expect(hasPermission("unknown", "EDIT_RELEASED")).toBe(false);
  });
});

describe("permission wrappers", () => {
  const checks = {
    canViewDashboard,
    canReadShipment,
    canWriteShipment,
    canCreateRelease,
    canViewInventory,
    canEditInventory,
    canReadSuppliers,
    canManageSuppliers,
    canReadSpecies,
    canManageSpeciesOverrides,
    canManageInstitutionProfile,
    canCreateInstitution,
    canManageGlobalButterflies,
    canCrossTenant,
    canManageUsers,
  } as const;

  // Columns: EMPLOYEE, ADMIN, SUPERUSER.
  const expected: Record<keyof typeof checks, [boolean, boolean, boolean]> = {
    canViewDashboard: [true, true, true],
    canReadShipment: [true, true, true],
    canWriteShipment: [true, true, true],
    canCreateRelease: [true, true, true],
    canViewInventory: [false, true, true],
    canEditInventory: [false, true, true],
    canReadSuppliers: [true, true, true],
    canManageSuppliers: [false, true, true],
    canReadSpecies: [true, true, true],
    canManageSpeciesOverrides: [true, true, true],
    canManageInstitutionProfile: [false, true, true],
    canCreateInstitution: [false, false, true],
    canManageGlobalButterflies: [false, false, true],
    canCrossTenant: [false, false, true],
    canManageUsers: [false, true, true],
  };

  const roles: UserRole[] = ["EMPLOYEE", "ADMIN", "SUPERUSER"];

  it.each(Object.keys(checks) as (keyof typeof checks)[])("%s matches the policy", (name) => {
    const results = roles.map((role) => checks[name](requireUser(makeSession({ role }))));
    expect(results).toEqual(expected[name]);
  });
});

describe("user management", () => {
  const admin = requireUser(makeSession({ id: "1", role: "ADMIN", institutionId: 1 }));
  const superuser = requireUser(makeSession({ id: "9", role: "SUPERUSER", institutionId: null }));
  const employee = requireUser(makeSession({ id: "2", role: "EMPLOYEE", institutionId: 1 }));

  const target = (
    overrides: Partial<{ id: number; role: string; institutionId: number }> = {},
  ) => ({
    id: 5,
    role: "EMPLOYEE",
    institutionId: 1,
    ...overrides,
  });

  describe("canModifyUser", () => {
    it("refuses a caller without MANAGE_USERS", () => {
      expect(canModifyUser(employee, target())).toBe(false);
    });

    it("allows an ADMIN to modify users in their own institution at or below their rank", () => {
      expect(canModifyUser(admin, target())).toBe(true);
      expect(canModifyUser(admin, target({ role: "ADMIN" }))).toBe(true);
      expect(canModifyUser(admin, target({ role: "SUPERUSER" }))).toBe(false);
    });

    it("blocks an ADMIN from reaching into another institution", () => {
      expect(canModifyUser(admin, target({ institutionId: 2 }))).toBe(false);
    });

    it("lets a SUPERUSER modify users in any institution", () => {
      expect(canModifyUser(superuser, target({ institutionId: 2 }))).toBe(true);
      expect(canModifyUser(superuser, target({ role: "SUPERUSER", institutionId: 2 }))).toBe(true);
    });
  });

  describe("canAssignRole", () => {
    it("refuses a caller without MANAGE_USERS", () => {
      expect(canAssignRole(employee, "EMPLOYEE")).toBe(false);
    });

    it("refuses a role above the caller's own", () => {
      expect(canAssignRole(admin, "SUPERUSER")).toBe(false);
      expect(canAssignRole(admin, "ADMIN")).toBe(true);
      expect(canAssignRole(superuser, "SUPERUSER")).toBe(true);
    });

    it("applies cross-tenant and rank checks to the target when one is given", () => {
      expect(canAssignRole(admin, "ADMIN", target())).toBe(true);
      expect(canAssignRole(admin, "ADMIN", target({ institutionId: 2 }))).toBe(false);
      expect(canAssignRole(admin, "ADMIN", target({ role: "SUPERUSER" }))).toBe(false);
      expect(canAssignRole(superuser, "ADMIN", target({ institutionId: 2 }))).toBe(true);
    });
  });

  describe("canDeleteUser", () => {
    it("refuses a caller without MANAGE_USERS", () => {
      expect(canDeleteUser(employee, target())).toBe(false);
    });

    it("refuses self-deletion even for a SUPERUSER", () => {
      expect(canDeleteUser(admin, target({ id: 1 }))).toBe(false);
      expect(canDeleteUser(superuser, target({ id: 9, institutionId: 2 }))).toBe(false);
    });

    it("requires strictly higher rank, unlike canModifyUser", () => {
      expect(canDeleteUser(admin, target())).toBe(true);
      expect(canDeleteUser(admin, target({ role: "ADMIN" }))).toBe(false);
      expect(canDeleteUser(superuser, target({ role: "ADMIN" }))).toBe(true);
      expect(canDeleteUser(superuser, target({ role: "SUPERUSER" }))).toBe(false);
    });

    it("blocks an ADMIN from deleting outside their institution", () => {
      expect(canDeleteUser(admin, target({ institutionId: 2 }))).toBe(false);
    });
  });
});
