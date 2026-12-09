const mockSelect = jest.fn();
const mockUpdateReturning = jest.fn();
const mockUpdateWhere = jest.fn(() => ({ returning: mockUpdateReturning }));
const mockSet = jest.fn((_payload: Record<string, unknown>) => ({ where: mockUpdateWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));
const mockDeleteReturning = jest.fn();
const mockDeleteWhere = jest.fn(() => ({ returning: mockDeleteReturning }));
const mockDelete = jest.fn(() => ({ where: mockDeleteWhere }));
const mockInsert = jest.fn();

jest.mock("@/lib/db", () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
  },
}));

import { eq } from "drizzle-orm";

import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import {
  deleteSpecies,
  ensureSpeciesLinksForInstitution,
  getSpeciesById,
  listSpeciesForTenant,
  listSpeciesGlobal,
  updateSpecies,
} from "@/lib/queries/species";
import { butterfly_species } from "@/lib/schema";

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateReturning.mockResolvedValue([]);
  mockDeleteReturning.mockResolvedValue([]);
});

describe("listSpeciesForTenant", () => {
  it("left-joins the institution's overrides so uncarried species still come back", async () => {
    const builder = nextRows([{ id: 1, linkId: null }]);

    await expect(listSpeciesForTenant(7)).resolves.toEqual([{ id: 1, linkId: null }]);
    expect(builder.from).toHaveBeenCalledWith(butterfly_species);
    expect(builder.leftJoin).toHaveBeenCalled();
    expect(builder.orderBy).toHaveBeenCalled();
  });
});

describe("listSpeciesGlobal", () => {
  it("reads the whole catalog ordered by scientific name, with no join", async () => {
    const builder = nextRows([{ id: 1 }]);

    await expect(listSpeciesGlobal()).resolves.toEqual([{ id: 1 }]);
    expect(builder.leftJoin).not.toHaveBeenCalled();
    expect(builder.orderBy).toHaveBeenCalled();
  });
});

describe("getSpeciesById", () => {
  it("returns one row or null", async () => {
    const builder = nextRows([{ id: 1 }]);
    await expect(getSpeciesById(1)).resolves.toEqual({ id: 1 });
    expect(builder.where).toHaveBeenCalledWith(eq(butterfly_species.id, 1));
    expect(builder.limit).toHaveBeenCalledWith(1);

    nextRows([]);
    await expect(getSpeciesById(1)).resolves.toBeNull();
  });
});

describe("updateSpecies", () => {
  it("merges the input over a fresh updated_at", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: 1 }]);

    await expect(updateSpecies(1, { common_name: "Monarch" })).resolves.toEqual({ id: 1 });

    const payload = mockSet.mock.calls[0][0];
    expect(payload.common_name).toBe("Monarch");
    expect(payload.updated_at).toBeInstanceOf(Date);
    expect(mockUpdateWhere).toHaveBeenCalledWith(eq(butterfly_species.id, 1));
  });

  it("returns null when no row matched", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    await expect(updateSpecies(1, { common_name: "Monarch" })).resolves.toBeNull();
  });
});

describe("deleteSpecies", () => {
  it("returns the deleted row, or undefined when there was none", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: 1 }]);
    await expect(deleteSpecies(1)).resolves.toEqual({ id: 1 });
    expect(mockDeleteWhere).toHaveBeenCalledWith(eq(butterfly_species.id, 1));

    mockDeleteReturning.mockResolvedValue([]);
    await expect(deleteSpecies(1)).resolves.toBeUndefined();
  });
});

describe("ensureSpeciesLinksForInstitution", () => {
  it("writes nothing when given no species", async () => {
    await expect(ensureSpeciesLinksForInstitution(7, [])).resolves.toBeUndefined();
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
