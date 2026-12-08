const mockSelect = jest.fn();
const mockReturning = jest.fn();
const mockValues = jest.fn((_payload: Record<string, unknown>) => ({
  returning: mockReturning,
}));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockUpdateWhere = jest.fn(() => ({ returning: mockReturning }));
const mockSet = jest.fn((_payload: Record<string, unknown>) => ({ where: mockUpdateWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));
const mockDeleteWhere = jest.fn(async () => undefined);
const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));

jest.mock("@/lib/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
  },
}));

import { and, eq, ne } from "drizzle-orm";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import {
  createInstitution,
  deleteInstitution,
  getAllInstitutions,
  getInstitutionById,
  getInstitutionBySlug,
  getPublicInstitution,
  getTenantInstitution,
  institutionSlugExists,
  updateInstitutionById,
  updateTenantInstitution,
} from "@/lib/queries/institution";
import { getActiveInstitutions } from "@/lib/queries/platform";
import { institutions } from "@/lib/schema";
import type { PlatformCreateInstitutionInput } from "@/lib/validation/institution";

const TENANT_ID = 7;

const createBody: PlatformCreateInstitutionInput = {
  slug: "butterfly-house",
  name: "Butterfly House",
  street_address: "1 Main St",
  city: "Austin",
  state_province: "TX",
  postal_code: "78701",
  country: "United States",
};

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReturning.mockResolvedValue([]);
});

describe("getPublicInstitution", () => {
  it("requires the public site to be live", async () => {
    const builder = nextRows([{ id: TENANT_ID }]);

    await expect(getPublicInstitution("live-house")).resolves.toEqual({ id: TENANT_ID });
    expect(builder.where).toHaveBeenCalledWith(
      and(eq(institutions.slug, "live-house"), eq(institutions.stats_active, true)),
    );
    expect(builder.limit).toHaveBeenCalledWith(1);
  });

  it("returns null for a hidden or unknown institution", async () => {
    nextRows([]);
    await expect(getPublicInstitution("hidden-house")).resolves.toBeNull();
  });
});

describe("getInstitutionBySlug", () => {
  it("ignores public-site visibility so staff keep admin access", async () => {
    const builder = nextRows([{ id: TENANT_ID, public_site_live: false }]);

    await expect(getInstitutionBySlug("staff-house")).resolves.toEqual({
      id: TENANT_ID,
      public_site_live: false,
    });
    expect(builder.where).toHaveBeenCalledWith(eq(institutions.slug, "staff-house"));
  });

  it("returns null for an unknown slug", async () => {
    nextRows([]);
    await expect(getInstitutionBySlug("nope-house")).resolves.toBeNull();
  });
});

describe("getTenantInstitution / getInstitutionById", () => {
  it("reads one row by id and normalizes a miss to null", async () => {
    nextRows([{ id: TENANT_ID }]);
    await expect(getTenantInstitution(TENANT_ID)).resolves.toEqual({ id: TENANT_ID });

    nextRows([]);
    await expect(getTenantInstitution(TENANT_ID)).resolves.toBeNull();

    const builder = nextRows([{ id: 9 }]);
    await expect(getInstitutionById(9)).resolves.toEqual({ id: 9 });
    expect(builder.where).toHaveBeenCalledWith(eq(institutions.id, 9));

    nextRows([]);
    await expect(getInstitutionById(9)).resolves.toBeNull();
  });
});

describe("updateTenantInstitution / updateInstitutionById", () => {
  it("bumps updated_at on every write and scopes by id", async () => {
    mockReturning.mockResolvedValue([{ id: TENANT_ID }]);

    await expect(updateTenantInstitution(TENANT_ID, { name: "New" })).resolves.toEqual({
      id: TENANT_ID,
    });

    expect(mockSet.mock.calls[0][0].name).toBe("New");
    expect(mockSet.mock.calls[0][0].updated_at).toBeInstanceOf(Date);
    expect(mockUpdateWhere).toHaveBeenCalledWith(eq(institutions.id, TENANT_ID));
  });

  it("returns null when the update matches no row", async () => {
    mockReturning.mockResolvedValue([]);

    await expect(updateTenantInstitution(TENANT_ID, { name: "New" })).resolves.toBeNull();
    await expect(updateInstitutionById(9, { stats_active: true })).resolves.toBeNull();
  });

  it("writes platform updates by arbitrary id", async () => {
    mockReturning.mockResolvedValue([{ id: 9 }]);

    await expect(updateInstitutionById(9, { stats_active: true })).resolves.toEqual({ id: 9 });
    expect(mockSet.mock.calls[0][0].stats_active).toBe(true);
    expect(mockUpdateWhere).toHaveBeenCalledWith(eq(institutions.id, 9));
  });
});

describe("createInstitution", () => {
  it("stamps both timestamps", async () => {
    mockReturning.mockResolvedValue([{ id: 9 }]);

    await expect(createInstitution(createBody)).resolves.toEqual({ id: 9 });

    const written = mockValues.mock.calls[0][0];
    expect(written).toMatchObject(createBody);
    expect(written.created_at).toBeInstanceOf(Date);
    expect(written.updated_at).toBeInstanceOf(Date);
  });

  it("returns null when the insert yields no row", async () => {
    mockReturning.mockResolvedValue([]);
    await expect(createInstitution(createBody)).resolves.toBeNull();
  });

  it("writes through a transaction when one is supplied", async () => {
    const txReturning = jest.fn().mockResolvedValue([{ id: 10 }]);
    const txValues = jest.fn(() => ({ returning: txReturning }));
    const tx = { insert: jest.fn(() => ({ values: txValues })) };

    await expect(createInstitution(createBody, tx as never)).resolves.toEqual({ id: 10 });
    expect(mockInsert).not.toHaveBeenCalled();
  });
});

describe("institutionSlugExists", () => {
  it("reports whether any institution holds the slug", async () => {
    const builder = nextRows([{ id: 1 }]);
    await expect(institutionSlugExists("taken")).resolves.toBe(true);
    expect(builder.where).toHaveBeenCalledWith(eq(institutions.slug, "taken"));

    nextRows([]);
    await expect(institutionSlugExists("free")).resolves.toBe(false);
  });

  it("excludes the institution being renamed", async () => {
    const builder = nextRows([]);

    await institutionSlugExists("own-slug", 9);

    expect(builder.where).toHaveBeenCalledWith(
      and(eq(institutions.slug, "own-slug"), ne(institutions.id, 9)),
    );
  });
});

describe("getAllInstitutions", () => {
  it("reads the whole table unfiltered", async () => {
    const builder = nextRows([{ id: 1 }, { id: 2 }]);

    await expect(getAllInstitutions()).resolves.toEqual([{ id: 1 }, { id: 2 }]);
    expect(builder.from).toHaveBeenCalledWith(institutions);
    expect(builder.where).not.toHaveBeenCalled();
  });
});

describe("deleteInstitution", () => {
  it("deletes by id", async () => {
    await expect(deleteInstitution(9)).resolves.toBeUndefined();
    expect(mockDeleteWhere).toHaveBeenCalledWith(eq(institutions.id, 9));
  });
});

describe("getActiveInstitutions", () => {
  it("lists only institutions whose public site is live", async () => {
    const builder = nextRows([{ slug: "butterfly-house" }]);

    await expect(getActiveInstitutions()).resolves.toEqual([{ slug: "butterfly-house" }]);
    expect(builder.from).toHaveBeenCalledWith(institutions);
    expect(builder.where).toHaveBeenCalledWith(eq(institutions.stats_active, true));
  });
});
