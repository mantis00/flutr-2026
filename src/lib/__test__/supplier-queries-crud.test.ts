const mockSelect = jest.fn();
const mockInsertReturning = jest.fn();
const mockValues = jest.fn((_payload: Record<string, unknown>) => ({
  returning: mockInsertReturning,
}));
const mockInsert = jest.fn(() => ({ values: mockValues }));
const mockUpdateReturning = jest.fn();
const mockUpdateWhere = jest.fn(() => ({ returning: mockUpdateReturning }));
const mockSet = jest.fn((_payload: Record<string, unknown>) => ({ where: mockUpdateWhere }));
const mockUpdate = jest.fn(() => ({ set: mockSet }));
const mockDeleteReturning = jest.fn();
const mockDeleteWhere = jest.fn(() => ({ returning: mockDeleteReturning }));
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
  SUPPLIER_ERRORS,
  createSupplier,
  deleteSupplier,
  getSupplierById,
  listSuppliersGlobal,
  supplierCodeExists,
  updateSupplier,
} from "@/lib/queries/suppliers";
import { suppliers } from "@/lib/schema";

function nextRows<T>(rows: T[]) {
  const builder = createThenableQuery(rows);
  mockSelect.mockReturnValueOnce(builder);
  return builder;
}

/** PostgreSQL constraint violations arrive as a `code` on the driver's error. */
function pgError(code: string) {
  return Object.assign(new Error("db"), { code });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockInsertReturning.mockResolvedValue([]);
  mockUpdateReturning.mockResolvedValue([]);
  mockDeleteReturning.mockResolvedValue([]);
});

describe("listSuppliersGlobal", () => {
  it("reads every supplier ordered by code, unfiltered by tenant", async () => {
    const builder = nextRows([{ id: 1, code: "EBN" }]);

    await expect(listSuppliersGlobal()).resolves.toEqual([{ id: 1, code: "EBN" }]);
    expect(builder.from).toHaveBeenCalledWith(suppliers);
    expect(builder.orderBy).toHaveBeenCalled();
    expect(builder.where).not.toHaveBeenCalled();
  });
});

describe("getSupplierById", () => {
  it("returns the row or null", async () => {
    const builder = nextRows([{ id: 1 }]);
    await expect(getSupplierById(1)).resolves.toEqual({ id: 1 });
    expect(builder.where).toHaveBeenCalledWith(eq(suppliers.id, 1));

    nextRows([]);
    await expect(getSupplierById(1)).resolves.toBeNull();
  });
});

describe("supplierCodeExists", () => {
  it("reports whether the code is taken", async () => {
    nextRows([{ id: 1 }]);
    await expect(supplierCodeExists("EBN")).resolves.toBe(true);

    nextRows([]);
    await expect(supplierCodeExists("EBN")).resolves.toBe(false);
  });

  it("excludes the supplier being renamed", async () => {
    const builder = nextRows([]);

    await supplierCodeExists("EBN", 3);

    expect(builder.where).toHaveBeenCalledWith(and(eq(suppliers.code, "EBN"), ne(suppliers.id, 3)));
  });
});

describe("createSupplier", () => {
  it("defaults website_url to null and is_active to true", async () => {
    mockInsertReturning.mockResolvedValue([{ id: 1 }]);

    await expect(createSupplier({ name: "N", code: "EBN", country: "CR" })).resolves.toEqual({
      id: 1,
    });
    expect(mockValues).toHaveBeenCalledWith({
      name: "N",
      code: "EBN",
      country: "CR",
      website_url: null,
      is_active: true,
    });
  });

  it("keeps the values it is given", async () => {
    mockInsertReturning.mockResolvedValue([{ id: 1 }]);

    await createSupplier({
      name: "N",
      code: "EBN",
      country: "CR",
      website_url: "https://example.com",
      is_active: false,
    });

    expect(mockValues).toHaveBeenCalledWith(
      expect.objectContaining({ website_url: "https://example.com", is_active: false }),
    );
  });

  it("maps a duplicate code to CONFLICT and re-throws anything else", async () => {
    mockInsertReturning.mockRejectedValueOnce(pgError("23505"));
    await expect(createSupplier({ name: "N", code: "EBN", country: "CR" })).rejects.toThrow(
      "CONFLICT",
    );

    mockInsertReturning.mockRejectedValueOnce(pgError("08006"));
    await expect(createSupplier({ name: "N", code: "EBN", country: "CR" })).rejects.toThrow("db");
  });
});

describe("updateSupplier", () => {
  it("writes only the fields supplied, always bumping updated_at", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: 1 }]);

    await expect(updateSupplier(1, { name: "New" })).resolves.toEqual({ id: 1 });

    const payload = mockSet.mock.calls[0][0];
    expect(Object.keys(payload).sort()).toEqual(["name", "updated_at"]);
    expect(mockUpdateWhere).toHaveBeenCalledWith(eq(suppliers.id, 1));
  });

  it("writes an explicit null website_url and a false is_active", async () => {
    mockUpdateReturning.mockResolvedValue([{ id: 1 }]);

    await updateSupplier(1, { website_url: null, is_active: false, code: "NEW", country: "CR" });

    expect(mockSet.mock.calls[0][0]).toMatchObject({
      website_url: null,
      is_active: false,
      code: "NEW",
      country: "CR",
    });
  });

  it("returns null when no row matched", async () => {
    mockUpdateReturning.mockResolvedValue([]);
    await expect(updateSupplier(1, { name: "New" })).resolves.toBeNull();
  });

  it("maps a duplicate code to CONFLICT and a referenced row to a supplier error", async () => {
    mockUpdateReturning.mockRejectedValueOnce(pgError("23505"));
    await expect(updateSupplier(1, { code: "EBN" })).rejects.toThrow("CONFLICT");

    mockUpdateReturning.mockRejectedValueOnce(pgError("23503"));
    await expect(updateSupplier(1, { code: "EBN" })).rejects.toThrow(
      SUPPLIER_ERRORS.REFERENCED_BY_SHIPMENTS,
    );

    mockUpdateReturning.mockRejectedValueOnce(pgError("08006"));
    await expect(updateSupplier(1, { code: "EBN" })).rejects.toThrow("db");
  });
});

describe("deleteSupplier", () => {
  it("reports whether a row was removed", async () => {
    mockDeleteReturning.mockResolvedValue([{ id: 1 }]);
    await expect(deleteSupplier(1)).resolves.toBe(true);
    expect(mockDeleteWhere).toHaveBeenCalledWith(eq(suppliers.id, 1));

    mockDeleteReturning.mockResolvedValue([]);
    await expect(deleteSupplier(1)).resolves.toBe(false);
  });

  it("explains a refusal caused by existing shipments", async () => {
    mockDeleteReturning.mockRejectedValueOnce(pgError("23503"));
    await expect(deleteSupplier(1)).rejects.toThrow(SUPPLIER_ERRORS.REFERENCED_BY_SHIPMENTS);
  });

  it("re-throws an unrelated database failure", async () => {
    mockDeleteReturning.mockRejectedValueOnce(pgError("08006"));
    await expect(deleteSupplier(1)).rejects.toThrow("db");
  });
});
