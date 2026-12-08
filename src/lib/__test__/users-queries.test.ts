const mockSelect = jest.fn();
const mockReturning = jest.fn();
const mockValues = jest.fn((_payload: Record<string, unknown>) => ({
  returning: mockReturning,
}));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockUpdateWhere = jest.fn(() => ({ returning: mockReturning }));
const mockSet = jest.fn((_payload: Record<string, unknown>) => ({ where: mockUpdateWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));
const mockDeleteWhere = jest.fn(() => ({ returning: mockReturning }));
const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));

jest.mock("@/lib/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
  },
}));

jest.mock("bcrypt", () => ({
  hash: jest.fn(async (value: string) => `hashed:${value}`),
}));

import bcrypt from "bcrypt";
import { and, eq, ne } from "drizzle-orm";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import type { AuthenticatedUser, UserRole } from "@/lib/authz";
import {
  countUsersForTenant,
  createUser,
  deleteUserForTenant,
  emailExistsForTenant,
  getUserById,
  getUserByIdForTenant,
  listUsersForTenant,
  updateUserForTenant,
} from "@/lib/queries/users";
import { users } from "@/lib/schema";
import { TENANT_ERRORS } from "@/lib/tenant";

const TENANT_ID = 7;

function makeUser(role: UserRole, institutionId: number | null = TENANT_ID): AuthenticatedUser {
  return { id: "1", role, institutionId };
}

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReturning.mockResolvedValue([]);
});

describe("listUsersForTenant", () => {
  it("scopes the read to the tenant and sorts by name", async () => {
    const builder = nextRows([{ id: 1 }]);

    await expect(listUsersForTenant(TENANT_ID, makeUser("ADMIN"))).resolves.toEqual([{ id: 1 }]);
    expect(builder.where).toHaveBeenCalledWith(eq(users.institution_id, TENANT_ID));
    expect(builder.orderBy).toHaveBeenCalled();
  });

  it("filters out SUPERUSER accounts when asked", async () => {
    const builder = nextRows([]);

    await listUsersForTenant(TENANT_ID, makeUser("ADMIN"), { excludeSuperusers: true });

    expect(builder.where).toHaveBeenCalledWith(
      and(eq(users.institution_id, TENANT_ID), ne(users.role, "SUPERUSER")),
    );
  });

  it("refuses a cross-tenant read before it reaches the database", async () => {
    await expect(listUsersForTenant(8, makeUser("ADMIN"))).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
    expect(mockSelect).not.toHaveBeenCalled();
  });
});

describe("countUsersForTenant", () => {
  it("returns the counted rows", async () => {
    nextRows([{ count: 3 }]);
    await expect(countUsersForTenant(TENANT_ID)).resolves.toBe(3);
  });

  it("coerces a string count (postgres returns bigint as text)", async () => {
    nextRows([{ count: "12" }]);
    await expect(countUsersForTenant(TENANT_ID)).resolves.toBe(12);
  });

  it("falls back to 0 for a missing or unparseable count", async () => {
    nextRows([]);
    await expect(countUsersForTenant(TENANT_ID)).resolves.toBe(0);

    nextRows([{ count: "not-a-number" }]);
    await expect(countUsersForTenant(TENANT_ID)).resolves.toBe(0);
  });
});

describe("getUserById", () => {
  it("returns the row or null, never undefined", async () => {
    nextRows([{ id: 1 }]);
    await expect(getUserById(1)).resolves.toEqual({ id: 1 });

    nextRows([]);
    await expect(getUserById(1)).resolves.toBeNull();
  });
});

describe("getUserByIdForTenant", () => {
  it("combines the id with the tenant condition", async () => {
    const builder = nextRows([{ id: 2 }]);

    await expect(getUserByIdForTenant(2, TENANT_ID, makeUser("ADMIN"))).resolves.toEqual({ id: 2 });
    expect(builder.where).toHaveBeenCalledWith(
      and(eq(users.id, 2), eq(users.institution_id, TENANT_ID)),
    );
  });

  it("returns null for a user outside the tenant", async () => {
    nextRows([]);
    await expect(getUserByIdForTenant(2, TENANT_ID, makeUser("ADMIN"))).resolves.toBeNull();
  });
});

describe("emailExistsForTenant", () => {
  it("reports whether a row matched", async () => {
    nextRows([{ id: 1 }]);
    await expect(emailExistsForTenant(TENANT_ID, "a@b.c")).resolves.toBe(true);

    nextRows([]);
    await expect(emailExistsForTenant(TENANT_ID, "a@b.c")).resolves.toBe(false);
  });

  it("excludes the row being updated when an id is given", async () => {
    const builder = nextRows([]);

    await emailExistsForTenant(TENANT_ID, "a@b.c", 5);

    expect(builder.where).toHaveBeenCalledWith(
      and(eq(users.institution_id, TENANT_ID), eq(users.email, "a@b.c"), ne(users.id, 5)),
    );
  });
});

describe("createUser", () => {
  it("hashes the password and defaults the role to EMPLOYEE", async () => {
    mockReturning.mockResolvedValue([{ id: 3 }]);

    await expect(
      createUser(TENANT_ID, { name: "A", email: "a@b.c", password: "secret" }),
    ).resolves.toEqual({ id: 3 });

    expect(bcrypt.hash).toHaveBeenCalledWith("secret", 10);
    expect(mockValues).toHaveBeenCalledWith({
      institution_id: TENANT_ID,
      name: "A",
      email: "a@b.c",
      password_hash: "hashed:secret",
      role: "EMPLOYEE",
    });
  });

  it("never writes the plaintext password", async () => {
    mockReturning.mockResolvedValue([{ id: 3 }]);

    await createUser(TENANT_ID, { name: "A", email: "a@b.c", password: "secret", role: "ADMIN" });

    const written = mockValues.mock.calls[0][0];
    expect(Object.values(written)).not.toContain("secret");
    expect(written.role).toBe("ADMIN");
  });

  it("writes through a transaction when one is supplied", async () => {
    const txReturning = jest.fn().mockResolvedValue([{ id: 4 }]);
    const txValues = jest.fn(() => ({ returning: txReturning }));
    const tx = { insert: jest.fn(() => ({ values: txValues })) };

    await expect(
      createUser(TENANT_ID, { name: "A", email: "a@b.c", password: "pw" }, tx as never),
    ).resolves.toEqual({ id: 4 });
    expect(mockInsert).not.toHaveBeenCalled();
  });
});

describe("updateUserForTenant", () => {
  it("sets only the fields provided, always bumping updated_at", async () => {
    mockReturning.mockResolvedValue([{ id: 2 }]);

    await updateUserForTenant(2, TENANT_ID, makeUser("ADMIN"), { name: "New" });

    const payload = mockSet.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(["name", "updated_at"]);
    expect(payload.updated_at).toBeInstanceOf(Date);
  });

  it("hashes a new password instead of storing it", async () => {
    mockReturning.mockResolvedValue([{ id: 2 }]);

    await updateUserForTenant(2, TENANT_ID, makeUser("ADMIN"), {
      email: "new@b.c",
      role: "ADMIN",
      password: "secret",
    });

    const payload = mockSet.mock.calls[0][0];
    expect(payload.password_hash).toBe("hashed:secret");
    expect(payload).not.toHaveProperty("password");
    expect(payload.email).toBe("new@b.c");
    expect(payload.role).toBe("ADMIN");
  });

  it("returns null when no row in the tenant matched", async () => {
    mockReturning.mockResolvedValue([]);

    await expect(
      updateUserForTenant(2, TENANT_ID, makeUser("ADMIN"), { name: "New" }),
    ).resolves.toBeNull();
    expect(mockUpdateWhere).toHaveBeenCalledWith(
      and(eq(users.id, 2), eq(users.institution_id, TENANT_ID)),
    );
  });

  it("refuses a cross-tenant update before writing anything", async () => {
    await expect(updateUserForTenant(2, 8, makeUser("ADMIN"), { name: "New" })).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe("deleteUserForTenant", () => {
  it("reports whether a tenant-scoped row was removed", async () => {
    mockReturning.mockResolvedValue([{ id: 2 }]);
    await expect(deleteUserForTenant(2, TENANT_ID, makeUser("ADMIN"))).resolves.toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalledWith(
      and(eq(users.id, 2), eq(users.institution_id, TENANT_ID)),
    );

    mockReturning.mockResolvedValue([]);
    await expect(deleteUserForTenant(2, TENANT_ID, makeUser("ADMIN"))).resolves.toBe(false);
  });

  it("refuses a cross-tenant delete before writing anything", async () => {
    await expect(deleteUserForTenant(2, 8, makeUser("ADMIN"))).rejects.toThrow(
      TENANT_ERRORS.FORBIDDEN_CROSS_TENANT_ACCESS,
    );
    expect(mockDelete).not.toHaveBeenCalled();
  });
});
