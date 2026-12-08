const mockTransaction = jest.fn();
const mockSelect = jest.fn();

jest.mock("@/lib/db", () => ({
  db: {
    transaction: mockTransaction,
    select: mockSelect,
  },
}));

jest.mock("@/lib/queries/species", () => ({
  ensureSpeciesLinksForInstitution: jest.fn(),
}));

import {
  in_flight,
  release_event_losses,
  release_events,
  shipments,
  shipment_items,
} from "@/lib/schema";
import {
  createShipment,
  deleteShipment,
  listExistingShipmentHeaders,
  listShipmentExportRows,
  SHIPMENT_ERRORS,
  shipmentHeaderExists,
  updateShipment,
} from "@/lib/queries/shipments";
import { ensureSpeciesLinksForInstitution } from "@/lib/queries/species";
import type { UpdateShipmentBody } from "@/lib/validation/shipments";
import { createThenableQuery } from "@/__test__/api/_utils/mockDb";
import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const mockEnsureSpeciesLinksForInstitution = ensureSpeciesLinksForInstitution as jest.Mock;

function buildInsertStub() {
  const shipmentsReturning = jest.fn().mockResolvedValue([{ id: 101 }]);
  const shipmentValues = jest.fn(() => ({ returning: shipmentsReturning }));
  const itemValues = jest.fn().mockResolvedValue(undefined);

  const insert = jest.fn((table) => {
    if (table === shipments) {
      return { values: shipmentValues };
    }

    if (table === shipment_items) {
      return { values: itemValues };
    }

    throw new Error("Unexpected table");
  });

  return {
    insert,
    shipmentValues,
    shipmentsReturning,
    itemValues,
  };
}

function createLockableQuery<T>(rows: T[]) {
  const query = createThenableQuery(rows) as ReturnType<typeof createThenableQuery<T>> & {
    for: jest.Mock;
  };
  query.for = jest.fn(() => query);
  return query;
}

function createDeleteStub() {
  const deleteOrder: unknown[] = [];

  const deleteMock = jest.fn((table) => {
    deleteOrder.push(table);
    type DeleteBuilder = {
      where: jest.Mock<DeleteBuilder, []>;
      returning: jest.Mock<Promise<Array<{ id: number }>>, []>;
    };
    const builder = {} as DeleteBuilder;
    builder.where = jest.fn(() => builder);
    builder.returning = jest.fn().mockResolvedValue(table === shipments ? [{ id: 55 }] : []);
    return builder;
  });

  return { deleteMock, deleteOrder };
}

function updateItemPayload(
  overrides: Partial<NonNullable<UpdateShipmentBody["update_items"]>[number]> = {},
  expectedGoodEmergence: number | null = 0,
): NonNullable<UpdateShipmentBody["update_items"]>[number] {
  const expected_item = overrides.expected_item ?? {
    number_received: 10,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    good_emergence: expectedGoodEmergence,
  };
  return {
    id: 7,
    number_received: 10,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    ...overrides,
    expected_item,
  };
}

function expectedItemSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    number_received: 10,
    emerged_in_transit: 0,
    damaged_in_transit: 0,
    diseased_in_transit: 0,
    parasite: 0,
    non_emergence: 0,
    poor_emergence: 0,
    good_emergence: 0,
    ...overrides,
  };
}

function deleteItemPayload(
  id = 7,
  expectedOverrides: Record<string, unknown> = {},
): NonNullable<UpdateShipmentBody["delete_items"]>[number] {
  return {
    id,
    expected_item: expectedItemSnapshot(expectedOverrides),
  };
}

function lockedItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    numberReceived: 10,
    emergedInTransit: 0,
    damagedInTransit: 0,
    diseasedInTransit: 0,
    parasite: 0,
    nonEmergence: 0,
    poorEmergence: 0,
    goodEmergence: 0,
    ...overrides,
  };
}

function buildItemDeleteTx(
  options: {
    lockedRows?: Array<ReturnType<typeof lockedItemRow>>;
    inFlightReferences?: Array<{ shipmentItemId: number }>;
    lossReferences?: Array<{ shipmentItemId: number }>;
    deletedRows?: Array<{ id: number }>;
  } = {},
) {
  const lockedQuery = createLockableQuery(options.lockedRows ?? [lockedItemRow()]);
  const deleteReturning = jest.fn().mockResolvedValue(options.deletedRows ?? [{ id: 7 }]);
  const deleteWhere = jest.fn(() => ({ returning: deleteReturning }));
  const tx = {
    select: jest
      .fn()
      .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
      .mockImplementationOnce(() => lockedQuery)
      .mockImplementationOnce(() => createThenableQuery(options.inFlightReferences ?? []))
      .mockImplementationOnce(() => createThenableQuery(options.lossReferences ?? [])),
    update: jest.fn(),
    insert: jest.fn(),
    delete: jest.fn(() => ({ where: deleteWhere })),
  };

  return { tx, lockedQuery, deleteReturning };
}

function buildItemUpdateTx(
  goodEmergence: number | null,
  lockedOverrides: Record<string, unknown> = {},
) {
  const itemUpdateWhere = jest.fn().mockResolvedValue(undefined);
  const itemUpdateSet = jest.fn(() => ({ where: itemUpdateWhere }));
  const tx = {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(() => ({ set: itemUpdateSet })),
    delete: jest.fn(),
  };

  tx.select
    .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
    .mockImplementationOnce(() =>
      createLockableQuery([
        {
          id: 7,
          numberReceived: 10,
          emergedInTransit: 0,
          damagedInTransit: 0,
          diseasedInTransit: 0,
          parasite: 0,
          nonEmergence: 0,
          poorEmergence: 0,
          goodEmergence,
          ...lockedOverrides,
        },
      ]),
    );

  return { tx, itemUpdateSet };
}

describe("shipment queries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("formats both exported shipment dates as date-only SQL strings", async () => {
    mockSelect.mockReturnValueOnce(createThenableQuery([]));

    await listShipmentExportRows(77);

    const selection = mockSelect.mock.calls[0][0] as {
      shipmentDate: SQL.Aliased<string>;
      arrivalDate: SQL.Aliased<string>;
    };
    const dialect = new PgDialect();

    expect(dialect.sqlToQuery(selection.shipmentDate.sql).sql).toBe(
      `to_char("shipments"."shipment_date", 'YYYY-MM-DD')`,
    );
    expect(dialect.sqlToQuery(selection.arrivalDate.sql).sql).toBe(
      `to_char("shipments"."arrival_date", 'YYYY-MM-DD')`,
    );
  });

  it("ensures institution-species links before inserting manual shipment items", async () => {
    const insertStub = buildInsertStub();
    const tx = {
      insert: insertStub.insert,
    };

    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    const shipmentId = await createShipment(77, {
      supplier_code: "SUP-1",
      shipment_date: new Date("2026-06-10T00:00:00.000Z"),
      arrival_date: new Date("2026-06-11T00:00:00.000Z"),
      items: [
        {
          butterfly_species_id: 4,
          number_received: 12,
          emerged_in_transit: 1,
          damaged_in_transit: 0,
          diseased_in_transit: 0,
          parasite: 0,
          non_emergence: 0,
          poor_emergence: 0,
        },
        {
          butterfly_species_id: 9,
          number_received: 6,
          emerged_in_transit: 0,
          damaged_in_transit: 0,
          diseased_in_transit: 0,
          parasite: 0,
          non_emergence: 0,
          poor_emergence: 0,
        },
      ],
    });

    expect(shipmentId).toBe(101);
    expect(mockEnsureSpeciesLinksForInstitution).toHaveBeenCalledWith(77, [4, 9], tx);
    expect(insertStub.itemValues).toHaveBeenCalledWith([
      expect.objectContaining({
        institution_id: 77,
        shipment_id: 101,
        butterfly_species_id: 4,
      }),
      expect.objectContaining({
        institution_id: 77,
        shipment_id: 101,
        butterfly_species_id: 9,
      }),
    ]);
  });

  it("ensures institution-species links before adding manual shipment items on edit", async () => {
    const itemValues = jest.fn().mockResolvedValue(undefined);
    const tx = {
      select: jest.fn(() => createThenableQuery([{ id: 55 }])),
      insert: jest.fn((table) => {
        if (table === shipment_items) {
          return { values: itemValues };
        }

        throw new Error("Unexpected table");
      }),
      update: jest.fn(),
      delete: jest.fn(),
    };

    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    const result = await updateShipment(77, 55, {
      add_items: [
        {
          butterfly_species_id: 12,
          number_received: 4,
          emerged_in_transit: 0,
          damaged_in_transit: 0,
          diseased_in_transit: 0,
          parasite: 0,
          non_emergence: 0,
          poor_emergence: 0,
        },
      ],
    });

    expect(result).toBe(true);
    expect(mockEnsureSpeciesLinksForInstitution).toHaveBeenCalledWith(77, [12], tx);
    expect(itemValues).toHaveBeenCalledWith([
      expect.objectContaining({
        institution_id: 77,
        shipment_id: 55,
        butterfly_species_id: 12,
      }),
    ]);
  });

  it("uses aggregate Released, including emerged-in-transit in the final availability bound", async () => {
    const { tx } = buildItemUpdateTx(5);

    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [
          updateItemPayload(
            {
              number_received: 8,
              emerged_in_transit: 2,
              poor_emergence: 2,
            },
            5,
          ),
        ],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.GOOD_EMERGENCE_EXCEEDS_AVAILABLE);
  });

  it("rejects an item edit when numeric Good Emergence exceeds post-edit availability", async () => {
    const { tx } = buildItemUpdateTx(6);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ number_received: 5 }, 6)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.GOOD_EMERGENCE_EXCEEDS_AVAILABLE);
  });

  it("does not consult event rows when aggregate Released remains within availability", async () => {
    const { tx } = buildItemUpdateTx(4);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ number_received: 5 }, 4)],
      }),
    ).resolves.toBe(true);

    expect(tx.select).toHaveBeenCalledTimes(2);
  });

  it("permits divergent Good Emergence and event totals when post-edit availability covers both", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(8);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [
          updateItemPayload(
            {
              number_received: 10,
              emerged_in_transit: 1,
              damaged_in_transit: 1,
            },
            8,
          ),
        ],
      }),
    ).resolves.toBe(true);

    expect(itemUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        number_received: 10,
        emerged_in_transit: 1,
        damaged_in_transit: 1,
      }),
    );
  });

  it("preserves historical NULL while allowing other valid metric edits", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(null);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ number_received: 5 }, null)],
      }),
    ).resolves.toBe(true);

    expect(itemUpdateSet).toHaveBeenCalledWith(
      expect.not.objectContaining({ good_emergence: expect.anything() }),
    );
  });

  it("accepts a fully accounted item with known zero Good Emergence", async () => {
    const { tx } = buildItemUpdateTx(0);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [
          updateItemPayload({
            number_received: 6,
            emerged_in_transit: 1,
            damaged_in_transit: 1,
            diseased_in_transit: 1,
            parasite: 1,
            non_emergence: 1,
            poor_emergence: 1,
          }),
        ],
      }),
    ).resolves.toBe(true);
  });

  it("requires an edited legacy-invalid item to become fully valid", async () => {
    const { tx } = buildItemUpdateTx(10);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ number_received: 9 }, 10)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.GOOD_EMERGENCE_EXCEEDS_AVAILABLE);
  });

  it("allows a header-only update without inspecting unrelated legacy-invalid items", async () => {
    const headerUpdateWhere = jest.fn().mockResolvedValue(undefined);
    const headerUpdateSet = jest.fn(() => ({ where: headerUpdateWhere }));
    const tx = {
      select: jest.fn(() => createThenableQuery([{ id: 55 }])),
      update: jest.fn(() => ({ set: headerUpdateSet })),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { supplier_code: "SUP-2" })).resolves.toBe(true);

    expect(tx.select).toHaveBeenCalledTimes(1);
    expect(headerUpdateSet).toHaveBeenCalledWith({ supplier_code: "SUP-2" });
  });

  it("updates numeric Released as an absolute stale-safe value without consulting events", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(8);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ good_emergence: 0 }, 8)],
      }),
    ).resolves.toBe(true);

    expect(tx.select).toHaveBeenCalledTimes(2);
    expect(itemUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ good_emergence: 0 }));
  });

  it("persists the reviewer reproduction after 50 becomes valid when Received rises from 40 to 100", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(10, { numberReceived: 40 });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [
          updateItemPayload({
            number_received: 100,
            good_emergence: 50,
            expected_item: {
              number_received: 40,
              emerged_in_transit: 0,
              damaged_in_transit: 0,
              diseased_in_transit: 0,
              parasite: 0,
              non_emergence: 0,
              poor_emergence: 0,
              good_emergence: 10,
            },
          }),
        ],
      }),
    ).resolves.toBe(true);

    expect(itemUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({ number_received: 100, good_emergence: 50 }),
    );
  });

  it("rejects a stale numeric Released edit before writing", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(9);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ good_emergence: 3 }, 8)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM);

    expect(itemUpdateSet).not.toHaveBeenCalled();
  });

  it("rejects a stale Received or loss snapshot even when Released still matches", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(5, { numberReceived: 11 });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ poor_emergence: 1 }, 5)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM);

    expect(itemUpdateSet).not.toHaveBeenCalled();
  });

  it("validates every locked snapshot before any header or item write", async () => {
    const tx = {
      select: jest
        .fn()
        .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
        .mockImplementationOnce(() =>
          createLockableQuery([
            {
              id: 7,
              numberReceived: 10,
              emergedInTransit: 0,
              damagedInTransit: 0,
              diseasedInTransit: 0,
              parasite: 0,
              nonEmergence: 0,
              poorEmergence: 0,
              goodEmergence: 0,
            },
            {
              id: 8,
              numberReceived: 10,
              emergedInTransit: 0,
              damagedInTransit: 1,
              diseasedInTransit: 0,
              parasite: 0,
              nonEmergence: 0,
              poorEmergence: 0,
              goodEmergence: 0,
            },
          ]),
        ),
      update: jest.fn(),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        supplier_code: "SUP-2",
        update_items: [
          updateItemPayload({ number_received: 11 }),
          updateItemPayload({ id: 8, number_received: 11 }),
        ],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM);

    expect(tx.update).not.toHaveBeenCalled();
  });

  it("keeps historical NULL Released read-only", async () => {
    const { tx, itemUpdateSet } = buildItemUpdateTx(null);
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ good_emergence: 3 }, null)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM);

    expect(itemUpdateSet).not.toHaveBeenCalled();
  });

  it("defensively rejects duplicate shipment item updates", async () => {
    const tx = {
      select: jest.fn(() => createThenableQuery([{ id: 55 }])),
      update: jest.fn(),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload(), updateItemPayload()],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.DUPLICATE_SHIPMENT_ITEM);

    expect(tx.select).toHaveBeenCalledTimes(1);
  });

  it("deletes a fresh persisted item after matching its complete snapshot", async () => {
    const { tx, deleteReturning } = buildItemDeleteTx();
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { delete_items: [deleteItemPayload()] })).resolves.toBe(
      true,
    );

    expect(tx.select).toHaveBeenCalledTimes(4);
    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(deleteReturning).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["number_received", { numberReceived: 11 }],
    ["emerged_in_transit", { emergedInTransit: 1 }],
    ["damaged_in_transit", { damagedInTransit: 1 }],
    ["diseased_in_transit", { diseasedInTransit: 1 }],
    ["parasite", { parasite: 1 }],
    ["non_emergence", { nonEmergence: 1 }],
    ["poor_emergence", { poorEmergence: 1 }],
    ["good_emergence", { goodEmergence: 1 }],
  ])("rejects a deletion stale on %s before any write", async (_field, lockedOverrides) => {
    const { tx } = buildItemDeleteTx({ lockedRows: [lockedItemRow(lockedOverrides)] });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { delete_items: [deleteItemPayload()] })).rejects.toThrow(
      SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM,
    );

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("matches a historical NULL deletion snapshot without treating it as zero", async () => {
    const { tx } = buildItemDeleteTx({
      lockedRows: [lockedItemRow({ goodEmergence: null })],
    });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        delete_items: [deleteItemPayload(7, { good_emergence: null })],
      }),
    ).resolves.toBe(true);
  });

  it("rejects a NULL-versus-zero deletion snapshot mismatch", async () => {
    const { tx } = buildItemDeleteTx({
      lockedRows: [lockedItemRow({ goodEmergence: null })],
    });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { delete_items: [deleteItemPayload()] })).rejects.toThrow(
      SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM,
    );

    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("rejects a missing or foreign deletion target before any write", async () => {
    const { tx } = buildItemDeleteTx({ lockedRows: [] });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, { delete_items: [deleteItemPayload(999)] }),
    ).rejects.toThrow(SHIPMENT_ERRORS.SHIPMENT_ITEM_NOT_FOUND);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("rejects an in-flight reference before any write", async () => {
    const { tx } = buildItemDeleteTx({ inFlightReferences: [{ shipmentItemId: 7 }] });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { delete_items: [deleteItemPayload()] })).rejects.toThrow(
      SHIPMENT_ERRORS.CANNOT_DELETE_REFERENCED_SHIPMENT_ITEM,
    );

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("rejects an exclusively loss-associated release reference before any write", async () => {
    const { tx } = buildItemDeleteTx({ lossReferences: [{ shipmentItemId: 7 }] });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(updateShipment(77, 55, { delete_items: [deleteItemPayload()] })).rejects.toThrow(
      SHIPMENT_ERRORS.CANNOT_DELETE_REFERENCED_SHIPMENT_ITEM,
    );

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("performs no mixed-request write when a deletion has a release reference", async () => {
    const { tx } = buildItemDeleteTx({ inFlightReferences: [{ shipmentItemId: 7 }] });
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        supplier_code: "SUP-2",
        add_items: [
          {
            butterfly_species_id: 12,
            number_received: 1,
            emerged_in_transit: 0,
            damaged_in_transit: 0,
            diseased_in_transit: 0,
            parasite: 0,
            non_emergence: 0,
            poor_emergence: 0,
          },
        ],
        delete_items: [deleteItemPayload()],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.CANNOT_DELETE_REFERENCED_SHIPMENT_ITEM);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("validates a mixed request completely before header, update, add, or delete writes", async () => {
    const lockedQuery = createLockableQuery([
      lockedItemRow(),
      lockedItemRow({ id: 8, damagedInTransit: 2 }),
    ]);
    const tx = {
      select: jest
        .fn()
        .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
        .mockImplementationOnce(() => lockedQuery),
      update: jest.fn(),
      insert: jest.fn(),
      delete: jest.fn(),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        supplier_code: "SUP-2",
        update_items: [updateItemPayload({ number_received: 11 })],
        add_items: [
          {
            butterfly_species_id: 12,
            number_received: 1,
            emerged_in_transit: 0,
            damaged_in_transit: 0,
            diseased_in_transit: 0,
            parasite: 0,
            non_emergence: 0,
            poor_emergence: 0,
          },
        ],
        delete_items: [deleteItemPayload(8)],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.STALE_SHIPMENT_ITEM);

    expect(tx.update).not.toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it("locks the unique update/delete union in ascending ID order", async () => {
    const lockedQuery = createLockableQuery([lockedItemRow({ id: 7 }), lockedItemRow({ id: 8 })]);
    const deleteReturning = jest.fn().mockResolvedValue([{ id: 8 }]);
    const tx = {
      select: jest
        .fn()
        .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
        .mockImplementationOnce(() => lockedQuery)
        .mockImplementationOnce(() => createThenableQuery([]))
        .mockImplementationOnce(() => createThenableQuery([])),
      update: jest.fn(() => ({ set: jest.fn(() => ({ where: jest.fn() })) })),
      insert: jest.fn(),
      delete: jest.fn(() => ({
        where: jest.fn(() => ({ returning: deleteReturning })),
      })),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload({ id: 7 })],
        delete_items: [deleteItemPayload(8)],
      }),
    ).resolves.toBe(true);

    const condition = (lockedQuery.where.mock.calls as unknown[][])[0][0] as SQL;
    expect(new PgDialect().sqlToQuery(condition).params).toEqual([77, 55, 7, 8]);
    expect(lockedQuery.orderBy).toHaveBeenCalledTimes(1);
    expect(lockedQuery.for).toHaveBeenCalledWith("update");
  });

  it("defensively rejects duplicate deletion IDs and update/delete overlap", async () => {
    const tx = {
      select: jest.fn(() => createThenableQuery([{ id: 55 }])),
      update: jest.fn(),
      insert: jest.fn(),
      delete: jest.fn(),
    };
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(
      updateShipment(77, 55, {
        delete_items: [deleteItemPayload(), deleteItemPayload()],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.DUPLICATE_SHIPMENT_ITEM);
    expect(tx.select).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));
    await expect(
      updateShipment(77, 55, {
        update_items: [updateItemPayload()],
        delete_items: [deleteItemPayload()],
      }),
    ).rejects.toThrow(SHIPMENT_ERRORS.DUPLICATE_SHIPMENT_ITEM);
  });

  it("maps only the two expected release-reference FK constraints", async () => {
    mockTransaction.mockRejectedValueOnce({
      code: "23503",
      constraint_name: "fk_release_event_losses_shipment_item_institution",
    });
    await expect(updateShipment(77, 55, { supplier_code: "SUP-2" })).rejects.toThrow(
      SHIPMENT_ERRORS.CANNOT_DELETE_REFERENCED_SHIPMENT_ITEM,
    );

    mockTransaction.mockRejectedValueOnce({
      cause: {
        code: "23503",
        constraint_name: "fk_in_flight_shipment_item_institution",
      },
    });
    await expect(updateShipment(77, 55, { supplier_code: "SUP-2" })).rejects.toThrow(
      SHIPMENT_ERRORS.CANNOT_DELETE_REFERENCED_SHIPMENT_ITEM,
    );

    const unrelated = {
      code: "23503",
      constraint_name: "fk_unrelated_constraint",
    };
    mockTransaction.mockRejectedValueOnce(unrelated);
    await expect(updateShipment(77, 55, { supplier_code: "SUP-2" })).rejects.toBe(unrelated);
  });

  describe("createShipment: good_emergence and transaction-executor support", () => {
    function buildItem(overrides: Record<string, unknown> = {}) {
      return {
        butterfly_species_id: 4,
        number_received: 12,
        emerged_in_transit: 0,
        damaged_in_transit: 0,
        diseased_in_transit: 0,
        parasite: 0,
        non_emergence: 0,
        poor_emergence: 0,
        ...overrides,
      };
    }

    it("defaults good_emergence to 0 when the field is omitted (manual-create compatibility)", async () => {
      const insertStub = buildInsertStub();
      mockTransaction.mockImplementationOnce(async (callback) =>
        callback({ insert: insertStub.insert }),
      );

      await createShipment(77, {
        supplier_code: "SUP-1",
        shipment_date: new Date("2026-06-10T00:00:00.000Z"),
        arrival_date: new Date("2026-06-11T00:00:00.000Z"),
        items: [buildItem()],
      });

      expect(insertStub.itemValues).toHaveBeenCalledWith([
        expect.objectContaining({ good_emergence: 0 }),
      ]);
    });

    it("writes an explicit null unchanged, never coalesced to 0", async () => {
      const insertStub = buildInsertStub();
      mockTransaction.mockImplementationOnce(async (callback) =>
        callback({ insert: insertStub.insert }),
      );

      await createShipment(77, {
        supplier_code: "SUP-1",
        shipment_date: new Date("2026-06-10T00:00:00.000Z"),
        arrival_date: new Date("2026-06-11T00:00:00.000Z"),
        items: [buildItem({ good_emergence: null })],
      });

      expect(insertStub.itemValues).toHaveBeenCalledWith([
        expect.objectContaining({ good_emergence: null }),
      ]);
    });

    it("writes an explicit numeric zero as a known zero, not defaulted", async () => {
      const insertStub = buildInsertStub();
      mockTransaction.mockImplementationOnce(async (callback) =>
        callback({ insert: insertStub.insert }),
      );

      await createShipment(77, {
        supplier_code: "SUP-1",
        shipment_date: new Date("2026-06-10T00:00:00.000Z"),
        arrival_date: new Date("2026-06-11T00:00:00.000Z"),
        items: [buildItem({ good_emergence: 0 })],
      });

      expect(insertStub.itemValues).toHaveBeenCalledWith([
        expect.objectContaining({ good_emergence: 0 }),
      ]);
    });

    it("writes a positive known value unchanged", async () => {
      const insertStub = buildInsertStub();
      mockTransaction.mockImplementationOnce(async (callback) =>
        callback({ insert: insertStub.insert }),
      );

      await createShipment(77, {
        supplier_code: "SUP-1",
        shipment_date: new Date("2026-06-10T00:00:00.000Z"),
        arrival_date: new Date("2026-06-11T00:00:00.000Z"),
        items: [buildItem({ good_emergence: 9 })],
      });

      expect(insertStub.itemValues).toHaveBeenCalledWith([
        expect.objectContaining({ good_emergence: 9 }),
      ]);
    });

    it("uses a supplied executor directly and does not open a nested transaction", async () => {
      const insertStub = buildInsertStub();

      const shipmentId = await createShipment(
        77,
        {
          supplier_code: "SUP-1",
          shipment_date: new Date("2026-06-10T00:00:00.000Z"),
          arrival_date: new Date("2026-06-11T00:00:00.000Z"),
          items: [buildItem({ good_emergence: null })],
        },
        { insert: insertStub.insert } as unknown as Parameters<typeof createShipment>[2],
      );

      expect(shipmentId).toBe(101);
      expect(mockTransaction).not.toHaveBeenCalled();
      expect(mockEnsureSpeciesLinksForInstitution).toHaveBeenCalledWith(
        77,
        [4],
        expect.objectContaining({ insert: insertStub.insert }),
      );
      expect(insertStub.itemValues).toHaveBeenCalledWith([
        expect.objectContaining({ good_emergence: null }),
      ]);
    });

    it("still opens its own transaction when no executor is supplied", async () => {
      const insertStub = buildInsertStub();
      mockTransaction.mockImplementationOnce(async (callback) =>
        callback({ insert: insertStub.insert }),
      );

      await createShipment(77, {
        supplier_code: "SUP-1",
        shipment_date: new Date("2026-06-10T00:00:00.000Z"),
        arrival_date: new Date("2026-06-11T00:00:00.000Z"),
        items: [buildItem()],
      });

      expect(mockTransaction).toHaveBeenCalledTimes(1);
    });
  });

  describe("shipmentHeaderExists", () => {
    it("uses the plain db client by default", async () => {
      mockSelect.mockReturnValueOnce(createThenableQuery([{ id: 1 }]));

      const exists = await shipmentHeaderExists(
        77,
        "LPS",
        new Date("2026-06-10T00:00:00.000Z"),
        new Date("2026-06-11T00:00:00.000Z"),
      );

      expect(exists).toBe(true);
      expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    it("uses a supplied executor instead of the plain db client", async () => {
      const txSelect = jest.fn(() => createThenableQuery([]));

      const exists = await shipmentHeaderExists(
        77,
        "LPS",
        new Date("2026-06-10T00:00:00.000Z"),
        new Date("2026-06-11T00:00:00.000Z"),
        { select: txSelect } as unknown as Parameters<typeof shipmentHeaderExists>[4],
      );

      expect(exists).toBe(false);
      expect(txSelect).toHaveBeenCalledTimes(1);
      expect(mockSelect).not.toHaveBeenCalled();
    });
  });

  describe("listExistingShipmentHeaders", () => {
    it("fetches every existing header for an institution in one query, using the plain db client by default", async () => {
      const rows = [
        {
          supplierCode: "LPS",
          shipmentDate: new Date("2026-06-10T00:00:00.000Z"),
          arrivalDate: new Date("2026-06-11T00:00:00.000Z"),
        },
      ];
      mockSelect.mockReturnValueOnce(createThenableQuery(rows));

      const result = await listExistingShipmentHeaders(77);

      expect(result).toEqual(rows);
      expect(mockSelect).toHaveBeenCalledTimes(1);
    });

    it("uses a supplied executor instead of the plain db client", async () => {
      const txSelect = jest.fn(() => createThenableQuery([]));

      const result = await listExistingShipmentHeaders(77, {
        select: txSelect,
      } as unknown as Parameters<typeof listExistingShipmentHeaders>[1]);

      expect(result).toEqual([]);
      expect(txSelect).toHaveBeenCalledTimes(1);
      expect(mockSelect).not.toHaveBeenCalled();
    });
  });

  it("does not delete anything when the shipment is not in the tenant", async () => {
    const deleteStub = createDeleteStub();
    const tx = {
      select: jest.fn().mockImplementationOnce(() => createThenableQuery([])),
      delete: deleteStub.deleteMock,
    };

    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(deleteShipment(77, 55)).resolves.toBe(false);

    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(deleteStub.deleteMock).not.toHaveBeenCalled();
  });

  it("deletes shipment-owned dependent rows before deleting the shipment", async () => {
    const deleteStub = createDeleteStub();
    const tx = {
      select: jest.fn(),
      delete: deleteStub.deleteMock,
    };

    tx.select
      .mockImplementationOnce(() => createThenableQuery([{ id: 55 }]))
      .mockImplementationOnce(() => createThenableQuery([{ id: 7 }, { id: 8 }]));

    mockTransaction.mockImplementationOnce(async (callback) => callback(tx));

    await expect(deleteShipment(77, 55)).resolves.toBe(true);

    expect(deleteStub.deleteOrder).toEqual([
      in_flight,
      release_event_losses,
      release_events,
      shipment_items,
      shipments,
    ]);
  });
});
