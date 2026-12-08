jest.mock("@/auth", () => ({
  auth: jest.fn(),
}));

jest.mock("@/lib/db", () => ({
  db: {},
}));

jest.mock("@/lib/tenant", () => {
  const actual = jest.requireActual("@/lib/tenant");
  return { ...actual, resolveTenantBySlug: jest.fn() };
});

jest.mock("@/lib/queries/shipments", () => ({
  SHIPMENT_ERRORS: { NOT_FOUND: "NOT_FOUND" },
  listShipments: jest.fn(),
  createShipment: jest.fn(),
  getShipmentWithItems: jest.fn(),
  updateShipment: jest.fn(),
  deleteShipment: jest.fn(),
  deleteShipmentsForInstitution: jest.fn(),
  getShipmentSummaryList: jest.fn(),
}));

jest.mock("@/lib/queries/releases", () => ({
  RELEASE_ERRORS: { INSUFFICIENT_QUANTITY: "INSUFFICIENT_QUANTITY" },
  listReleaseEventsForShipment: jest.fn(),
  createReleaseFromShipment: jest.fn(),
}));

jest.mock("@/lib/wingspan/client", () => ({
  attachImagesCamel: jest.fn(),
}));

// Every role currently holds EDIT_RELEASED, so the Released guard is only observable
// with this one check stubbed. Everything else here runs the real policy.
jest.mock("@/lib/authz", () => {
  const actual = jest.requireActual("@/lib/authz");
  return { ...actual, canEditReleased: jest.fn(actual.canEditReleased) };
});

import { auth } from "@/auth";
import { canEditReleased, type UserRole } from "@/lib/authz";
import * as releaseQueries from "@/lib/queries/releases";
import * as shipmentQueries from "@/lib/queries/shipments";
import {
  getTenantShipments,
  createTenantShipment,
  getTenantShipmentById,
  updateTenantShipment,
  getTenantShipmentReleases,
  getTenantShipmentSummary,
  deleteTenantShipments,
  createTenantRelease,
} from "@/lib/services/tenant-shipments";
import { resolveTenantBySlug } from "@/lib/tenant";
import { attachImagesCamel } from "@/lib/wingspan/client";
import type { UpdateShipmentBody } from "@/lib/validation/shipments";

const mockAuth = auth as jest.Mock;
const mockResolveTenantBySlug = resolveTenantBySlug as jest.Mock;
const mockCanEditReleased = canEditReleased as jest.Mock;

const SLUG = "butterfly-house";
const TENANT_ID = 7;

function signIn(role: UserRole, name?: string) {
  mockAuth.mockResolvedValue({
    user: { id: "11", role, institutionId: TENANT_ID, name },
    expires: new Date(Date.now() + 60_000).toISOString(),
  });
}

const shipmentBody = {
  supplier_code: "EBN",
  shipment_date: new Date("2024-05-01T00:00:00.000Z"),
  arrival_date: new Date("2024-05-03T00:00:00.000Z"),
  items: [
    {
      butterfly_species_id: 4,
      number_received: 100,
      emerged_in_transit: 0,
      damaged_in_transit: 0,
      diseased_in_transit: 0,
      parasite: 0,
      non_emergence: 0,
      poor_emergence: 0,
    },
  ],
};

type UpdateItem = NonNullable<UpdateShipmentBody["update_items"]>[number];

function updateItem(overrides: Partial<UpdateItem> = {}): UpdateItem {
  return {
    id: 1,
    number_received: 100,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    expected_item: {
      number_received: 100,
      emerged_in_transit: 0,
      damaged_in_transit: 0,
      diseased_in_transit: 0,
      parasite: 0,
      non_emergence: 0,
      poor_emergence: 0,
      good_emergence: 0,
    },
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveTenantBySlug.mockResolvedValue(TENANT_ID);
  mockCanEditReleased.mockReturnValue(true);
});

describe("tenant shipments service reads", () => {
  it("defaults list pagination to page 1 / 50 per page", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.listShipments as jest.Mock).mockResolvedValue({ shipments: [] });

    await getTenantShipments({ slug: SLUG });
    expect(shipmentQueries.listShipments).toHaveBeenCalledWith(TENANT_ID, 1, 50);

    await getTenantShipments({ slug: SLUG, page: 2, limit: 25 });
    expect(shipmentQueries.listShipments).toHaveBeenLastCalledWith(TENANT_ID, 2, 25);
  });

  it("attaches imagery to the items of a shipment it found", async () => {
    signIn("EMPLOYEE");
    const items = [{ id: 1, scientificName: "Danaus plexippus" }];
    const withImages = [{ ...items[0], images: [] }];
    (shipmentQueries.getShipmentWithItems as jest.Mock).mockResolvedValue({
      shipment: { id: 3 },
      items,
    });
    (attachImagesCamel as jest.Mock).mockResolvedValue(withImages);

    await expect(getTenantShipmentById({ slug: SLUG, id: 3 })).resolves.toEqual({
      shipment: { id: 3 },
      items: withImages,
    });
    expect(shipmentQueries.getShipmentWithItems).toHaveBeenCalledWith(TENANT_ID, 3);
  });

  it("returns null for a shipment outside the tenant without calling the image service", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.getShipmentWithItems as jest.Mock).mockResolvedValue(null);

    await expect(getTenantShipmentById({ slug: SLUG, id: 3 })).resolves.toBeNull();
    expect(attachImagesCamel).not.toHaveBeenCalled();
  });

  it("lists a shipment's release events", async () => {
    signIn("EMPLOYEE");
    (releaseQueries.listReleaseEventsForShipment as jest.Mock).mockResolvedValue([{ id: 2 }]);

    await expect(getTenantShipmentReleases({ slug: SLUG, id: 3 })).resolves.toEqual([{ id: 2 }]);
    expect(releaseQueries.listReleaseEventsForShipment).toHaveBeenCalledWith(TENANT_ID, 3);
  });

  it("wraps the summary rows in a shipments envelope", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.getShipmentSummaryList as jest.Mock).mockResolvedValue([{ id: 1 }]);

    await expect(getTenantShipmentSummary({ slug: SLUG })).resolves.toEqual({
      shipments: [{ id: 1 }],
    });
  });

  it("rejects an unauthenticated caller on every read", async () => {
    mockAuth.mockResolvedValue(null);

    await expect(getTenantShipments({ slug: SLUG })).rejects.toThrow("UNAUTHORIZED");
    await expect(getTenantShipmentById({ slug: SLUG, id: 3 })).rejects.toThrow("UNAUTHORIZED");
    await expect(getTenantShipmentReleases({ slug: SLUG, id: 3 })).rejects.toThrow("UNAUTHORIZED");
    await expect(getTenantShipmentSummary({ slug: SLUG })).rejects.toThrow("UNAUTHORIZED");
    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });
});

describe("tenant shipments service writes", () => {
  it("creates a shipment against the resolved tenant, dropping the slug", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.createShipment as jest.Mock).mockResolvedValue({ id: 3 });

    await expect(createTenantShipment({ slug: SLUG, ...shipmentBody })).resolves.toEqual({ id: 3 });
    expect(shipmentQueries.createShipment).toHaveBeenCalledWith(TENANT_ID, shipmentBody);
  });

  it("passes an edit with no Released change straight through", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.updateShipment as jest.Mock).mockResolvedValue({ id: 3 });

    await updateTenantShipment({ slug: SLUG, id: 3, update_items: [updateItem()] });

    expect(shipmentQueries.updateShipment).toHaveBeenCalledWith(TENANT_ID, 3, {
      update_items: [updateItem()],
    });
  });

  it("refuses a Released change from a caller without EDIT_RELEASED", async () => {
    signIn("EMPLOYEE");
    mockCanEditReleased.mockReturnValue(false);

    await expect(
      updateTenantShipment({
        slug: SLUG,
        id: 3,
        update_items: [updateItem({ good_emergence: 5 })],
      }),
    ).rejects.toThrow("FORBIDDEN");
    expect(shipmentQueries.updateShipment).not.toHaveBeenCalled();
  });

  it("does not require EDIT_RELEASED for an edit that leaves Released alone", async () => {
    signIn("EMPLOYEE");
    mockCanEditReleased.mockReturnValue(false);
    (shipmentQueries.updateShipment as jest.Mock).mockResolvedValue({ id: 3 });

    await updateTenantShipment({
      slug: SLUG,
      id: 3,
      update_items: [updateItem(), updateItem({ id: 2 })],
      add_items: undefined,
    });
    expect(shipmentQueries.updateShipment).toHaveBeenCalledTimes(1);
  });

  it("allows a Released change when the caller holds EDIT_RELEASED", async () => {
    signIn("EMPLOYEE");
    (shipmentQueries.updateShipment as jest.Mock).mockResolvedValue({ id: 3 });

    await updateTenantShipment({
      slug: SLUG,
      id: 3,
      update_items: [updateItem({ good_emergence: 5 })],
    });
    expect(shipmentQueries.updateShipment).toHaveBeenCalledTimes(1);
  });

  it("rejects an EMPLOYEE deleting every shipment (profile-level permission)", async () => {
    signIn("EMPLOYEE");

    await expect(deleteTenantShipments({ slug: SLUG, options: { mode: "all" } })).rejects.toThrow(
      "FORBIDDEN",
    );
    expect(shipmentQueries.deleteShipmentsForInstitution).not.toHaveBeenCalled();
  });

  it("lets an ADMIN bulk-delete, passing the options through", async () => {
    signIn("ADMIN");
    (shipmentQueries.deleteShipmentsForInstitution as jest.Mock).mockResolvedValue({ deleted: 2 });
    const options = { mode: "year" as const, year: 2024 };

    await expect(deleteTenantShipments({ slug: SLUG, options })).resolves.toEqual({ deleted: 2 });
    expect(shipmentQueries.deleteShipmentsForInstitution).toHaveBeenCalledWith(TENANT_ID, options);
  });

  it("records the signed-in user's name as the releaser", async () => {
    signIn("EMPLOYEE", "Ada Lovelace");
    (releaseQueries.createReleaseFromShipment as jest.Mock).mockResolvedValue({ id: 5 });

    await createTenantRelease({
      slug: SLUG,
      shipmentId: 3,
      items: [{ shipment_item_id: 1, quantity: 2 }],
      loss_updates: [],
    });

    expect(releaseQueries.createReleaseFromShipment).toHaveBeenCalledWith(
      TENANT_ID,
      3,
      "Ada Lovelace",
      { items: [{ shipment_item_id: 1, quantity: 2 }], loss_updates: [] },
    );
  });

  it("falls back to the user id when the session carries no name", async () => {
    signIn("EMPLOYEE");
    (releaseQueries.createReleaseFromShipment as jest.Mock).mockResolvedValue({ id: 5 });

    await createTenantRelease({
      slug: SLUG,
      shipmentId: 3,
      items: [{ shipment_item_id: 1, quantity: 2 }],
      loss_updates: [],
    });

    expect(releaseQueries.createReleaseFromShipment).toHaveBeenCalledWith(
      TENANT_ID,
      3,
      "11",
      expect.anything(),
    );
  });

  it("rejects an unauthenticated caller on every write", async () => {
    mockAuth.mockResolvedValue(null);

    await expect(createTenantShipment({ slug: SLUG, ...shipmentBody })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(
      updateTenantShipment({ slug: SLUG, id: 3, update_items: [updateItem()] }),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(deleteTenantShipments({ slug: SLUG, options: { mode: "all" } })).rejects.toThrow(
      "UNAUTHORIZED",
    );
    await expect(
      createTenantRelease({ slug: SLUG, shipmentId: 3, items: [], loss_updates: [] }),
    ).rejects.toThrow("UNAUTHORIZED");
    expect(mockResolveTenantBySlug).not.toHaveBeenCalled();
  });
});
