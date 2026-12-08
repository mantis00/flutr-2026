jest.mock("next-auth", () =>
  jest.fn(() => ({
    handlers: { GET: jest.fn(), POST: jest.fn() },
    auth: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  })),
);

// Keep the options so the credentials `authorize` callback can be exercised directly.
jest.mock("next-auth/providers/credentials", () => ({
  __esModule: true,
  default: jest.fn((options: unknown) => ({ id: "credentials", type: "credentials", options })),
}));

jest.mock("bcrypt", () => ({ compare: jest.fn() }));

const mockSelect = jest.fn();
jest.mock("@/lib/db", () => ({ db: { select: mockSelect } }));

jest.mock("@/auth.config", () => ({
  __esModule: true,
  default: { providers: [], session: { strategy: "jwt" } },
}));

import bcrypt from "bcrypt";
import Credentials from "next-auth/providers/credentials";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";

type Authorize = (credentials: Record<string, unknown>) => Promise<unknown>;

const mockCompare = bcrypt.compare as jest.Mock;

const dbRow = {
  id: 11,
  name: "Ada Lovelace",
  email: "ada@example.com",
  password_hash: "hash",
  role: "user",
  institution_id: 7,
  institution_slug: "butterfly-house",
};

async function getAuthorize(): Promise<Authorize> {
  await import("@/auth");
  const options = (Credentials as jest.Mock).mock.calls[0][0] as { authorize: Authorize };
  return options.authorize;
}

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

describe("credentials authorize", () => {
  let authorize: Authorize;

  beforeAll(async () => {
    authorize = await getAuthorize();
  });

  beforeEach(() => {
    mockSelect.mockReset();
    mockCompare.mockReset();
  });

  it("refuses a missing email or password without touching the database", async () => {
    await expect(authorize({ password: "pw" })).resolves.toBeNull();
    await expect(authorize({ email: "ada@example.com" })).resolves.toBeNull();
    await expect(authorize({ email: "", password: "" })).resolves.toBeNull();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("refuses an unknown email without comparing a password", async () => {
    nextRows([]);

    await expect(authorize({ email: "nobody@example.com", password: "pw" })).resolves.toBeNull();
    expect(mockCompare).not.toHaveBeenCalled();
  });

  it("refuses a wrong password", async () => {
    nextRows([dbRow]);
    mockCompare.mockResolvedValue(false);

    await expect(authorize({ email: dbRow.email, password: "wrong" })).resolves.toBeNull();
    expect(mockCompare).toHaveBeenCalledWith("wrong", "hash");
  });

  it("returns a session user with the role normalized and the id stringified", async () => {
    nextRows([dbRow]);
    mockCompare.mockResolvedValue(true);

    await expect(authorize({ email: dbRow.email, password: "pw" })).resolves.toEqual({
      id: "11",
      name: "Ada Lovelace",
      email: "ada@example.com",
      // The DB default "user" must not reach the JWT: requireUser rejects it.
      role: "EMPLOYEE",
      institutionId: 7,
      institutionSlug: "butterfly-house",
    });
  });

  it("keeps a stored ADMIN or SUPERUSER role as-is", async () => {
    mockCompare.mockResolvedValue(true);

    nextRows([{ ...dbRow, role: "ADMIN" }]);
    await expect(authorize({ email: dbRow.email, password: "pw" })).resolves.toMatchObject({
      role: "ADMIN",
    });

    nextRows([{ ...dbRow, role: "SUPERUSER" }]);
    await expect(authorize({ email: dbRow.email, password: "pw" })).resolves.toMatchObject({
      role: "SUPERUSER",
    });
  });

  it("drops a null institution slug rather than passing it through", async () => {
    nextRows([{ ...dbRow, institution_slug: null }]);
    mockCompare.mockResolvedValue(true);

    await expect(authorize({ email: dbRow.email, password: "pw" })).resolves.toMatchObject({
      institutionSlug: undefined,
    });
  });

  it("never returns the password hash", async () => {
    nextRows([dbRow]);
    mockCompare.mockResolvedValue(true);

    const user = (await authorize({ email: dbRow.email, password: "pw" })) as Record<
      string,
      unknown
    >;
    expect(Object.keys(user)).not.toContain("password_hash");
    expect(Object.values(user)).not.toContain("hash");
  });
});
