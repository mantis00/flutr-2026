jest.mock("@/auth", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/db", () => ({
  db: {},
}));

jest.mock("@/lib/tenant", () => {
  const actual = jest.requireActual("@/lib/tenant");
  return { ...actual, ensureTenantExists: jest.fn() };
});

jest.mock("@/lib/queries/species", () => ({
  listSpeciesGlobal: jest.fn(),
  getSpeciesById: jest.fn(),
  createSpecies: jest.fn(),
  updateSpecies: jest.fn(),
  deleteSpecies: jest.fn(),
}));

jest.mock("@/lib/queries/institution", () => ({
  getAllInstitutions: jest.fn(),
  institutionSlugExists: jest.fn(),
  createInstitution: jest.fn(),
  getInstitutionById: jest.fn(),
  updateInstitutionById: jest.fn(),
  deleteInstitution: jest.fn(),
}));

jest.mock("@/lib/queries/suppliers", () => ({
  SUPPLIER_ERRORS: { CODE_IN_USE: "CODE_IN_USE" },
  listSuppliersGlobal: jest.fn(),
  createSupplier: jest.fn(),
  getSupplierById: jest.fn(),
  updateSupplier: jest.fn(),
  deleteSupplier: jest.fn(),
  supplierCodeExists: jest.fn(),
}));

jest.mock("@/lib/queries/shipments", () => ({
  getShipmentSummaryList: jest.fn(),
  deleteShipmentsForInstitution: jest.fn(),
}));

import { auth } from "@/auth";
import type { UserRole } from "@/lib/authz";
import * as institutionQueries from "@/lib/queries/institution";
import * as shipmentQueries from "@/lib/queries/shipments";
import * as speciesQueries from "@/lib/queries/species";
import * as supplierQueries from "@/lib/queries/suppliers";
import {
  getPlatformInstitutions,
  createPlatformInstitution,
  getPlatformInstitutionById,
  updatePlatformInstitution,
  deletePlatformInstitution,
} from "@/lib/services/platform-institutions";
import {
  getPlatformShipmentSummary,
  deletePlatformShipments,
} from "@/lib/services/platform-shipments";
import {
  getPlatformSpecies,
  getPlatformSpeciesById,
  createPlatformSpecies,
  updatePlatformSpecies,
  deletePlatformSpecies,
} from "@/lib/services/platform-species";
import {
  getPlatformSuppliers,
  createPlatformSupplier,
  getPlatformSupplierById,
  updatePlatformSupplier,
  deletePlatformSupplier,
} from "@/lib/services/platform-suppliers";
import { ensureTenantExists, TENANT_ERRORS } from "@/lib/tenant";
import type { CreateSpeciesBody } from "@/lib/validation/species";
import type { PlatformCreateInstitutionInput } from "@/lib/validation/institution";

const mockAuth = auth as jest.Mock;
const mockEnsureTenantExists = ensureTenantExists as jest.Mock;

const INSTITUTION_ID = 7;

function signIn(role: UserRole, institutionId: number | null = null) {
  mockAuth.mockResolvedValue({
    user: { id: "1", role, institutionId },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
}

/** PostgreSQL raises these through the driver's `cause`, not the top-level error. */
function pgError(code: string, nested = false) {
  return nested
    ? Object.assign(new Error("db"), { cause: { code } })
    : Object.assign(new Error("db"), { code });
}

const speciesBody: CreateSpeciesBody = {
  scientific_name: "Danaus plexippus",
  common_name: "Monarch",
  family: "Nymphalidae",
  sub_family: "Danainae",
  lifespan_days: 30,
  range: ["North America"],
};

const institutionBody: PlatformCreateInstitutionInput = {
  slug: "butterfly-house",
  name: "Butterfly House",
  street_address: "1 Main St",
  city: "Austin",
  state_province: "TX",
  postal_code: "78701",
  country: "United States",
};

beforeEach(() => {
  jest.clearAllMocks();
  mockEnsureTenantExists.mockResolvedValue(undefined);
});

describe("platform species service", () => {
  it("refuses every entry point for ADMIN (MANAGE_BUTTERFLIES is SUPERUSER-only)", async () => {
    signIn("ADMIN", INSTITUTION_ID);

    await expect(getPlatformSpecies()).rejects.toThrow("FORBIDDEN");
    await expect(getPlatformSpeciesById(1)).rejects.toThrow("FORBIDDEN");
    await expect(createPlatformSpecies(speciesBody)).rejects.toThrow("FORBIDDEN");
    await expect(updatePlatformSpecies(1, { common_name: "M" })).rejects.toThrow("FORBIDDEN");
    await expect(deletePlatformSpecies(1)).rejects.toThrow("FORBIDDEN");

    expect(speciesQueries.listSpeciesGlobal).not.toHaveBeenCalled();
    expect(speciesQueries.createSpecies).not.toHaveBeenCalled();
    expect(speciesQueries.deleteSpecies).not.toHaveBeenCalled();
  });

  it("lists and reads the global catalog for a SUPERUSER", async () => {
    signIn("SUPERUSER");
    (speciesQueries.listSpeciesGlobal as jest.Mock).mockResolvedValue([{ id: 1 }]);
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue({ id: 1 });

    await expect(getPlatformSpecies()).resolves.toEqual([{ id: 1 }]);
    await expect(getPlatformSpeciesById(1)).resolves.toEqual({ id: 1 });
  });

  it("throws NOT_FOUND for a missing species on read, update and delete", async () => {
    signIn("SUPERUSER");
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue(null);

    await expect(getPlatformSpeciesById(1)).rejects.toThrow("NOT_FOUND");
    await expect(updatePlatformSpecies(1, { common_name: "M" })).rejects.toThrow("NOT_FOUND");
    await expect(deletePlatformSpecies(1)).rejects.toThrow("NOT_FOUND");
    expect(speciesQueries.updateSpecies).not.toHaveBeenCalled();
    expect(speciesQueries.deleteSpecies).not.toHaveBeenCalled();
  });

  it("maps a duplicate scientific name (23505) to CONFLICT on create", async () => {
    signIn("SUPERUSER");

    (speciesQueries.createSpecies as jest.Mock).mockRejectedValueOnce(pgError("23505"));
    await expect(createPlatformSpecies(speciesBody)).rejects.toThrow("CONFLICT");

    (speciesQueries.createSpecies as jest.Mock).mockRejectedValueOnce(pgError("23505", true));
    await expect(createPlatformSpecies(speciesBody)).rejects.toThrow("CONFLICT");
  });

  it("re-throws a non-unique database error unchanged", async () => {
    signIn("SUPERUSER");
    (speciesQueries.createSpecies as jest.Mock).mockRejectedValue(pgError("08006"));

    await expect(createPlatformSpecies(speciesBody)).rejects.toThrow("db");
  });

  it("maps a duplicate on update to CONFLICT, and a vanished row to NOT_FOUND", async () => {
    signIn("SUPERUSER");
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue({ id: 1 });

    (speciesQueries.updateSpecies as jest.Mock).mockRejectedValueOnce(pgError("23505", true));
    await expect(updatePlatformSpecies(1, { common_name: "M" })).rejects.toThrow("CONFLICT");

    (speciesQueries.updateSpecies as jest.Mock).mockResolvedValueOnce(null);
    await expect(updatePlatformSpecies(1, { common_name: "M" })).rejects.toThrow("NOT_FOUND");

    (speciesQueries.updateSpecies as jest.Mock).mockResolvedValueOnce({ id: 1 });
    await expect(updatePlatformSpecies(1, { common_name: "M" })).resolves.toEqual({ id: 1 });
  });

  it("maps a foreign-key violation (23503) on delete to CONFLICT — the species is still in use", async () => {
    signIn("SUPERUSER");
    (speciesQueries.getSpeciesById as jest.Mock).mockResolvedValue({ id: 1 });

    (speciesQueries.deleteSpecies as jest.Mock).mockRejectedValueOnce(pgError("23503"));
    await expect(deletePlatformSpecies(1)).rejects.toThrow("CONFLICT");

    (speciesQueries.deleteSpecies as jest.Mock).mockRejectedValueOnce(pgError("23503", true));
    await expect(deletePlatformSpecies(1)).rejects.toThrow("CONFLICT");

    (speciesQueries.deleteSpecies as jest.Mock).mockRejectedValueOnce(pgError("23505"));
    await expect(deletePlatformSpecies(1)).rejects.toThrow("db");
  });

  it("does not mistake a non-object rejection for a constraint violation", async () => {
    signIn("SUPERUSER");
    (speciesQueries.createSpecies as jest.Mock).mockRejectedValue("23505");

    await expect(createPlatformSpecies(speciesBody)).rejects.toBe("23505");
  });
});

describe("platform institutions service", () => {
  it("refuses every entry point without CROSS_TENANT_ACCESS", async () => {
    signIn("ADMIN", INSTITUTION_ID);

    await expect(getPlatformInstitutions()).rejects.toThrow("FORBIDDEN");
    await expect(createPlatformInstitution(institutionBody)).rejects.toThrow("FORBIDDEN");
    await expect(getPlatformInstitutionById(1)).rejects.toThrow("FORBIDDEN");
    await expect(updatePlatformInstitution(1, { name: "X" })).rejects.toThrow("FORBIDDEN");
    await expect(deletePlatformInstitution(1)).rejects.toThrow("FORBIDDEN");

    expect(institutionQueries.createInstitution).not.toHaveBeenCalled();
    expect(institutionQueries.deleteInstitution).not.toHaveBeenCalled();
  });

  it("creates a new institution with its public site switched off", async () => {
    signIn("SUPERUSER");
    (institutionQueries.institutionSlugExists as jest.Mock).mockResolvedValue(false);
    (institutionQueries.createInstitution as jest.Mock).mockResolvedValue({ id: 9 });

    await expect(createPlatformInstitution(institutionBody)).resolves.toEqual({ id: 9 });
    expect(institutionQueries.createInstitution).toHaveBeenCalledWith({
      ...institutionBody,
      stats_active: false,
    });
  });

  it("rejects a slug already taken", async () => {
    signIn("SUPERUSER");
    (institutionQueries.institutionSlugExists as jest.Mock).mockResolvedValue(true);

    await expect(createPlatformInstitution(institutionBody)).rejects.toThrow("CONFLICT");
    expect(institutionQueries.createInstitution).not.toHaveBeenCalled();
  });

  it("translates a missing institution into NOT_FOUND on update and delete", async () => {
    signIn("SUPERUSER");
    mockEnsureTenantExists.mockRejectedValue(new Error(TENANT_ERRORS.INSTITUTION_NOT_FOUND));

    await expect(updatePlatformInstitution(1, { name: "X" })).rejects.toThrow("NOT_FOUND");
    await expect(deletePlatformInstitution(1)).rejects.toThrow("NOT_FOUND");
    expect(institutionQueries.updateInstitutionById).not.toHaveBeenCalled();
    expect(institutionQueries.deleteInstitution).not.toHaveBeenCalled();
  });

  it("re-throws an unrelated existence-check failure instead of reporting NOT_FOUND", async () => {
    signIn("SUPERUSER");
    mockEnsureTenantExists.mockRejectedValue(new Error("connection lost"));

    await expect(updatePlatformInstitution(1, { name: "X" })).rejects.toThrow("connection lost");
    await expect(deletePlatformInstitution(1)).rejects.toThrow("connection lost");
  });

  it("checks the slug only when the update changes it, excluding the row itself", async () => {
    signIn("SUPERUSER");
    (institutionQueries.updateInstitutionById as jest.Mock).mockResolvedValue({ id: 1 });

    await updatePlatformInstitution(1, { name: "X" });
    expect(institutionQueries.institutionSlugExists).not.toHaveBeenCalled();

    (institutionQueries.institutionSlugExists as jest.Mock).mockResolvedValue(false);
    await updatePlatformInstitution(1, { slug: "new-slug" });
    expect(institutionQueries.institutionSlugExists).toHaveBeenCalledWith("new-slug", 1);
  });

  it("rejects an update to a slug another institution already holds", async () => {
    signIn("SUPERUSER");
    (institutionQueries.institutionSlugExists as jest.Mock).mockResolvedValue(true);

    await expect(updatePlatformInstitution(1, { slug: "taken" })).rejects.toThrow("CONFLICT");
    expect(institutionQueries.updateInstitutionById).not.toHaveBeenCalled();
  });

  it("throws NOT_FOUND when the update matches no row", async () => {
    signIn("SUPERUSER");
    (institutionQueries.updateInstitutionById as jest.Mock).mockResolvedValue(null);

    await expect(updatePlatformInstitution(1, { name: "X" })).rejects.toThrow("NOT_FOUND");
  });

  it("deletes an existing institution", async () => {
    signIn("SUPERUSER");

    await expect(deletePlatformInstitution(1)).resolves.toBeUndefined();
    expect(institutionQueries.deleteInstitution).toHaveBeenCalledWith(1);
  });
});

describe("platform suppliers service", () => {
  it("refuses every entry point without CROSS_TENANT_ACCESS", async () => {
    signIn("ADMIN", INSTITUTION_ID);

    await expect(getPlatformSuppliers()).rejects.toThrow("FORBIDDEN");
    await expect(createPlatformSupplier({ name: "N", code: "C", country: "CR" })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(getPlatformSupplierById(1)).rejects.toThrow("FORBIDDEN");
    await expect(updatePlatformSupplier(1, { name: "N" })).rejects.toThrow("FORBIDDEN");
    await expect(deletePlatformSupplier(1)).rejects.toThrow("FORBIDDEN");
  });

  it("rejects a duplicate supplier code on create", async () => {
    signIn("SUPERUSER");
    (supplierQueries.supplierCodeExists as jest.Mock).mockResolvedValue(true);

    await expect(createPlatformSupplier({ name: "N", code: "EBN", country: "CR" })).rejects.toThrow(
      "CONFLICT",
    );
    expect(supplierQueries.createSupplier).not.toHaveBeenCalled();
  });

  it("creates a supplier when its code is free", async () => {
    signIn("SUPERUSER");
    (supplierQueries.supplierCodeExists as jest.Mock).mockResolvedValue(false);
    (supplierQueries.createSupplier as jest.Mock).mockResolvedValue({ id: 3 });

    await expect(
      createPlatformSupplier({ name: "N", code: "EBN", country: "CR" }),
    ).resolves.toEqual({ id: 3 });
    expect(supplierQueries.supplierCodeExists).toHaveBeenCalledWith("EBN");
  });

  it("throws NOT_FOUND for a missing supplier on update and delete", async () => {
    signIn("SUPERUSER");
    (supplierQueries.getSupplierById as jest.Mock).mockResolvedValue(null);

    await expect(updatePlatformSupplier(1, { name: "N" })).rejects.toThrow("NOT_FOUND");
    await expect(deletePlatformSupplier(1)).rejects.toThrow("NOT_FOUND");
    expect(supplierQueries.updateSupplier).not.toHaveBeenCalled();
    expect(supplierQueries.deleteSupplier).not.toHaveBeenCalled();
  });

  it("re-checks the code only when the update carries one, excluding the row itself", async () => {
    signIn("SUPERUSER");
    (supplierQueries.getSupplierById as jest.Mock).mockResolvedValue({ id: 1, code: "EBN" });
    (supplierQueries.updateSupplier as jest.Mock).mockResolvedValue({ id: 1 });

    await updatePlatformSupplier(1, { name: "N" });
    expect(supplierQueries.supplierCodeExists).not.toHaveBeenCalled();

    (supplierQueries.supplierCodeExists as jest.Mock).mockResolvedValue(false);
    await updatePlatformSupplier(1, { code: "NEW" });
    expect(supplierQueries.supplierCodeExists).toHaveBeenCalledWith("NEW", 1);

    (supplierQueries.supplierCodeExists as jest.Mock).mockResolvedValue(true);
    await expect(updatePlatformSupplier(1, { code: "TAKEN" })).rejects.toThrow("CONFLICT");
  });

  it("throws NOT_FOUND when the update matches no row", async () => {
    signIn("SUPERUSER");
    (supplierQueries.getSupplierById as jest.Mock).mockResolvedValue({ id: 1 });
    (supplierQueries.updateSupplier as jest.Mock).mockResolvedValue(null);

    await expect(updatePlatformSupplier(1, { name: "N" })).rejects.toThrow("NOT_FOUND");
  });

  it("deletes an existing supplier", async () => {
    signIn("SUPERUSER");
    (supplierQueries.getSupplierById as jest.Mock).mockResolvedValue({ id: 1 });

    await expect(deletePlatformSupplier(1)).resolves.toBeUndefined();
    expect(supplierQueries.deleteSupplier).toHaveBeenCalledWith(1);
  });
});

describe("platform shipments service", () => {
  it("refuses a tenant ADMIN reaching for another institution's shipments", async () => {
    signIn("ADMIN", INSTITUTION_ID);

    await expect(getPlatformShipmentSummary({ institutionId: INSTITUTION_ID })).rejects.toThrow(
      "FORBIDDEN",
    );
    await expect(
      deletePlatformShipments({ institutionId: INSTITUTION_ID, options: { mode: "all" } }),
    ).rejects.toThrow("FORBIDDEN");

    expect(mockEnsureTenantExists).not.toHaveBeenCalled();
    expect(shipmentQueries.deleteShipmentsForInstitution).not.toHaveBeenCalled();
  });

  it("wraps the summary rows in a shipments envelope", async () => {
    signIn("SUPERUSER");
    (shipmentQueries.getShipmentSummaryList as jest.Mock).mockResolvedValue([{ id: 1 }]);

    await expect(getPlatformShipmentSummary({ institutionId: INSTITUTION_ID })).resolves.toEqual({
      shipments: [{ id: 1 }],
    });
    expect(mockEnsureTenantExists).toHaveBeenCalledWith(INSTITUTION_ID);
  });

  it("translates a missing institution into NOT_FOUND before any shipment is touched", async () => {
    signIn("SUPERUSER");
    mockEnsureTenantExists.mockRejectedValue(new Error(TENANT_ERRORS.INSTITUTION_NOT_FOUND));

    await expect(getPlatformShipmentSummary({ institutionId: 404 })).rejects.toThrow("NOT_FOUND");
    await expect(
      deletePlatformShipments({ institutionId: 404, options: { mode: "all" } }),
    ).rejects.toThrow("NOT_FOUND");
    expect(shipmentQueries.deleteShipmentsForInstitution).not.toHaveBeenCalled();
  });

  it("re-throws an unrelated existence-check failure", async () => {
    signIn("SUPERUSER");
    mockEnsureTenantExists.mockRejectedValue(new Error("connection lost"));

    await expect(getPlatformShipmentSummary({ institutionId: 1 })).rejects.toThrow(
      "connection lost",
    );
  });

  it("passes the delete options straight through", async () => {
    signIn("SUPERUSER");
    (shipmentQueries.deleteShipmentsForInstitution as jest.Mock).mockResolvedValue({ deleted: 4 });
    const options = { mode: "range" as const, from: "2024-01-01", to: "2024-12-31" };

    await expect(
      deletePlatformShipments({ institutionId: INSTITUTION_ID, options }),
    ).resolves.toEqual({ deleted: 4 });
    expect(shipmentQueries.deleteShipmentsForInstitution).toHaveBeenCalledWith(
      INSTITUTION_ID,
      options,
    );
  });
});
