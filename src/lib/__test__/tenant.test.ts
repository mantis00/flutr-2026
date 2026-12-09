const mockSelect = jest.fn();

jest.mock("@/lib/db", () => ({
  db: { select: mockSelect },
}));

import { eq } from "drizzle-orm";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import type { AuthenticatedUser, UserRole } from "@/lib/authz";
import { institutions, users } from "@/lib/schema";
import {
  TENANT_ERRORS,
  ensureTenantExists,
  handleTenantError,
  resolveTenantBySlug,
  resolveTenantId,
  tenantCondition,
} from "@/lib/tenant";

const TENANT_ID = 7;

function makeUser(role: UserRole, institutionId: number | null = TENANT_ID): AuthenticatedUser {
  return { id: "1", role, institutionId };
}

function mockRows<T>(rows: T[]) {
  mockSelect.mockReturnValueOnce(createThenableQuery(rows));
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("tenantCondition", () => {
  it("scopes a tenant user to their own institution, ignoring the requested column value", () => {
    expect(tenantCondition(makeUser("EMPLOYEE"), users.institution_id)).toEqual(
      eq(users.institution_id, TENANT_ID),
    );
  });

  it("accepts a target that matches the user's own institution", () => {
    expect(tenantCondition(makeUser("ADMIN"), users.institution_id, TENANT_ID)).toEqual(
      eq(users.institution_id, TENANT_ID),
    );
  });

  it("refuses a tenant user asking for another institution", () => {
    expect(() => tenantCondition(makeUser("ADMIN"), users.institution_id, 8)).toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
  });

  it("refuses a non-positive or unparseable target for anyone, SUPERUSER included", () => {
    for (const user of [makeUser("ADMIN"), makeUser("SUPERUSER", null)]) {
      expect(() => tenantCondition(user, users.institution_id, 0)).toThrow(
        TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
      );
      expect(() => tenantCondition(user, users.institution_id, -1)).toThrow(
        TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
      );
      expect(() => tenantCondition(user, users.institution_id, Number.NaN)).toThrow(
        TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
      );
    }
  });

  it("refuses a tenant user with no institution attached", () => {
    expect(() => tenantCondition(makeUser("ADMIN", null), users.institution_id)).toThrow(
      TENANT_ERRORS.TENANT_REQUIRED_NON_PLATFORM,
    );
  });

  it("returns no restriction for a SUPERUSER reading across tenants", () => {
    expect(tenantCondition(makeUser("SUPERUSER", null), users.institution_id)).toBeUndefined();
  });

  it("narrows a SUPERUSER read to a single institution when one is named", () => {
    expect(tenantCondition(makeUser("SUPERUSER", null), users.institution_id, 8)).toEqual(
      eq(users.institution_id, 8),
    );
  });
});

describe("resolveTenantId", () => {
  it("returns the caller's own institution when none is requested", () => {
    expect(resolveTenantId(makeUser("ADMIN"))).toBe(TENANT_ID);
  });

  it("accepts a request for the caller's own institution", () => {
    expect(resolveTenantId(makeUser("EMPLOYEE"), TENANT_ID)).toBe(TENANT_ID);
  });

  it("refuses a write aimed at another institution", () => {
    expect(() => resolveTenantId(makeUser("ADMIN"), 8)).toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_WRITE,
    );
  });

  it("refuses an invalid requested id", () => {
    expect(() => resolveTenantId(makeUser("SUPERUSER", null), 0)).toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_WRITE,
    );
    expect(() => resolveTenantId(makeUser("SUPERUSER", null), Number.NaN)).toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_WRITE,
    );
  });

  it("requires a SUPERUSER to name the institution they are writing to", () => {
    expect(() => resolveTenantId(makeUser("SUPERUSER", null))).toThrow(
      TENANT_ERRORS.TENANT_REQUIRED_FOR_WRITE,
    );
    expect(resolveTenantId(makeUser("SUPERUSER", null), 8)).toBe(8);
  });

  it("refuses a tenant write from a user with no institution attached", () => {
    expect(() => resolveTenantId(makeUser("EMPLOYEE", null))).toThrow(
      TENANT_ERRORS.TENANT_REQUIRED_FOR_WRITE,
    );
  });
});

describe("ensureTenantExists", () => {
  it("resolves when the institution row is present", async () => {
    mockRows([{ id: TENANT_ID }]);
    await expect(ensureTenantExists(TENANT_ID)).resolves.toBeUndefined();
  });

  it("throws INSTITUTION_NOT_FOUND when no row comes back", async () => {
    mockRows([]);
    await expect(ensureTenantExists(TENANT_ID)).rejects.toThrow(
      TENANT_ERRORS.INSTITUTION_NOT_FOUND,
    );
  });

  it("rejects an invalid id without querying the database", async () => {
    await expect(ensureTenantExists(0)).rejects.toThrow(TENANT_ERRORS.INSTITUTION_NOT_FOUND);
    await expect(ensureTenantExists(Number.NaN)).rejects.toThrow(
      TENANT_ERRORS.INSTITUTION_NOT_FOUND,
    );
    expect(mockSelect).not.toHaveBeenCalled();
  });
});

describe("resolveTenantBySlug", () => {
  it("returns the institution id for a member of that institution", async () => {
    mockRows([{ id: TENANT_ID, slug: "butterfly-house" }]);
    await expect(resolveTenantBySlug(makeUser("EMPLOYEE"), "butterfly-house")).resolves.toBe(
      TENANT_ID,
    );
  });

  it("lets a SUPERUSER resolve any institution", async () => {
    mockRows([{ id: 99, slug: "other" }]);
    await expect(resolveTenantBySlug(makeUser("SUPERUSER", null), "other")).resolves.toBe(99);
  });

  it("refuses a tenant user resolving a slug that is not theirs", async () => {
    mockRows([{ id: 99, slug: "other" }]);
    await expect(resolveTenantBySlug(makeUser("ADMIN"), "other")).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
  });

  it("throws INSTITUTION_NOT_FOUND for an unknown slug", async () => {
    mockRows([]);
    await expect(resolveTenantBySlug(makeUser("ADMIN"), "nope")).rejects.toThrow(
      TENANT_ERRORS.INSTITUTION_NOT_FOUND,
    );
  });

  it("queries the institutions table by slug", async () => {
    const builder = createThenableQuery([{ id: TENANT_ID, slug: "butterfly-house" }]);
    mockSelect.mockReturnValueOnce(builder);

    await resolveTenantBySlug(makeUser("ADMIN"), "butterfly-house");

    expect(builder.from).toHaveBeenCalledWith(institutions);
    expect(builder.where).toHaveBeenCalledWith(eq(institutions.slug, "butterfly-house"));
    expect(builder.limit).toHaveBeenCalledWith(1);
  });
});

describe("handleTenantError", () => {
  it("maps every forbidden-class tenant error to 403", async () => {
    const forbiddenMessages = [
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_WRITE,
      TENANT_ERRORS.TENANT_REQUIRED_FOR_WRITE,
      TENANT_ERRORS.TENANT_REQUIRED_NON_PLATFORM,
    ];

    for (const message of forbiddenMessages) {
      const response = handleTenantError(new Error(message));
      expect(response?.status).toBe(403);
      await expect(response?.json()).resolves.toEqual({
        error: { code: "FORBIDDEN", message },
      });
    }
  });

  it("maps a missing institution to 404", async () => {
    const response = handleTenantError(new Error(TENANT_ERRORS.INSTITUTION_NOT_FOUND));
    expect(response?.status).toBe(404);
    await expect(response?.json()).resolves.toEqual({
      error: { code: "NOT_FOUND", message: TENANT_ERRORS.INSTITUTION_NOT_FOUND },
    });
  });

  it("returns null for anything it does not own, so the caller can keep unwinding", () => {
    expect(handleTenantError(new Error("boom"))).toBeNull();
    expect(handleTenantError("FORBIDDEN_CROSS_TENANT_ACCESS")).toBeNull();
    expect(handleTenantError(null)).toBeNull();
  });
});
